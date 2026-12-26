import { prisma } from '../db.ts';
import { similarity } from '../connectors/facebook.ts';
import type { Item } from './missions/types.ts';

/* Facebook communities: puts in order what the person found and compares it with what they already have.
 * Joining is always done by the person. */

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** "https://m.facebook.com/groups/ventasbayamo/?ref=x" → "https://www.facebook.com/groups/ventasbayamo". */
export function groupUrl(url: string): string | null {
  const id = /^https:\/\/(?:www\.|m\.|web\.)?facebook\.com\/groups\/([\w.-]+)/i.exec(url)?.[1];
  // /groups/feed, /groups/discover… are pages of Facebook, not groups.
  return id && !['feed', 'discover', 'joins', 'create', 'search', 'notifications'].includes(id.toLowerCase()) ? `https://www.facebook.com/groups/${id}` : null;
}

/** The same, only if the address is the group itself and not one of its posts or pages. */
export const groupHome = (url: string): string | null => (/\/groups\/[\w.-]+\/?(?:[?#].*)?$/i.test(url) ? groupUrl(url) : null);

/** Group addresses inside any text that the person wrote or pasted. */
export function groupsInText(text: string): Item[] {
  return text.split('\n').flatMap((line) =>
    [...line.matchAll(/https:\/\/(?:www\.|m\.|web\.)?facebook\.com\/groups\/[\w.-]+/gi)].flatMap(([u]) => {
      const url = groupUrl(u);
      const title = line.replace(/https?:\/\/\S+/g, '').replace(/^[\s\d.)·•*:|-]+|[\s:|–-]+$/g, '').slice(0, 150);
      return url ? [{ title: title || url.split('/').at(-1)!, url }] : [];
    }),
  );
}

export type Membership = 'member' | 'requested' | 'to_join' | 'new';
export interface ComparedGroup extends Item {
  url: string;
  membership: Membership;
  score: number;
}

const SAYS: Record<Membership, string> = { member: 'Ya estás dentro', requested: 'Ya pediste entrar', to_join: 'Ya está en tu lista para unirte', new: 'Nuevo para ti' };

/** Marks which ones the person already has and orders the new ones by how much they fit the request. */
export async function compareGroups(userId: string, found: Item[], wanted: { topics: string[]; place: string }): Promise<ComparedGroup[]> {
  const saved = await prisma.facebookGroup.findMany({ where: { userId } });
  const byUrl = new Map(saved.map((g) => [groupUrl(g.url), g]));
  const topics = [...new Set(wanted.topics.map(plain).filter((t) => t.length > 2))];
  const place = plain(wanted.place).split(/[,/]/)[0]!.trim();
  const unique = new Map<string, Item>();
  for (const i of found) {
    const url = i.url && groupUrl(i.url);
    if (url && !unique.has(url)) unique.set(url, { ...i, url });
  }
  const out = [...unique.values()].map((i): ComparedGroup => {
    const mine = byUrl.get(i.url!) ?? saved.find((g) => plain(g.name) === plain(i.title));
    const twin = mine ? null : saved.find((g) => similarity(g.name, i.title) >= 0.8);
    const about = plain(`${i.title} ${i.note ?? ''}`);
    const hits = topics.filter((t) => about.includes(t));
    const inPlace = Boolean(place) && about.includes(place);
    const reasons = [
      inPlace && `es de ${wanted.place}`,
      hits.length && `trata de ${hits.join(', ')}`,
      !inPlace && place && `no dice que sea de ${wanted.place}`,
      !hits.length && topics.length && 'el nombre no menciona los temas que buscas',
      twin && `se parece mucho a «${twin.name}», que ya tienes`,
    ].filter(Boolean);
    const membership = (mine?.membership as Membership) ?? 'new';
    return { title: i.title, url: i.url!, membership, score: hits.length * 2 + (inPlace ? 3 : 0), note: `${SAYS[membership]}${reasons.length ? `: ${reasons.join('; ')}` : ''}.` };
  });
  const order = (g: ComparedGroup) => (g.membership === 'new' ? 100 : 0) + g.score;
  return out.sort((a, b) => order(b) - order(a));
}

/** Groups where the person is for sure: Facebook lists them as theirs, or a post of theirs was seen there. */
export async function noteMember(userId: string, groups: Item[]) {
  const saved = new Map((await prisma.facebookGroup.findMany({ where: { userId } })).map((g) => [groupUrl(g.url), g]));
  let added = 0;
  for (const g of groups) {
    const url = g.url && groupUrl(g.url);
    if (!url) continue;
    const mine = saved.get(url);
    if (mine) {
      if (mine.membership !== 'member') await prisma.facebookGroup.update({ where: { id: mine.id }, data: { membership: 'member' } });
      continue;
    }
    saved.set(url, await prisma.facebookGroup.create({ data: { userId, name: g.title.slice(0, 150), url, membership: 'member', mode: 'assisted' } }));
    added++;
  }
  return added;
}

/** Juanita has just read this group for the person: the next time she starts with the others. */
export async function noteReview(userId: string, url: string) {
  const at = groupUrl(url);
  const mine = at && (await prisma.facebookGroup.findMany({ where: { userId } })).find((g) => groupUrl(g.url) === at);
  if (mine) await prisma.facebookGroup.update({ where: { id: mine.id }, data: { lastReviewAt: new Date() } });
}

/** Puts the new ones in the person's list "por unirse". Being a member is noted by noteMember. */
export async function saveGroupsToJoin(userId: string, groups: Item[]) {
  const saved = new Set((await prisma.facebookGroup.findMany({ where: { userId }, select: { url: true } })).map((g) => groupUrl(g.url)));
  const fresh = groups.flatMap((g) => {
    const url = g.url && groupUrl(g.url);
    if (!url || saved.has(url)) return [];
    saved.add(url);
    return [{ userId, name: g.title.slice(0, 150), url, notes: g.note?.slice(0, 500) ?? null, membership: 'to_join', mode: 'assisted' }];
  });
  if (fresh.length) await prisma.facebookGroup.createMany({ data: fresh });
  return fresh.length;
}
