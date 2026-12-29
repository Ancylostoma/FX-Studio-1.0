import type { Mission, Prisma } from '../../generated/prisma/client.ts';
import { z } from 'zod';
import { CAMPAIGN_PLACES, MAX_PHOTOS, MISSION_OVER, type MissionStatus } from '@marla/shared';
import { asObject, prisma, isUniqueViolation } from '../../db.ts';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.ts';
import { audit, recordActivity } from '../audit.ts';
import { cancelJobs } from '../browserJobs.ts';
import { groupsInText } from '../communities.ts';
import { listDestinations } from '../destinations.ts';
import { publishEvent } from '../events.ts';
import { ownMedia } from '../media.ts';
import { letGo } from '../publications.ts';
import { initialNextRun } from '../scheduler.ts';
import { FACEBOOK } from '../sites.ts';
import { takeBackCampaigns } from './campaign.ts';
import { MAX_PLACES, POSTS, stepFor } from './places.ts';
import { MY_GROUPS_URL, type PlannedStep, type StepInput } from './plan.ts';
import { OUTSIDE, pause } from './run.ts';
import type { Item, StepOutput } from './types.ts';
import { wakeMission } from './wake.ts';

/* What a person can do with a mission: ask for it, accept its plan, help, pause it, stop it, repeat it. */

const MAX_ACTIVE = 10;
const WRITES_WHATSAPP = ['send_whatsapp', 'status_whatsapp'];

export interface NewMission {
  goal: string;
  origin: 'web' | 'extension' | 'chat' | 'suggestion';
  key?: string;
  /** What the person wrote themselves, when the goal was worded by the assistant. */
  words?: string;
  photos?: string[];
  conversationId?: string | null;
  /** What to do, when they have already chosen it themselves. */
  steps?: PlannedStep[];
  title?: string;
}

export async function createMission(userId: string, input: NewMission): Promise<Mission> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.automationStopped) throw new AppError(423, 'automation_stopped', 'La parada de emergencia está activa. Pulsa «Reanudar» para encargar algo.');
  const active = await prisma.mission.count({ where: { userId, status: { notIn: [...MISSION_OVER] } } });
  if (active >= MAX_ACTIVE) throw conflict(`Ya hay ${active} encargos abiertos. Termina o cancela alguno antes de pedir otro.`);
  const idempotencyKey = input.key ? `${userId}:${input.key}` : null;
  // Only what the person wrote counts as an order. What Juanita suggests, or worded, does not.
  const words = input.words ?? (input.origin === 'web' || input.origin === 'extension' ? input.goal : null);
  const ready = input.steps ? { status: 'ready', approvedAt: new Date(), steps: { create: input.steps.map((s, position) => ({ position, kind: s.kind, title: s.title, level: s.level, input: s.input as object })) } } : {};
  try {
    const m = await prisma.mission.create({ data: { userId, goal: input.goal, title: input.title ?? input.goal.split('\n')[0]!.slice(0, 120), origin: input.origin, words, photos: input.photos ?? [], conversationId: input.conversationId ?? null, idempotencyKey, nextCheckAt: new Date(), ...ready } });
    await recordActivity({ userId, missionId: m.id, type: 'mission.created', summary: `Nuevo encargo: ${m.title}` });
    await publishEvent(userId, { type: 'mission', missionId: m.id, status: m.status as MissionStatus });
    await wakeMission(m.id);
    return m;
  } catch (err) {
    // The same request twice (a double click, a retry): it is the same mission.
    if (isUniqueViolation(err) && idempotencyKey) return prisma.mission.findUniqueOrThrow({ where: { idempotencyKey } });
    throw err;
  }
}

export const campaignInput = z.object({
  about: z.string().trim().min(3, 'Cuéntame qué quieres anunciar').max(4000),
  photos: z.array(z.string().max(60)).max(MAX_PHOTOS).default([]),
  places: z
    .array(z.object({ type: z.enum(CAMPAIGN_PLACES), id: z.string().max(60).nullish() }))
    .min(1, 'Elige al menos un sitio')
    .max(MAX_PLACES, `Elige ${MAX_PLACES} sitios como mucho`),
  key: z.string().max(64).optional(),
});

/** A campaign from the form: they say what it is about and where. It always shows the texts before anything goes out. */
export async function createCampaign(userId: string, input: z.infer<typeof campaignInput>, origin: 'web' | 'extension'): Promise<Mission> {
  await ownMedia(userId, input.photos);
  const { pages, groups, telegram, profile } = await listDestinations(userId);
  const mine = [...telegram, ...pages, ...groups, profile];
  const places = input.places.map((p) => {
    if (p.type === 'whatsapp_status') return stepFor('status');
    const place = mine.find((x) => x.type === p.type && (x.id === (p.id ?? null)));
    if (!place) throw badRequest('Uno de los sitios ya no está. Vuelve a elegirlos.');
    return stepFor({ type: place.type, name: place.name, ...(place.id ? { id: place.id } : {}), ...(place.url ? { url: place.url } : {}), ...(place.connectorId ? { connectorId: place.connectorId } : {}) });
  });
  const posts = places.filter((p, i) => places.findIndex((x) => JSON.stringify(x) === JSON.stringify(p)) === i).sort((a, b) => POSTS.indexOf(a.kind) - POSTS.indexOf(b.kind));
  return createMission(userId, {
    goal: input.about,
    title: `Campaña: ${input.about.split('\n')[0]!}`.slice(0, 120),
    origin,
    key: input.key,
    photos: input.photos,
    steps: [{ kind: 'campaign', title: 'Escribir la campaña', level: 'read', input: { ask: true } }, ...posts],
  });
}

async function own(userId: string, id: string) {
  const m = await prisma.mission.findFirst({ where: { id, userId }, include: { steps: { orderBy: { position: 'asc' } } } });
  if (!m) throw notFound('Encargo');
  return m;
}

/** The person accepts the plan, without the steps they took out. */
export async function startMission(userId: string, id: string, skip: string[] = [], ip?: string) {
  const m = await own(userId, id);
  if (skip.length >= m.steps.length) throw badRequest('Deja al menos un paso.');
  const r = await prisma.mission.updateMany({ where: { id, status: 'waiting_approval', approvedAt: null }, data: { status: 'ready', approvedAt: new Date(), waitReason: null, waitDetail: null, nextCheckAt: new Date() } });
  if (!r.count) throw conflict('Este encargo no está esperando que aceptes su plan.');
  await prisma.missionStep.updateMany({ where: { missionId: id, id: { in: skip } }, data: { status: 'skipped' } });
  await audit({ userId, actor: 'user', action: 'mission.plan_approved', result: 'success', details: { missionId: id, steps: m.steps.filter((s) => !skip.includes(s.id)).map((s) => s.title) }, ip });
  await publishEvent(userId, { type: 'mission', missionId: id, status: 'ready' });
  await wakeMission(id);
}

/** Asks for another plan with what the person adds or corrects. */
export async function replanMission(userId: string, id: string, goal: string) {
  const r = await prisma.mission.updateMany({ where: { id, userId, status: { in: ['waiting_approval', 'failed'] }, approvedAt: null }, data: { goal, words: goal, status: 'planning', error: null, waitReason: null, waitDetail: null, finishedAt: null, attempts: { increment: 1 }, nextCheckAt: new Date() } });
  if (!r.count) throw conflict('Este encargo ya empezó. Cancélalo y pide otro.');
  await publishEvent(userId, { type: 'mission', missionId: id, status: 'planning' });
  await wakeMission(id);
}

export async function pauseMission(userId: string, id: string) {
  await own(userId, id);
  if (!(await pause({ id, userId }, 'user', 'Lo pausaste tú'))) throw conflict('Este encargo ya no está en marcha.');
  await cancelJobs({ missionId: id }, 'Encargo en pausa');
  // When they resume it, what had not come out is asked for again.
  if (await letGo({ missionId: id }, 'Pausaste el encargo antes de publicar.')) await prisma.missionStep.updateMany({ where: { missionId: id, kind: { in: ['publish_facebook', 'publish_page', 'publish_telegram'] }, status: { notIn: ['completed', 'failed', 'skipped', 'cancelled'] } }, data: { state: {} } });
  await publishEvent(userId, { type: 'browser', change: 'job' });
}

export async function resumeMission(userId: string, id: string) {
  const m = await own(userId, id);
  const status = m.approvedAt ? 'ready' : m.steps.length ? 'waiting_approval' : 'planning';
  const r = await prisma.mission.updateMany({ where: { id, status: 'paused' }, data: { status, waitReason: status === 'waiting_approval' ? 'plan' : null, waitDetail: null, nextCheckAt: status === 'waiting_approval' ? null : new Date() } });
  if (!r.count) throw conflict('Este encargo no está en pausa.');
  await publishEvent(userId, { type: 'mission', missionId: id, status });
  await wakeMission(id);
}

/** Leaves no approval behind that somebody could press later. */
async function withdrawApprovals(where: Prisma.ApprovalWhereInput, reason: string) {
  await prisma.approval.updateMany({ where: { ...where, status: { in: ['pending', 'approved'] } }, data: { status: 'expired', error: reason } });
}

export async function cancelMission(userId: string, id: string, ip?: string) {
  await own(userId, id);
  const r = await prisma.mission.updateMany({ where: { id, status: { notIn: [...MISSION_OVER] } }, data: { status: 'cancelled', finishedAt: new Date(), waitReason: null, waitDetail: null, nextCheckAt: null } });
  if (!r.count) throw conflict('Este encargo ya terminó.');
  await prisma.missionStep.updateMany({ where: { missionId: id, status: { notIn: ['completed', 'failed', 'skipped'] } }, data: { status: 'cancelled', state: {} } });
  await cancelJobs({ missionId: id }, 'Encargo cancelado');
  await letGo({ missionId: id }, 'Cancelaste el encargo antes de publicar.');
  await withdrawApprovals({ missionId: id }, 'Cancelaste el encargo');
  await audit({ userId, actor: 'user', action: 'mission.cancelled', result: 'success', details: { missionId: id }, ip });
  await recordActivity({ userId, missionId: id, type: 'mission.over', summary: 'Cancelaste un encargo' });
  await publishEvent(userId, { type: 'mission', missionId: id, status: 'cancelled' });
  await publishEvent(userId, { type: 'browser', change: 'job' });
}

/** Goes back to the step that failed and to the ones after it. What was done is not done again. */
export async function retryMission(userId: string, id: string) {
  const m = await own(userId, id);
  if (!['failed', 'partially_completed'].includes(m.status)) throw conflict('Solo se puede repetir lo que no salió.');
  if (!m.steps.length) {
    await prisma.mission.update({ where: { id }, data: { approvedAt: null } });
    return replanMission(userId, id, m.goal);
  }
  const from = m.steps.find((s) => s.status === 'failed' || (s.status === 'completed' && s.verified === false));
  if (!from) throw conflict('No hay ningún paso que repetir.');
  // Every reading that failed, and what was concluded without them. A post that came out is never touched.
  const published = m.steps.some((s) => OUTSIDE.includes(s.kind));
  const campaign = m.steps.some((s) => s.kind === 'campaign') && POSTS.includes(from.kind);
  const again = m.steps.filter((s) => s.position === from.position || (s.position > from.position && ((s.status === 'skipped' && s.error) || (WRITES_WHATSAPP.includes(from.kind) && WRITES_WHATSAPP.includes(s.kind) && s.status === 'failed') || (campaign && POSTS.includes(s.kind) && s.status === 'failed') || (from.kind === 'browse' && !published && (s.status === 'failed' || ['think', 'save'].includes(s.kind))))));
  await prisma.$transaction([
    prisma.missionStep.updateMany({ where: { id: { in: again.map((s) => s.id) } }, data: { status: 'created', state: {}, error: null, verified: null, startedAt: null, finishedAt: null, attempts: { increment: 1 } } }),
    prisma.mission.update({ where: { id }, data: { status: 'ready', error: null, result: null, finishedAt: null, attempts: { increment: 1 }, nextCheckAt: new Date() } }),
  ]);
  await publishEvent(userId, { type: 'mission', missionId: id, status: 'ready' });
  await wakeMission(id);
}

export interface PersonReport {
  done: boolean;
  text?: string;
  items?: Item[];
}

/** The person did their part (or decided to skip it), perhaps with what they found there. */
export async function reportStep(userId: string, id: string, stepId: string, report: PersonReport) {
  const m = await own(userId, id);
  const step = m.steps.find((s) => s.id === stepId);
  if (!step) throw notFound('Paso');
  if (m.waitReason !== 'manual' || step.status !== 'waiting_approval') throw conflict('Este paso no está esperando por ti.');
  const text = report.text?.trim() ?? '';
  const manual = asObject<{ manual?: { capture: boolean; resume: boolean; url: string } }>(step.state).manual;
  if (report.done && manual?.resume) {
    // They signed in: Juanita goes back to the page and carries on.
    await prisma.missionStep.update({ where: { id: stepId }, data: { status: 'running', state: { ...asObject(step.state), manual: null, page: null, url: asObject<StepInput>(step.input).url } } });
  } else if (report.done) {
    const items = [...(report.items ?? []), ...groupsInText(text)].slice(0, 60);
    const captures = manual?.capture ?? asObject<StepInput>(step.input).capture;
    if (captures && !text && !items.length) throw badRequest('Los pasos siguientes necesitan lo que encontraste. Léelo desde el panel o pégalo aquí.');
    const output: StepOutput = { text: text || (items.length ? `Encontraste ${items.length}.` : 'Dijiste que está hecho.'), items, byPerson: true };
    await prisma.missionStep.update({ where: { id: stepId }, data: { status: 'completed', output: output as object, verified: null, state: {}, finishedAt: new Date() } });
  } else {
    await prisma.missionStep.update({ where: { id: stepId }, data: { status: 'skipped', state: {}, finishedAt: new Date() } });
  }
  await recordActivity({ userId, missionId: id, type: 'mission.by_person', summary: `${report.done ? 'Hiciste' : 'Saltaste'}: ${step.title}` });
  const r = await prisma.mission.updateMany({ where: { id, status: 'waiting_approval' }, data: { status: 'ready', waitReason: null, waitDetail: null, nextCheckAt: new Date() } });
  if (r.count) await publishEvent(userId, { type: 'mission', missionId: id, status: 'ready' });
  await wakeMission(id);
}

/* ------------------------------ Repeating ------------------------------ */

/** Repeats a finished mission every so often with the plan the person already accepted. */
export async function repeatMission(userId: string, id: string, intervalMinutes: number) {
  const m = await own(userId, id);
  if (!m.approvedAt) throw badRequest('Acepta antes el plan de este encargo.');
  const existing = await prisma.schedule.findFirst({ where: { userId, kind: 'mission', config: { path: ['missionId'], equals: id } } });
  if (existing) throw conflict('Este encargo ya se repite. Puedes cambiarlo en Revisiones programadas.');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const when = { cron: null, intervalMinutes, timezone: user.timezone };
  const s = await prisma.schedule.create({ data: { userId, name: `Encargo: ${m.title}`.slice(0, 120), kind: 'mission', ...when, config: { missionId: id }, nextRunAt: initialNextRun(when) } });
  await recordActivity({ userId, missionId: id, type: 'schedule.created', summary: `Este encargo se repetirá: ${m.title}` });
  return s;
}

/** Starts another round of a repeated mission. Actions outside Juanita ask for approval, unless an authorization covers them. */
export async function repeatNow(userId: string, scheduleId: string, missionId: string, jobRunId: string) {
  const m = await prisma.mission.findFirst({ where: { id: missionId, userId }, include: { steps: { orderBy: { position: 'asc' } } } });
  if (!m) throw new Error('El encargo que se repetía ya no existe');
  const open = await prisma.mission.findFirst({ where: { scheduleId, status: { notIn: [...MISSION_OVER] } } });
  if (open) return { skipped: true, reason: 'La vez anterior todavía está abierta', missionId: open.id };
  const key = `${userId}:run:${jobRunId}`;
  const again = await prisma.mission.upsert({
    where: { idempotencyKey: key },
    update: {},
    create: {
      userId,
      goal: m.goal,
      words: m.words,
      photos: m.photos,
      title: m.title,
      understanding: m.understanding,
      unsupported: m.unsupported as Prisma.InputJsonValue,
      origin: 'schedule',
      scheduleId,
      status: 'ready',
      approvedAt: new Date(),
      idempotencyKey: key,
      nextCheckAt: new Date(),
      steps: { create: m.steps.filter((s) => !(s.status === 'skipped' && !s.error)).map((s, position) => ({ position, kind: s.kind, title: s.title, level: s.level, input: s.input as Prisma.InputJsonValue })) },
    },
  });
  await publishEvent(userId, { type: 'mission', missionId: again.id, status: 'ready' });
  await wakeMission(again.id);
  return { missionId: again.id };
}

/* ------------------------------ The person's groups ------------------------------ */

/** Opens the list of the person's groups in Facebook and notes them. They asked for it with a button. */
export async function readMyGroups(userId: string) {
  const open = await prisma.mission.findFirst({ where: { userId, status: { notIn: [...MISSION_OVER] }, steps: { some: { kind: 'my_groups' } } } });
  if (open) return open;
  const m = await prisma.mission.create({
    data: {
      userId,
      goal: 'Mira en Facebook en qué grupos estoy y apúntalos',
      title: 'Apuntar tus grupos de Facebook',
      understanding: 'Abro la lista de tus grupos en Facebook y los apunto en Juanita, para saber dónde puedo publicar.',
      origin: 'web',
      status: 'ready',
      approvedAt: new Date(),
      nextCheckAt: new Date(),
      steps: { create: [{ position: 0, kind: 'my_groups', title: 'Leer la lista de tus grupos', level: 'read', input: { site: FACEBOOK, url: MY_GROUPS_URL } }] },
    },
  });
  await recordActivity({ userId, missionId: m.id, type: 'mission.created', summary: `Nuevo encargo: ${m.title}` });
  await publishEvent(userId, { type: 'mission', missionId: m.id, status: 'ready' });
  await wakeMission(m.id);
  return m;
}

/* ------------------------------ Everything at once ------------------------------ */

/** Emergency STOP: nothing new starts, what waits is withdrawn and what is approved has to be asked again. */
export async function stopMissions(userId: string) {
  const r = await prisma.mission.updateMany({ where: { userId, status: { notIn: ['paused', ...MISSION_OVER] } }, data: { status: 'paused', waitReason: 'stopped', waitDetail: 'Parada de emergencia', nextCheckAt: null } });
  const jobs = await cancelJobs({ userId }, 'Parada de emergencia');
  await prisma.approval.updateMany({ where: { userId, status: 'approved' }, data: { status: 'expired', error: 'Parada de emergencia' } });
  await takeBackCampaigns(userId);
  return { missionsPaused: r.count, browserJobsCancelled: jobs.count };
}

export async function resumeStoppedMissions(userId: string) {
  const stopped = await prisma.mission.findMany({ where: { userId, status: 'paused', waitReason: 'stopped' }, select: { id: true } });
  for (const { id } of stopped) await resumeMission(userId, id);
  return stopped.length;
}

/** The permission or the browser that some missions were waiting for has arrived. */
export async function wakeWaiting(userId: string, statuses: MissionStatus[]) {
  for (const { id } of await prisma.mission.findMany({ where: { userId, status: { in: statuses } }, select: { id: true } })) await wakeMission(id);
}

/** What a mission has cost so far, in millionths of a dollar and in tokens. */
export async function missionCosts(ids: string[]) {
  const rows = await prisma.aiUsage.groupBy({ by: ['missionId'], where: { missionId: { in: ids } }, _sum: { costMicros: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true }, _count: true });
  return new Map(rows.map((r) => [r.missionId!, { usd: (r._sum.costMicros ?? 0) / 1_000_000, inputTokens: (r._sum.inputTokens ?? 0) + (r._sum.cacheReadTokens ?? 0) + (r._sum.cacheWriteTokens ?? 0), outputTokens: r._sum.outputTokens ?? 0, requests: r._count }]));
}
