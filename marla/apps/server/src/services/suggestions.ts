import type { Mission, Suggestion } from '../generated/prisma/client.ts';
import { SUGGESTION_TYPES, type SuggestionType } from '@marla/shared';
import { asObject, prisma } from '../db.ts';
import { conflict, notFound } from '../lib/errors.ts';
import { recordActivity } from './audit.ts';
import { publishEvent } from './events.ts';
import { createMission, repeatMission } from './missions/index.ts';

/* Ideas for the person, taken by counting what is really there (no AI, no guesses, no cost). Each one says
 * why it appears and what accepting it does. Accepting never does anything outside Juanita: it opens a
 * screen, repeats a mission whose plan was accepted, or asks for a new one, whose plan has to be accepted. */

const MAX_SHOWN = 6;
const DAY = 86400_000;
/** After saying no, the same thing does not come back for a month. */
const REST_DAYS = 30;

type Action = { kind: 'link'; to: string } | { kind: 'mission'; goal: string } | { kind: 'repeat'; missionId: string; intervalMinutes: number };
interface Idea {
  type: SuggestionType;
  /** What it is about: the same thing is suggested once. */
  key: string;
  title: string;
  reason: string;
  context?: string;
  benefit?: string;
  permissions?: string[];
  action: Action;
}

const some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const names = (rows: string[]) => rows.slice(0, 3).join(', ') + (rows.length > 3 ? '…' : '');
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

type Rule = (userId: string, now: Date) => Promise<Idea[]>;

const RULES: Rule[] = [
  async (userId, now) => {
    const late = await prisma.task.findMany({ where: { userId, status: { in: ['pending', 'running'] }, dueAt: { lt: now } }, orderBy: { dueAt: 'asc' } });
    if (!late.length) return [];
    return [{ type: 'overdue_tasks', key: late.map((t) => t.id).join(','), title: `Tienes ${some(late.length, 'tarea vencida', 'tareas vencidas')}`, reason: 'Su fecha ya pasó y siguen sin terminar.', context: names(late.map((t) => t.title)), action: { kind: 'link', to: '/tasks' } }];
  },
  async (userId, now) => {
    const open = await prisma.facebookItem.groupBy({ by: ['groupId'], where: { userId, isQuestion: true, answered: false, flagged: false, createdAt: { lt: new Date(now.getTime() - 3600_000), gt: new Date(now.getTime() - 14 * DAY) } }, _count: true, _max: { createdAt: true } });
    const groups = await prisma.facebookGroup.findMany({ where: { id: { in: open.map((o) => o.groupId) } } });
    return open.map((o) => ({ type: 'unanswered_questions', key: `${o.groupId}:${o._max.createdAt?.toISOString().slice(0, 10)}`, title: `${some(o._count, 'pregunta sin responder', 'preguntas sin responder')} en ${groups.find((g) => g.id === o.groupId)?.name}`, reason: 'Guardaste esas preguntas y ninguna está marcada como respondida.', permissions: ['Facebook: tú publicas las respuestas'], action: { kind: 'link', to: '/facebook' } }));
  },
  async (userId, now) => {
    const down = await prisma.connectorAccount.findMany({ where: { userId, status: 'error' } });
    return down.map((c) => ({ type: 'connector_down', key: `${c.id}:${now.toISOString().slice(0, 7)}`, title: `${c.label} no funciona`, reason: 'La última revisión de ese servicio dio error.', context: c.lastError?.slice(0, 200), action: { kind: 'link', to: '/connectors' } }));
  },
  async (userId, now) => {
    const ads = await prisma.ad.findMany({ where: { userId, status: 'ready', revolicoAt: null, facebookAt: null, createdAt: { lt: new Date(now.getTime() - DAY) } }, orderBy: { createdAt: 'desc' } });
    if (!ads.length) return [];
    return [{ type: 'ad_unpublished', key: ads.map((a) => a.id).join(','), title: `${some(ads.length, 'anuncio escrito', 'anuncios escritos')} y sin publicar`, reason: 'Hace más de un día que están listos y no los marcaste como publicados.', context: names(ads.map((a) => a.title)), permissions: ['En Revolico publicas tú; en Facebook, Juanita con tu visto bueno'], action: { kind: 'link', to: '/ads' } }];
  },
  async (userId, now) => {
    const groups = await prisma.facebookGroup.findMany({ where: { userId, membership: 'to_join', createdAt: { lt: new Date(now.getTime() - 2 * DAY) } } });
    if (!groups.length) return [];
    return [{ type: 'group_to_join', key: groups.map((g) => g.id).join(','), title: `${some(groups.length, 'grupo te espera', 'grupos te esperan')} en tu lista para unirte`, reason: 'Llevan más de dos días en la lista.', context: names(groups.map((g) => g.name)), permissions: ['Facebook: tú pulsas «Unirme»'], action: { kind: 'link', to: '/facebook' } }];
  },
  async (userId, now) => {
    const groups = await prisma.facebookGroup.findMany({ where: { userId, membership: 'member', monitor: true, lastReviewAt: { lt: new Date(now.getTime() - 7 * DAY) } }, orderBy: { lastReviewAt: 'asc' }, take: 1 });
    return groups.map((g) => ({ type: 'group_stale', key: `${g.id}:${g.lastReviewAt!.toISOString()}`, title: `Hace más de una semana que no miras ${g.name}`, reason: `La última vez fue el ${g.lastReviewAt!.toISOString().slice(0, 10)}.`, permissions: ['Facebook: tú abres el grupo'], action: { kind: 'mission', goal: `Ayúdame a ponerme al día en el grupo de Facebook «${g.name}» (${g.url}): yo lo abro y te enseño lo que hay; tú me resumes lo importante y las preguntas que puedo responder.` } }));
  },
  async (userId, now) => {
    const missions = await prisma.mission.findMany({ where: { userId, status: { in: ['completed', 'partially_completed'] }, origin: { not: 'schedule' }, approvedAt: { not: null }, createdAt: { gt: new Date(now.getTime() - 21 * DAY) } }, orderBy: { createdAt: 'desc' } });
    const repeated = await prisma.schedule.findMany({ where: { userId, kind: 'mission' } });
    const taken = new Set(repeated.map((s) => String(asObject(s.config).missionId)));
    const same = new Map<string, Mission[]>();
    for (const m of missions) same.set(plain(m.goal), [...(same.get(plain(m.goal)) ?? []), m]);
    return [...same.values()].flatMap((group) => {
      if (group.length < 3 || group.some((m) => taken.has(m.id))) return [];
      return [{ type: 'recurring_mission' as const, key: plain(group[0]!.goal).slice(0, 150), title: `¿Repito cada día «${group[0]!.title}»?`, reason: `Me lo pediste ${group.length} veces en tres semanas.`, benefit: `Te ahorras pedirlo: fueron ${group.length} veces.`, permissions: ['Lo que salga de Juanita seguirá pidiendo tu aprobación'], action: { kind: 'repeat' as const, missionId: group[0]!.id, intervalMinutes: 1440 } }];
    });
  },
  async (userId, now) => {
    const waiting = await prisma.mission.findMany({ where: { userId, status: { startsWith: 'waiting' }, updatedAt: { lt: new Date(now.getTime() - DAY) } }, take: 3 });
    return waiting.map((m) => ({ type: 'mission_waiting', key: `${m.id}:${m.waitReason}`, title: `«${m.title}» sigue esperando`, reason: 'Lleva más de un día parado.', context: m.waitDetail ?? undefined, action: { kind: 'link', to: `/control/${m.id}` } }));
  },
];

/** Looks at everything again: adds what is new and takes away what is no longer true. */
export async function refreshSuggestions(userId: string, now = new Date()) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const ideas = (await Promise.all(RULES.map((r) => r(userId, now)))).flat().filter((i) => !user.mutedSuggestions.includes(i.type));
  const keys = ideas.map((i) => `${i.type}:${i.key}`.slice(0, 400));
  await prisma.suggestion.updateMany({ where: { userId, status: { in: ['new', 'postponed'] }, type: { not: 'next_step' }, dedupeKey: { notIn: keys } }, data: { status: 'gone' } });
  for (const i of ideas) await add(userId, i, now);
  await prisma.suggestion.updateMany({ where: { userId, status: 'postponed', postponedUntil: { lt: now } }, data: { status: 'new', postponedUntil: null } });
}

async function add(userId: string, i: Idea, now = new Date()) {
  const dedupeKey = `${i.type}:${i.key}`.slice(0, 400);
  const content = { title: i.title.slice(0, 200), reason: i.reason, context: i.context ?? null, benefit: i.benefit ?? null, permissions: i.permissions ?? [], action: i.action as object };
  const old = await prisma.suggestion.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey } } });
  if (old && ['new', 'postponed'].includes(old.status)) return void (await prisma.suggestion.update({ where: { id: old.id }, data: content }));
  if (old && old.status !== 'gone' && old.decidedAt && now.getTime() - old.decidedAt.getTime() < REST_DAYS * DAY) return;
  await prisma.suggestion.upsert({ where: { userId_dedupeKey: { userId, dedupeKey } }, create: { userId, type: i.type, dedupeKey, ...content }, update: { ...content, status: 'new', decidedAt: null, createdAt: now } });
  await publishEvent(userId, { type: 'suggestion' });
}

/** What a mission itself says that would be good to do next. */
export async function suggestNext(m: Mission, next: string[]) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: m.userId } });
  if (user.mutedSuggestions.includes('next_step')) return;
  for (const goal of next) await add(m.userId, { type: 'next_step', key: plain(goal).slice(0, 200), title: goal, reason: `Sale de lo que encontré en «${m.title}».`, action: { kind: 'mission', goal: `${goal}\n\nViene del encargo «${m.title}».` } });
}

export async function listSuggestions(userId: string): Promise<Suggestion[]> {
  return prisma.suggestion.findMany({ where: { userId, status: 'new' }, orderBy: { createdAt: 'desc' }, take: MAX_SHOWN });
}

async function decide(userId: string, id: string, data: { status: string; postponedUntil?: Date }) {
  const r = await prisma.suggestion.updateMany({ where: { id, userId, status: { in: ['new', 'postponed'] } }, data: { ...data, decidedAt: new Date() } });
  if (!r.count) throw conflict('Esa idea ya no está.');
  await publishEvent(userId, { type: 'suggestion' });
}

/** Accepting opens a door; nothing goes out of Juanita by itself. */
export async function acceptSuggestion(userId: string, id: string, origin: 'web' | 'extension'): Promise<{ link: string }> {
  const s = await prisma.suggestion.findFirst({ where: { id, userId } });
  if (!s) throw notFound('Idea');
  const action = asObject(s.action) as unknown as Action;
  let link: string;
  if (action.kind === 'mission') link = `/control/${(await createMission(userId, { goal: action.goal, origin: 'suggestion', key: `suggestion:${s.id}:${s.createdAt.getTime()}` })).id}`;
  else if (action.kind === 'repeat') {
    await repeatMission(userId, action.missionId, action.intervalMinutes);
    link = '/schedules';
  } else link = action.to;
  await decide(userId, id, { status: 'accepted' });
  await recordActivity({ userId, type: 'suggestion.accepted', summary: `Aceptaste una idea: ${s.title}`, details: { origin } });
  return { link };
}

export const rejectSuggestion = (userId: string, id: string) => decide(userId, id, { status: 'rejected' });
export const postponeSuggestion = (userId: string, id: string, days: number) => decide(userId, id, { status: 'postponed', postponedUntil: new Date(Date.now() + days * DAY) });

/** Never again this kind of idea, until the person turns it back on. */
export async function muteSuggestions(userId: string, type: SuggestionType, muted: boolean) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const next = SUGGESTION_TYPES.filter((t) => (t === type ? muted : user.mutedSuggestions.includes(t)));
  await prisma.user.update({ where: { id: userId }, data: { mutedSuggestions: next } });
  if (muted) await prisma.suggestion.updateMany({ where: { userId, type, status: { in: ['new', 'postponed'] } }, data: { status: 'rejected', decidedAt: new Date() } });
  await publishEvent(userId, { type: 'suggestion' });
  return next;
}

/** For the worker: everybody who uses Juanita. */
export async function refreshAllSuggestions() {
  const users = await prisma.user.findMany({ where: { automationStopped: false }, select: { id: true } });
  for (const u of users) await refreshSuggestions(u.id);
}

