import type { Mission, MissionStep } from '../../generated/prisma/client.ts';
import { asObject, prisma } from '../../db.ts';
import { badRequest, conflict, notFound } from '../../lib/errors.ts';
import { recordActivity } from '../audit.ts';
import { tellConversation } from '../telling.ts';
import { groupUrl } from '../communities.ts';
import { publishEvent } from '../events.ts';
import { chosen, groupsNamed } from '../groupNames.ts';
import { refuses } from '../intent.ts';
import type { StepInput } from './plan.ts';
import type { StepContext, StepResult } from './types.ts';
import { wakeMission } from './wake.ts';

/* "Publica en el grupo de pokemon". If only one of their groups has that word, it is that one. If there are several,
 * Juanita asks which, once and before writing anything, and goes on by herself with the answer. */

/** More than these are not a question, they are a list. */
const MAX_OPTIONS = 12;
const ASKED_FOR = 86400_000;
/** How the question begins, wherever it is asked. */
export const WHICH = '¿En cuál publico?';
const YES = /^\P{L}*(s[ií]|es[ea]|ok|dale|correcto|yes)(?!\p{L})[^?]{0,30}$/iu;

export interface Option {
  id: string;
  name: string;
}
interface State {
  options?: Option[];
  picked?: string[];
}

/** Whether a step is waiting to know where it publishes, for this same name. */
const waitsFor = (s: MissionStep, name: string) => {
  const to = asObject<StepInput>(s.input).to;
  return s.kind === 'publish_facebook' && s.status === 'created' && to?.type === 'facebook_group' && !to.url && (to.name ?? '') === name;
};

export async function chooseGroup(ctx: StepContext): Promise<StepResult> {
  const { mission: m, step } = ctx;
  const { name = '', all = false, guess } = asObject<StepInput>(step.input).to ?? {};
  const waiting = m.steps.filter((s) => waitsFor(s, name));
  if (!waiting.length) return { is: 'done', verified: true, output: { text: 'Ya sé en qué grupo es.' } };

  const { options, picked } = asObject<State>(step.state);
  const mine = await prisma.facebookGroup.findMany({ where: { userId: m.userId, membership: 'member' }, orderBy: { createdAt: 'asc' } });
  const fit = picked ? mine.filter((g) => picked.includes(g.id)) : groupsNamed(name, mine, all);
  if (!fit.length) {
    const some = mine.slice(0, 12).map((g) => g.name).join(', ');
    return { is: 'failed', error: `Entre tus grupos de Facebook no veo ninguno que se llame «${name}».${some ? ` Tienes: ${some}${mine.length > 12 ? '…' : ''}.` : ''} Dime otro nombre o pega su enlace.` };
  }
  if (fit.length > 1 && !picked && !all) {
    const list = [...fit.filter((g) => g.id === guess), ...fit.filter((g) => g.id !== guess)].slice(0, MAX_OPTIONS).map((g) => ({ id: g.id, name: g.name }));
    const detail = name ? `${WHICH} Tienes ${fit.length} grupos con «${name}» en el nombre` : `${WHICH} No me dijiste el grupo`;
    if (JSON.stringify(options) !== JSON.stringify(list)) {
      await ctx.save({ options: list } satisfies State);
      await tellConversation(m.userId, m.conversationId, `${detail}:\n${list.map((o, i) => `${i + 1}. ${o.name}`).join('\n')}\n\nContéstame aquí con el nombre, o di «todos».`);
    }
    return { is: 'wait', reason: 'choose', detail };
  }

  // One post for each group. The first takes the place of the step that was waiting.
  const row = (g: (typeof fit)[number]) => ({ title: `Publicar en ${g.name}`.slice(0, 150), input: { to: { type: 'facebook_group', id: g.id, name: g.name, url: groupUrl(g.url) ?? g.url } } as object });
  const [first, ...rest] = fit;
  const [one, ...extra] = waiting;
  const later = m.steps.filter((s) => s.position > one!.position).reverse();
  await prisma.$transaction([
    prisma.missionStep.deleteMany({ where: { id: { in: extra.map((s) => s.id) } } }),
    ...later.filter((s) => !extra.includes(s)).map((s) => prisma.missionStep.update({ where: { id: s.id }, data: { position: s.position + rest.length } })),
    prisma.missionStep.update({ where: { id: one!.id }, data: row(first!) }),
    prisma.missionStep.createMany({ data: rest.map((g, i) => ({ missionId: m.id, position: one!.position + 1 + i, kind: one!.kind, level: one!.level, ...row(g) })) }),
  ]);
  return { is: 'done', verified: true, output: { text: `Es ${fit.map((g) => `«${g.name}»`).join(', ')}.` } };
}

/** What the person has to choose from, for the ones that show the mission. */
export const optionsOf = (s: Pick<MissionStep, 'kind' | 'state'>) => (ASKS.includes(s.kind) ? asObject<State>(s.state).options : undefined);
/** The ones that ask which chat of WhatsApp keep their question in the same place. There it is always one. */
const ASKS = ['choose_group', 'read_whatsapp', 'send_whatsapp', 'tidy_whatsapp'];

/** The person said which one, or which ones. */
export async function pickGroups(userId: string, id: string, stepId: string, groups: string[]): Promise<Option[]> {
  const m = await prisma.mission.findFirst({ where: { id, userId }, include: { steps: true } });
  const step = m?.steps.find((s) => s.id === stepId);
  if (!m || !step) throw notFound('Encargo');
  const options = optionsOf(step) ?? [];
  if (m.waitReason !== 'choose' || !options.length) throw conflict('Este encargo ya no está preguntando.');
  const picked = options.filter((o) => groups.includes(o.id)).slice(0, step.kind === 'choose_group' ? undefined : 1);
  if (!picked.length) throw badRequest('Elige uno de la lista.');
  await prisma.missionStep.update({ where: { id: stepId }, data: { status: 'running', state: { ...asObject(step.state), options: options.map(({ id, name }) => ({ id, name })), picked: picked.map((o) => o.id) } } });
  await recordActivity({ userId, missionId: id, type: 'mission.by_person', summary: `Elegiste: ${picked.map((o) => o.name).join(', ')}` });
  const r = await prisma.mission.updateMany({ where: { id, status: 'waiting_approval' }, data: { status: 'ready', waitReason: null, waitDetail: null, nextCheckAt: new Date() } });
  if (r.count) await publishEvent(userId, { type: 'mission', missionId: id, status: 'ready' });
  await wakeMission(id);
  return picked;
}

/**
 * They answered with words, right there where they were asked: "el de latinoamerica". Null when nothing was being asked,
 * or when what they wrote is something else.
 */
export async function answerWhich(userId: string, text: string, where: { conversationId: string } | { origin: 'extension' }): Promise<{ mission: Mission; picked: Option[] } | null> {
  if (refuses(text)) return null;
  const asking = await prisma.mission.findMany({ where: { userId, ...where, waitReason: 'choose', updatedAt: { gt: new Date(Date.now() - ASKED_FOR) } }, include: { steps: true }, orderBy: { updatedAt: 'desc' }, take: 5 });
  for (const m of asking) {
    const step = m.steps.find((s) => s.status === 'waiting_approval' && optionsOf(s)?.length);
    const options = (step && optionsOf(step)) ?? [];
    const one = step && step.kind !== 'choose_group';
    const picked = one && options.length === 1 && YES.test(text) ? options : chosen(text, options);
    if (one && picked && picked.length > 1) continue; // to one of them, and not to all
    if (step && picked?.length) return { mission: m, picked: await pickGroups(userId, m.id, step.id, picked.map((o) => o.id)) };
  }
  return null;
}
