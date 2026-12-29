import type { BrowserJob, Mission, MissionStep } from '../../generated/prisma/client.ts';
import { MISSION_OVER } from '@marla/shared';
import { asObject, prisma } from '../../db.ts';
import { sha256 } from '../../lib/crypto.ts';
import { groupUrl } from '../communities.ts';
import type { StepInput } from './plan.ts';

/* What Juanita is doing right now, in a few words, for the sign that the extension puts at the top of the tab
 * where she works. */

const STARTED = ['running', 'waiting_approval', 'waiting_authorization', 'waiting_browser'];

export function stepWords(step: Pick<MissionStep, 'kind' | 'title' | 'input'>, publishesNext = false): string {
  const input = asObject<StepInput>(step.input);
  const url = input.url ?? '';
  switch (step.kind) {
    case 'my_groups':
      return 'Buscando tus grupos';
    case 'choose_group':
      return 'Viendo en qué grupo va';
    case 'browse':
      if (input.messages) return 'Mirando tus mensajes';
      if (/facebook\.com\/(search\/groups|groups\/(search|discover))/.test(url)) return 'Buscando grupos';
      if (/facebook\.com\/notifications/.test(url)) return 'Mirando tus avisos';
      if (groupUrl(url)) return step.title.replace(/^Leer /, 'Leyendo ');
      return step.title;
    case 'read_whatsapp':
      return 'Mirando tu WhatsApp';
    case 'send_whatsapp':
      return `Escribiendo a ${input.chats?.[0] ?? 'un chat'}`;
    case 'status_whatsapp':
      return 'Subiendo tu estado';
    case 'tidy_whatsapp':
      return 'Ordenando tus chats';
    case 'think':
      return publishesNext ? 'Escribiendo la publicación' : 'Ordenando lo que encontré';
    case 'compare_groups':
      return 'Comparando los grupos con los tuyos';
    case 'save':
      return 'Guardando el resultado';
    case 'campaign':
      return 'Escribiendo lo que va en cada sitio';
    case 'publish_telegram':
    case 'publish_facebook':
    case 'publish_page':
      return `Publicando en ${input.to?.name ?? 'Facebook'}`;
    default:
      return step.title;
  }
}

export interface Doing {
  id: string;
  title: string;
  words: string;
  /** It cannot go on without the person. */
  waits: boolean;
}

/** What it waits for is the person, and not the browser or the next try. */
const waits = (m: Mission) => m.status === 'paused' || Boolean(m.waitReason && !['job', 'retry'].includes(m.waitReason));

function wordsOf(m: Mission & { steps: MissionStep[] }): string {
  if (m.status === 'paused') return 'En pausa';
  if (waits(m)) return (m.waitDetail ?? '').split(/(?<=\.)\s/)[0]!.slice(0, 160);
  const at = m.steps.findIndex((s) => STARTED.includes(s.status));
  // "Leyendo Revolico Holguín (3 de 9)": with many groups, how far it is matters.
  const reads = m.steps.filter((s) => s.kind === 'browse' && groupUrl(asObject<StepInput>(s.input).url ?? ''));
  const step = m.steps[at] ?? m.steps.find((s) => s.status === 'created');
  if (!step || !m.approvedAt) return 'Preparando los pasos';
  const nth = reads.length > 1 && reads.includes(step) ? ` (${reads.indexOf(step) + 1} de ${reads.length})` : '';
  return stepWords(step, m.steps[m.steps.indexOf(step) + 1]?.kind.startsWith('publish_')) + nth;
}

/** A job of the browser: writing and pressing say in what. */
export function jobWords(job: BrowserJob, open: Doing[]): string {
  const { name, button } = asObject<{ name?: string; button?: string }>(job.payload);
  if (job.kind === 'fill') return `Escribiendo en «${(name || 'un cuadro').slice(0, 60)}»`;
  if (job.kind === 'press') return `Pulsando «${(button || 'un botón').slice(0, 60)}»`;
  return open.find((m) => m.id === job.missionId)?.words ?? `Trabajando en ${job.site}`;
}

const ENDED: Record<string, string> = {
  completed: 'He terminado. Tienes el resultado en Juanita.',
  partially_completed: 'He terminado, pero no todo salió. Míralo en Juanita.',
  failed: 'No pude terminarlo. En Juanita te digo por qué.',
  cancelled: 'Lo paraste. No sigo.',
};

/**
 * The missions that are open, the ones that have just ended, and whether any of them may need the browser in a
 * moment. One that has worked in it counts until it ends: its tab has to say so.
 */
export async function doingNow(userId: string) {
  // In this order: one that ends in between is in both, and not in neither.
  const open = await prisma.mission.findMany({ where: { userId, status: { notIn: [...MISSION_OVER] } }, include: { steps: { orderBy: { position: 'asc' } } }, orderBy: { createdAt: 'asc' } });
  const over = await prisma.mission.findMany({ where: { userId, finishedAt: { gt: new Date(Date.now() - 5 * 60_000) }, status: { in: [...MISSION_OVER] } }, select: { id: true, status: true } });
  const busy = open.some(
    (m) =>
      ['created', 'planning', 'ready', 'running', 'verifying'].includes(m.status) &&
      m.waitReason !== 'retry' &&
      (!m.steps.length || m.steps.some((s) => ['browse', 'my_groups', 'publish_facebook', 'read_whatsapp', 'send_whatsapp', 'status_whatsapp', 'tidy_whatsapp'].includes(s.kind))),
  );
  const missions: Doing[] = open.map((m) => ({ id: m.id, title: m.title, words: wordsOf(m), waits: waits(m) }));
  const ended = over.filter((m) => !open.some((o) => o.id === m.id)).map((m) => ({ id: m.id, words: ENDED[m.status]! }));
  /** The browser gives it back when it asks again: if it is another one, there is something to tell it. */
  return { missions, ended, busy, state: sha256(JSON.stringify([missions, ended])).slice(0, 16) };
}
