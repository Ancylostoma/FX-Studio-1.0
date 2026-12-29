import { MAX_PLACES } from '@marla/shared';
import type { MissionStep } from '../../generated/prisma/client.ts';
import { asObject, prisma } from '../../db.ts';
import { permissionsOf } from '../../connectors/base.ts';
import { chatUrl } from '../../connectors/telegram.ts';
import { groupUrl } from '../communities.ts';
import { sitePermission, WHATSAPP } from '../sites.ts';
import { telegramChats } from '../telegram.ts';
import type { PlannedStep, StepInput } from './plan.ts';

/* The places that a campaign can go to, as the steps of a mission. */

/** In this order: what does not need the browser does not wait for the one that does. */
export const POSTS: string[] = ['publish_telegram', 'publish_page', 'publish_facebook', 'status_whatsapp'];
export { MAX_PLACES };
/** Groups that are proposed when they did not say where. */
const USUAL_GROUPS = 3;

type To = NonNullable<StepInput['to']>;
/** The step that publishes in a place. Without one, it is their status. */
export function stepFor(to: To | 'status'): PlannedStep {
  if (to === 'status') return { kind: 'status_whatsapp', title: 'Subir tu estado de WhatsApp', level: 'execute', input: { site: WHATSAPP } };
  const kind = { telegram_channel: 'publish_telegram', facebook_page: 'publish_page', facebook_group: 'publish_facebook', facebook_profile: 'publish_facebook' }[to.type] as PlannedStep['kind'];
  return { kind, title: `Publicar en ${to.name ?? 'Facebook'}`.slice(0, 150), level: 'execute', input: { ...(to.connectorId ? { connectorId: to.connectorId } : {}), to } };
}

export const channelsOf = async (userId: string) => (await telegramChats(userId)).filter((c) => c.action).map((c) => ({ id: c.id, name: c.title, url: chatUrl(c) ?? undefined, connectorId: c.connectorId, can: c.can, ai: c.ai }));
export type Channel = Awaited<ReturnType<typeof channelsOf>>[number];
export const channelTo = (c: Channel): To => ({ type: 'telegram_channel', id: c.id, name: c.name, url: c.url, connectorId: c.connectorId });

/** Whether a place still exists for this person, to use it again. */
async function stillThere(userId: string, { kind, input }: PlannedStep): Promise<boolean> {
  if (kind === 'status_whatsapp' || input.to?.type === 'facebook_profile') return true;
  if (kind === 'publish_telegram') return (await channelsOf(userId)).some((c) => c.can && c.id === input.to?.id);
  if (kind === 'publish_page') return (await prisma.connectorAccount.findMany({ where: { userId, id: input.connectorId ?? '' } })).some((c) => permissionsOf(c).action);
  return (await prisma.facebookGroup.findMany({ where: { userId, membership: 'member' } })).some((g) => groupUrl(g.url) === groupUrl(input.to?.url ?? ''));
}
/** For when they ask for a campaign and do not say where: the places of the last one, or the ones that they use. */
export async function usualPlaces(userId: string): Promise<PlannedStep[]> {
  const last = await prisma.mission.findFirst({ where: { userId, AND: [{ steps: { some: { kind: 'campaign', status: 'completed' } } }, { steps: { some: { kind: { in: POSTS }, status: 'completed' } } }] }, orderBy: { createdAt: 'desc' }, include: { steps: { orderBy: { position: 'asc' } } } });
  const before = (last?.steps ?? []).filter((s: MissionStep) => POSTS.includes(s.kind) && s.status === 'completed').map((s): PlannedStep => {
    const { site, connectorId, to } = asObject<StepInput>(s.input);
    return { kind: s.kind as PlannedStep['kind'], title: s.title, level: 'execute', input: { ...(site ? { site } : {}), ...(connectorId ? { connectorId } : {}), ...(to ? { to } : {}) } };
  });
  const there = await Promise.all(before.map((s) => stillThere(userId, s)));
  if (there.some(Boolean)) return before.filter((_, i) => there[i]);

  const [channels, pages, posts, mine, whatsapp] = await Promise.all([
    channelsOf(userId),
    prisma.connectorAccount.findMany({ where: { userId, type: 'facebook_pages', status: 'connected' }, orderBy: { createdAt: 'asc' } }),
    prisma.publication.findMany({ where: { userId, destinationType: 'facebook_group', status: 'published' }, orderBy: { publishedAt: { sort: 'desc', nulls: 'last' } }, take: 50 }),
    prisma.facebookGroup.findMany({ where: { userId, membership: 'member' } }),
    sitePermission(userId, WHATSAPP),
  ]);
  const page = pages.find((c) => permissionsOf(c).action);
  const groups = [...new Set(posts.map((p) => groupUrl(p.destinationUrl ?? '')))].flatMap((url) => mine.filter((g) => groupUrl(g.url) === url)).slice(0, USUAL_GROUPS);
  return [
    ...channels.filter((c) => c.can).slice(0, 1).map((c) => stepFor(channelTo(c))),
    ...(page ? [{ kind: 'publish_page', title: `Publicar en ${page.label}`.slice(0, 150), level: 'execute', input: { connectorId: page.id } } satisfies PlannedStep] : []),
    ...groups.map((g) => stepFor({ type: 'facebook_group', id: g.id, name: g.name, url: groupUrl(g.url) ?? g.url })),
    ...(whatsapp ? [stepFor('status')] : []),
  ];
}
