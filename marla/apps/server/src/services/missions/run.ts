import type { Mission, Prisma } from '../../generated/prisma/client.ts';
import { MISSION_OVER, type MissionStatus, type StepKind } from '@marla/shared';
import { prisma } from '../../db.ts';
import { randomToken } from '../../lib/crypto.ts';
import { AppError, errorMessage } from '../../lib/errors.ts';
import { redactString } from '../../lib/redact.ts';
import { ProviderError } from '../../ai/types.ts';
import { audit, recordActivity } from '../audit.ts';
import { BudgetError } from '../budget.ts';
import { publishEvent } from '../events.ts';
import { askedFor } from '../intent.ts';
import { notify } from '../notifications.ts';
import { suggestNext } from '../suggestions.ts';
import { tellConversation } from '../telling.ts';
import { versionFor } from './campaign.ts';
import { makePlan, savePlan, type Plan, type StepInput, type Unsupported } from './plan.ts';
import { RUN } from './steps.ts';
import { Interrupted, WAITING, type MissionWithSteps, type StepOutput, type StepResult } from './types.ts';
import { wakeMission } from './wake.ts';

/* Carries missions out. It is called when something changes (created, approved, news from the browser) and
 * once a minute for the ones that wait. Each call looks at what is saved, goes as far as it can and saves
 * again, so it does not matter which process does it nor how many times it is interrupted. */

const LEASE_MS = 60_000;
/** Waits between tries after a temporary failure. */
const RETRY_MS = [30_000, 3 * 60_000];
/** What is done outside, in one place each time: that one does not come out says nothing of the others. */
export const OUTSIDE: string[] = ['publish_page', 'publish_facebook', 'publish_telegram', 'send_whatsapp', 'status_whatsapp', 'tidy_whatsapp'];
const READINGS = ['browse', 'read_whatsapp'];
const FINISHED_STEP = ['completed', 'skipped', 'failed', 'cancelled'];

async function acquire(id: string, lease: string) {
  const now = new Date();
  const r = await prisma.mission.updateMany({ where: { id, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] }, data: { leaseId: lease, leaseUntil: new Date(now.getTime() + LEASE_MS) } });
  return r.count > 0;
}

/** Changes a mission only while it is ours and the person has not paused or cancelled it. */
async function change(m: Mission, lease: string, data: Prisma.MissionUpdateManyMutationInput) {
  const r = await prisma.mission.updateMany({ where: { id: m.id, leaseId: lease, status: { notIn: ['paused', ...MISSION_OVER] } }, data });
  if (!r.count) throw new Interrupted();
  if (data.status && data.status !== m.status) {
    m.status = data.status as string;
    await publishEvent(m.userId, { type: 'mission', missionId: m.id, status: m.status as MissionStatus });
  }
}

/** Takes a mission as far as it can go now. */
export async function advanceMission(id: string): Promise<void> {
  const lease = randomToken(12);
  if (!(await acquire(id, lease))) return; // another worker has it; it will look again when it finishes
  const beat = setInterval(() => void prisma.mission.updateMany({ where: { id, leaseId: lease }, data: { leaseUntil: new Date(Date.now() + LEASE_MS) } }).catch(() => undefined), LEASE_MS / 3);
  try {
    for (;;) {
      const m = await prisma.mission.findUnique({ where: { id }, include: { steps: { orderBy: { position: 'asc' } }, user: { select: { automationStopped: true } } } });
      if (!m || (MISSION_OVER as readonly string[]).includes(m.status)) return;
      if (m.user.automationStopped) return void (await pause(m, 'stopped', 'Parada de emergencia'));
      if (m.status === 'paused') {
        if (m.waitReason !== 'budget') return;
        await prisma.mission.updateMany({ where: { id, status: 'paused', waitReason: 'budget' }, data: { status: m.approvedAt ? 'ready' : 'planning' } });
        continue;
      }
      if (!(await turn(m, lease))) return;
    }
  } catch (err) {
    if (!(err instanceof Interrupted)) throw err;
  } finally {
    clearInterval(beat);
    await prisma.mission.updateMany({ where: { id, leaseId: lease }, data: { leaseId: null, leaseUntil: null } });
  }
}

/** Does one thing. Returns whether there is more to do right now. */
async function turn(m: MissionWithSteps, lease: string): Promise<boolean> {
  if (m.status === 'created' || m.status === 'planning') return plan(m, lease);
  if (!m.approvedAt) return false; // the plan waits for the person
  const step = m.steps.find((s) => !FINISHED_STEP.includes(s.status));
  if (!step) {
    await finish(m, lease);
    return false;
  }

  const saveStep = async (data: Prisma.MissionStepUpdateInput) => {
    await change(m, lease, {}); // stops here if it was paused or cancelled meanwhile
    await prisma.missionStep.update({ where: { id: step.id }, data });
  };
  if (!step.startedAt) {
    step.startedAt = new Date();
    await saveStep({ status: 'running', startedAt: step.startedAt });
    await recordActivity({ userId: m.userId, missionId: m.id, type: 'mission.step', summary: `${m.title}: ${step.title}` });
  }
  // While it goes on waiting for the same thing it does not flicker between "waiting" and "running".
  const going = { status: 'running', startedAt: m.startedAt ?? new Date(), nextCheckAt: new Date(Date.now() + LEASE_MS), waitReason: null, waitDetail: null };
  if (!m.status.startsWith('waiting')) await change(m, lease, going);

  let r: StepResult;
  try {
    r = await RUN[step.kind as StepKind]({ mission: m, step, save: (state) => saveStep({ state }) });
  } catch (err) {
    if (err instanceof Interrupted) throw err;
    r = await troubled(m, step.attempts, err);
    if (r.is === 'wait' && r.reason === 'retry') await saveStep({ attempts: { increment: 1 } });
  }

  switch (r.is) {
    case 'again':
      await change(m, lease, going);
      return true;
    case 'wait':
      await saveStep({ status: WAITING[r.reason] });
      await wait(m, lease, r, step.id);
      return false;
    case 'done':
      await change(m, lease, { status: 'verifying', waitReason: null, waitDetail: null });
      await prisma.missionStep.update({ where: { id: step.id }, data: { status: 'completed', output: r.output as object, verified: r.verified, state: {}, finishedAt: new Date(), error: null } });
      return true;
    case 'failed':
      await saveStep({ status: 'failed', error: r.error.slice(0, 600), state: {}, finishedAt: new Date() }); // the text of the page is not kept
      await recordActivity({ userId: m.userId, missionId: m.id, type: 'mission.failed_step', summary: `${step.title}: ${r.error.slice(0, 300)}` });
      // One page that cannot be read does not stop the reading of the others, nor telling what was seen in them.
      if (['my_groups', ...READINGS].includes(step.kind) && m.steps.some((s) => s.id !== step.id && READINGS.includes(s.kind) && (s.status === 'completed' || (s.status === 'created' && (step.kind === 'my_groups' || (s.input as StepInput).groups === undefined))))) return true;
      // The list could not be read now, but Juanita has the one from before.
      if (step.kind === 'my_groups' && m.steps.some((s) => s.kind === 'choose_group' && s.status === 'created')) return true;
      // Otherwise the rest counted on this step. Publishing in one place does not depend on having done it in another.
      await prisma.missionStep.updateMany({ where: { missionId: m.id, status: 'created', ...(OUTSIDE.includes(step.kind) ? { kind: { notIn: OUTSIDE } } : {}) }, data: { status: 'skipped', error: 'No se hizo porque falló un paso anterior.' } });
      return true;
  }
}

/**
 * What the person ordered with their own words starts without asking them to accept the plan: the order is the
 * yes. It does not open any door. Each step still needs the permission of its site, each button its approval, and
 * each post its approval or «Facebook automático»; where one is missing, it stops there and asks for that.
 * What Juanita suggested, or publishing when nobody spoke of it, waits for a yes. A message and a status are not here:
 * their own step shows the text and waits, unless they clearly ordered to send it. Asking also here would be twice.
 * A campaign is the same: it asks once, with every text in front.
 */
const startsAlone = (m: Mission, p: Plan) =>
  Boolean(m.words) &&
  (!p.steps.some((s) => s.kind.startsWith('publish_')) || p.steps.some((s) => s.kind === 'campaign') || askedFor(m.words!) === 'publish');

async function plan(m: MissionWithSteps, lease: string): Promise<boolean> {
  await change(m, lease, { status: 'planning', nextCheckAt: new Date(Date.now() + LEASE_MS) });
  try {
    const p = await makePlan(m);
    await change(m, lease, {});
    if (!p.steps.length) {
      await prisma.mission.update({ where: { id: m.id }, data: { title: p.title, understanding: p.understanding, unsupported: p.unsupported as object[] } });
      await over(m, 'failed', { error: p.unsupported.map((u) => `${u.why} ${u.instead}`).join('\n') || 'No encontré ningún paso que pueda hacer.' });
      return false;
    }
    await savePlan(m.id, p);
    if (startsAlone(m, p)) {
      await change(m, lease, { status: 'ready', approvedAt: new Date(), waitReason: null, waitDetail: null });
      await audit({ userId: m.userId, actor: 'agent', action: 'mission.plan_by_order', result: 'success', details: { missionId: m.id, steps: p.steps.map((s) => s.title) } });
      await recordActivity({ userId: m.userId, missionId: m.id, type: 'mission.started', summary: `Empiezo lo que me ordenaste: ${p.title}` });
      return true;
    }
    await change(m, lease, { status: 'waiting_approval', waitReason: 'plan', waitDetail: 'Mira el plan y dime si empiezo.', nextCheckAt: null });
    await notify({ userId: m.userId, kind: 'approval', title: 'Tengo un plan', body: `${p.title}: ${p.steps.length} pasos. Míralo y dime si empiezo.`, link: `/control/${m.id}`, dedupeKey: `plan:${m.id}:${m.attempts}` });
  } catch (err) {
    if (err instanceof Interrupted) throw err;
    const r = await troubled(m, m.attempts, err);
    if (r.is === 'failed') await over(m, 'failed', { error: r.error });
    else if (r.is === 'wait') {
      await prisma.mission.update({ where: { id: m.id }, data: { attempts: { increment: r.reason === 'retry' ? 1 : 0 } } });
      // It goes on being "planning": it is the plan that is missing.
      await wait(m, lease, r, 'plan', r.reason === 'retry' ? 'planning' : undefined);
    }
  }
  return false;
}

/** Out of money: wait. Something temporary: try again later. Anything else: say it. */
async function troubled(m: Mission, attempts: number, err: unknown): Promise<StepResult> {
  if (err instanceof BudgetError) return { is: 'wait', reason: 'budget', detail: err.message, until: new Date(Date.now() + 3600_000) };
  const status = err instanceof AppError ? err.statusCode : err instanceof ProviderError ? err.status : undefined;
  const lasting = status !== undefined && status >= 400 && status < 500 && status !== 429;
  const message = redactString(errorMessage(err)).slice(0, 500);
  const delay = RETRY_MS[attempts];
  if (lasting || delay === undefined) return { is: 'failed', error: message };
  await recordActivity({ userId: m.userId, missionId: m.id, type: 'error', summary: `${m.title}: ${message}. Lo intento otra vez dentro de un momento.` });
  return { is: 'wait', reason: 'retry', detail: message, until: new Date(Date.now() + delay) };
}

const CALL: Partial<Record<string, { title: string; kind: 'alert' | 'approval' }>> = {
  browser: { title: 'Necesito tu navegador', kind: 'alert' },
  site: { title: 'Falta tu permiso para una web', kind: 'approval' },
  manual: { title: 'Te toca a ti', kind: 'approval' },
  choose: { title: '¿En qué grupo?', kind: 'approval' },
  budget: { title: 'Encargo en pausa por el presupuesto de IA', kind: 'alert' },
};

async function wait(m: Mission, lease: string, r: Extract<StepResult, { is: 'wait' }>, where: string, status: MissionStatus = WAITING[r.reason]) {
  const minute = new Date(Date.now() + 60_000);
  await change(m, lease, { status, waitReason: r.reason, waitDetail: r.detail.slice(0, 600), nextCheckAt: r.reason === 'manual' || r.reason === 'choose' ? null : r.until && r.reason !== 'approval' ? r.until : minute });
  const call = r.reason === 'choose' && r.detail.includes('WhatsApp') ? { ...CALL.choose!, title: '¿Qué chat es?' } : CALL[r.reason];
  // One notice for each thing, not one per minute. Approvals send their own.
  if (call) await notify({ userId: m.userId, kind: call.kind, title: call.title, body: `${m.title}: ${r.detail}`, link: `/control/${m.id}`, important: r.reason !== 'budget', dedupeKey: `mission:${m.id}:${where}:${r.reason}:${r.detail}`.slice(0, 190) });
}

/** Looks at what each step left and says what was done, what could not be confirmed and what was not. */
async function finish(m: MissionWithSteps, lease: string) {
  await change(m, lease, { status: 'verifying' });
  const ok = m.steps.filter((s) => s.status === 'completed');
  const failed = m.steps.filter((s) => s.status === 'failed');
  const unsure = ok.filter((s) => s.verified === false);
  const outs = ok.map((s) => ({ kind: s.kind, out: s.output as unknown as StepOutput }));
  // What the person wants to read is the last thing written for them, not "I saved it".
  const main = outs.findLast((o) => o.out.text && ['think', 'save', 'compare_groups', 'my_groups', 'browse', 'read_whatsapp', 'campaign', ...OUTSIDE].includes(o.kind)) ?? outs.at(-1);
  // Several places: how it went in each one, and then what was published.
  const posts = m.steps.filter((s) => OUTSIDE.includes(s.kind) && (s.status === 'completed' || s.status === 'failed'));
  const versions = posts.flatMap((s) => (s.status === 'completed' ? [{ title: s.title, text: versionFor(m, s)?.text }] : [])).filter((v) => v.text);
  const wrote = versions.length
    ? versions.map((v) => (versions.length > 1 ? `— ${v.title}:\n` : '') + v.text!.slice(0, 700)).join('\n\n')
    : posts.some((s) => s.kind.startsWith('publish_'))
      ? outs.findLast((o) => o.kind === 'think')?.out.text
      : undefined;
  const chats = outs.findLast((o) => o.kind === 'read_whatsapp')?.out.text;
  const result = posts.length ? [posts.flatMap((s) => (s.status === 'completed' ? [(s.output as unknown as StepOutput).text] : [])).join('\n'), wrote && `${versions.length > 1 ? 'Lo que puse en cada sitio' : 'El texto'}:\n${wrote}`, chats].filter(Boolean).join('\n\n') : main?.out.text;
  const links = posts.flatMap((s) => (s.output as unknown as StepOutput | null)?.items ?? []);
  const items = links.length > 1 ? links : (outs.findLast((o) => o.out.items?.length)?.out.items ?? []);
  const next = [...new Set(outs.flatMap((o) => o.out.next ?? []))].slice(0, 3);
  const covered = outs.some((o) => o.out.partial);
  const pending = [
    // A message, or a status, that may have gone out says so in its own words.
    ...unsure.filter((s) => !['send_whatsapp', 'status_whatsapp'].includes(s.kind)).map((s) => `«${s.title}» está hecho, pero no pude comprobar el resultado.`),
    ...m.steps.filter((s) => s.status === 'skipped' && !s.error).map((s) => `«${s.title}» lo saltaste.`),
    covered && 'Mi ventana estuvo tapada mientras leía, y así Facebook no lo enseña todo: puede faltar algo. Déjala asomar un poco y pídemelo otra vez.',
  ];
  // "I could not…" is not a finished errand, although every page opened.
  const short = /^\W*no (pude|he podido|consegu[ií]|logr[eé]) (?!encontrar|ver|hallar|localizar)/i.test(result ?? '');
  const all = !short && !failed.length && !unsure.length && !covered && m.steps.every((s) => s.status === 'completed' || s.status === 'cancelled'); // what they left out of a campaign is not missing
  // Looking for the group is not part of what was asked: if only that came out, nothing did.
  const real = ok.some((s) => !['my_groups', 'choose_group'].includes(s.kind));
  const nothing = failed.length > 0 && (!real || (posts.length > 0 && !chats && posts.every((s) => s.status === 'failed')));
  await over(m, all ? 'completed' : nothing ? 'failed' : 'partially_completed', {
    result: ((real || !failed.length) && result) || null,
    items: items as object[],
    next,
    error: [...failed.map((s) => `«${s.title}»: ${s.error}`), ...pending].filter(Boolean).join('\n') || null,
  });
  if (next.length) await suggestNext(m, next);
}

const ENDS: Partial<Record<MissionStatus, string>> = { completed: 'Encargo terminado', partially_completed: 'Encargo terminado a medias', failed: 'No pude con un encargo' };

async function over(m: Mission, status: 'completed' | 'partially_completed' | 'failed', data: Prisma.MissionUpdateManyMutationInput) {
  const r = await prisma.mission.updateMany({ where: { id: m.id, status: { notIn: ['paused', ...MISSION_OVER] } }, data: { ...data, status, finishedAt: new Date(), waitReason: null, waitDetail: null, nextCheckAt: null } });
  if (!r.count) throw new Interrupted();
  await publishEvent(m.userId, { type: 'mission', missionId: m.id, status });
  await recordActivity({ userId: m.userId, missionId: m.id, type: 'mission.over', summary: `${ENDS[status]}: ${m.title}` });
  await notify({ userId: m.userId, kind: status === 'failed' ? 'error' : 'info', title: ENDS[status]!, body: `${m.title}\n${String((status === 'completed' ? data.result : (data.error ?? data.result)) ?? '').slice(0, 800)}`, link: `/control/${m.id}`, important: true, dedupeKey: `over:${m.id}:${m.attempts}:${Date.now()}` });
  const icon = { completed: '✅', partially_completed: '⚠️', failed: '❌' }[status];
  // What was left out is part of the answer: nobody opened the plan to read it.
  const left = status === 'failed' ? '' : ((await prisma.mission.findUniqueOrThrow({ where: { id: m.id } })).unsupported as unknown as Unsupported[]).map((u) => `- ${u.what}: ${u.why} ${u.instead}`.trim()).join('\n');
  await tellConversation(m.userId, m.conversationId, [`${icon} ${ENDS[status]}: ${m.title}`, data.result, data.error, left && `Lo que no hice yo:\n${left}`].filter(Boolean).join('\n\n').slice(0, 14_000));
}

export async function pause(m: Pick<Mission, 'id' | 'userId'>, reason: 'user' | 'stopped', detail: string) {
  const r = await prisma.mission.updateMany({ where: { id: m.id, status: { notIn: ['paused', ...MISSION_OVER] } }, data: { status: 'paused', waitReason: reason, waitDetail: detail, nextCheckAt: null } });
  if (r.count) await publishEvent(m.userId, { type: 'mission', missionId: m.id, status: 'paused' });
  return r.count > 0;
}

/** Missions that it is time to look at: the ones that wait for something and the ones a dead process left. */
export async function wakeDueMissions(now = new Date()): Promise<number> {
  const due = await prisma.mission.findMany({
    where: { status: { notIn: [...MISSION_OVER] }, nextCheckAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
    select: { id: true },
    orderBy: { nextCheckAt: 'asc' },
    take: 50,
  });
  for (const m of due) await wakeMission(m.id);
  return due.length;
}
