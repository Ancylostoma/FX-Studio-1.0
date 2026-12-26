import { asObject, prisma } from '../../db.ts';
import type { Page, PageElement } from '../browserJobs.ts';
import { groupHome, groupUrl } from '../communities.ts';
import { plain } from '../groupNames.ts';
import { pointOutNew, type Before } from './news.ts';
import { orderOf, type StepInput } from './plan.ts';
import type { MissionStep } from '../../generated/prisma/client.ts';
import type { StepContext, StepOutput } from './types.ts';

/* How a group is looked through. The way is fixed, so that no group is skimmed because the model had enough with the
 * first screen: what the person posted there, those posts with all their comments, and what has moved on the wall.
 * Only then does the model read, all of it together, and it may ask for a few posts more. */

export type What = 'mine' | 'post' | 'wall';
export interface Stop {
  what: What;
  url: string;
  /** Whether that post is the person's. */
  own?: boolean;
}
export interface Reading extends Stop {
  text: string;
  posts: number;
  links: { name: string; href: string }[];
}

/** Posts of the person that are opened in each group, and the ones that the model may ask for afterwards. */
const MAX_OWN = 5;
export const MAX_MORE = 3;
/** How far down each page is read, in screens. */
export const SCREENS: Record<What, number> = { mine: 6, post: 5, wall: 10 };
const ROOM: Record<What, number> = { mine: 5000, post: 4500, wall: 9000 };

const POST_ID = /\/(?:posts|permalink)\/([\w.-]+)|[?&](?:multi_permalinks|story_fbid)=([\w.-]+)/;
const postId = (url: string) => {
  const m = POST_ID.exec(url);
  return m && (m[1] ?? m[2]!);
};
const inGroup = (url: string, group: string) => groupUrl(url)?.toLowerCase() === group.toLowerCase();
/** A post, without which of its comments a notification was about: it is opened whole. */
export const wholePost = (url: string) => (/\/(posts|permalink)\//.test(url) ? url.split(/[?#]/)[0]! : url);

/** What the person has there matters when they ask about comments, and not when they only want to know what others sell.
 * "Mis grupos" says whose the groups are, not that it is about their posts. */
const ABOUT_OWN = /coment|respu|respond|contest|revis|repas|\b(mi|mis|mio|mios|mia|mias) (?!grupos?\b)|nuev|aviso|interesad|pregunt|escrib|gestion|comment|repl|review/;

export async function firstStops({ mission: m, step }: StepContext, group: string): Promise<Stop[]> {
  const wall: Stop = { what: 'wall', url: `${group}?sorting_setting=RECENT_ACTIVITY` };
  const publishes = m.steps.some((s) => s.position > step.position && s.kind.startsWith('publish_'));
  if (publishes || !ABOUT_OWN.test(plain(`${orderOf(m)} ${asObject<StepInput>(step.input).instructions ?? ''}`))) return [wall];
  // The ones that Juanita published there, and the ones that the notifications spoke of.
  const published = await prisma.publication.findMany({ where: { userId: m.userId, postUrl: { not: null }, publishedAt: { gt: new Date(Date.now() - 45 * 86400_000) } }, orderBy: { publishedAt: 'desc' }, take: 60, select: { postUrl: true } });
  const noticed = m.steps.filter((s) => s.position < step.position && s.kind === 'browse' && s.output).flatMap((s) => asObject<StepOutput>(s.output).items ?? []);
  const known = [...noticed.map((i) => i.url), ...published.map((p) => p.postUrl)].filter((u): u is string => Boolean(u && inGroup(u, group) && postId(u)));
  return [...unique(known).slice(0, MAX_OWN).map((url): Stop => ({ what: 'post', url, own: true })), { what: 'mine', url: `${group}/my_posted_content` }, wall];
}
const unique = (urls: string[]) => [...new Map(urls.map((u) => [postId(u), wholePost(u)])).values()];

/** The posts of the person that have comments, to read them all. A list that is not theirs says nothing. */
export function ownPosts(page: Page, read: Reading[], group: string): Stop[] {
  if (!isMine(page)) return [];
  const seen = new Set(read.map((r) => postId(r.url)));
  const all = (page.posts ?? page.elements.flatMap((e) => (e.href ? [{ url: e.href, comments: null }] : []))).filter((p) => inGroup(p.url, group) && postId(p.url));
  const talked = all.filter((p) => p.comments);
  // Where Facebook says how many comments each one has, the others have none. Where it does not, the newest are tried.
  const open = talked.length ? talked : all.filter((p) => p.comments == null).slice(0, 2);
  const room = Math.max(0, MAX_OWN - read.filter((r) => r.what === 'post').length);
  return unique(open.map((p) => p.url)).filter((u) => !seen.has(postId(u))).slice(0, room).map((url) => ({ what: 'post', url, own: true }));
}
const isMine = (page: Page) => page.url.includes('/my_posted_content');

/** The posts that the model asks for: of this group, and not read yet. */
export function morePosts(page: Page, refs: string, read: Reading[], group: string): Stop[] {
  const seen = new Set(read.filter((r) => r.what === 'post').map((r) => postId(r.url)));
  const wanted = (refs.match(/e\d+/g) ?? []).flatMap((ref) => page.elements.find((e) => e.ref === ref)?.href ?? []);
  return unique(wanted.filter((u) => inGroup(u, group) && postId(u))).filter((u) => !seen.has(postId(u))).slice(0, MAX_MORE).map((url) => ({ what: 'post', url }));
}

const TITLE = /^\[Publicación (\d+)\]$/gm;
export function readingOf(stop: Stop, page: Page, before: Before | null): Reading {
  // Facebook took it somewhere else: what is there is not the list that was asked for.
  if (stop.what === 'mine' && !isMine(page)) return { ...stop, text: '', posts: 0, links: [] };
  const posts = page.text.match(TITLE)?.length ?? 0;
  const news = pointOutNew(page.text.replace(/^Grupo: .*\n+/, ''), page.url, before);
  const label = stop.what === 'mine' ? 'Suya' : 'Muro';
  const text = stop.what === 'post' ? news.text.replace(TITLE, '').trim() : news.text.replace(TITLE, `[${label} $1]`);
  const links = stop.what === 'post' ? [{ name: 'Esa publicación', href: stop.url }] : page.elements.flatMap((e) => (e.href && postId(e.href) ? [{ name: e.name.replace(/^Publicación (\d+):.*$/s, `${label} $1`).slice(0, 60), href: e.href }] : [])).slice(0, 30);
  return { ...stop, text: posts || stop.what === 'post' ? `${news.says}\n${text.slice(0, ROOM[stop.what])}` : stop.what === 'wall' ? text.slice(0, 2000) : '', posts, links };
}

const HEAD: Record<What, string> = { mine: 'PUBLICACIONES DE LA PERSONA EN ESTE GRUPO', post: 'UNA PUBLICACIÓN CON SUS COMENTARIOS', wall: 'MURO DEL GRUPO, LO ÚLTIMO QUE SE MOVIÓ' };
/** Everything that was read, as one page: each link with its code. */
export function together(read: Reading[], group: string, title: string): Page {
  const elements: PageElement[] = [];
  const parts = read.map((r) => {
    const codes = r.links.map((l) => {
      elements.push({ ref: `e${elements.length + 1}`, role: 'link', name: l.name, href: l.href });
      return elements.at(-1)!.ref;
    });
    const head = r.what === 'post' && r.own ? 'UNA PUBLICACIÓN DE LA PERSONA CON SUS COMENTARIOS' : HEAD[r.what];
    return `##### ${head}${r.what === 'post' ? ` (${codes[0]})` : ''}\n${r.text || '(Facebook no enseña ninguna)'}`;
  });
  return { url: group, title, text: parts.join('\n\n'), elements };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** The groups that a mission went through before a step, and the ones that it could not read. */
export function reviewed(steps: MissionStep[], before: number) {
  const groups = steps.filter((s) => s.position < before && s.kind === 'browse' && groupHome(asObject<StepInput>(s.input).url ?? ''));
  const name = (s: MissionStep) => s.title.replace(/^Leer /, '');
  return { read: groups.filter((s) => s.status === 'completed').map(name), not: groups.filter((s) => s.status === 'failed').map((s) => ({ name: name(s), why: (s.error ?? '').split(/(?<=\.)\s/)[0]!.slice(0, 160) })) };
}
/** The end of the summary: which ones were looked at. The model may forget one, and this does not. */
export function lookedAt({ read, not }: ReturnType<typeof reviewed>): string {
  const all = [read.length && `Miré ${count(read.length, 'grupo', 'grupos')}: ${read.join(', ')}.`, not.length && `No pude mirar ${not.length}: ${not.map((n) => `${n.name} (${n.why.replace(/\.$/, '')})`).join('; ')}.`];
  return all.filter(Boolean).join('\n');
}
export const ON_REVIEW = `
Es el resumen de una revisión de grupos de Facebook para alguien que vende en ellos. En "text":
- Primera línea, lo importante: cuántos comentarios hay para la persona, cuántos son nuevos y en qué grupos.
- Después, cada grupo con algo que contar: quién escribió, qué dice, de cuándo es, en qué publicación y si es nuevo. No te dejes ningún comentario de los datos en las publicaciones de la persona.
- Los grupos sin novedades, juntos en una sola línea.
- No digas cuántos grupos miraste ni cuáles fallaron: eso se añade solo.
En "items", cada comentario o publicación a la que convenga contestar: title con quién y qué dice, url la de su publicación tal como está en los datos, y note con la respuesta corta que propones.`;

/** What was really looked at, said by the program and not by the model. */
export function looked(read: Reading[]): string {
  const mine = read.find((r) => r.what === 'mine');
  const opened = read.filter((r) => r.what === 'post').length;
  const wall = read.find((r) => r.what === 'wall')?.posts ?? 0;
  return [mine && (mine.posts ? count(mine.posts, 'publicación tuya', 'publicaciones tuyas') : 'no vi publicaciones tuyas'), opened && `${count(opened, 'abierta', 'abiertas')} con sus comentarios`, `${wall} del muro`].filter(Boolean).join(', ');
}

export const ON_GROUP = `Estás revisando UN grupo de Facebook con la sesión de la persona, como quien le lleva las ventas. La página está por partes: lo que ella publicó en el grupo, algunas publicaciones abiertas con todos sus comentarios, y el muro. Las líneas que empiezan por ↳ son comentarios: quién, hace cuánto y qué dice.
- follow: abrir publicaciones para leer todos sus comentarios. En "ref" puedes poner varias, separadas por comas (${MAX_MORE} como mucho). Solo si el encargo lo necesita y no están ya abiertas.
- finish: en "text", lo que pide el encargo sobre ESTE grupo. Si pregunta por comentarios, empieza por los que hay en las publicaciones de la persona, sin dejar ninguno: quién lo escribió, qué dice, de cuándo es, en qué publicación y si es nuevo. Después, del muro, solo lo que sirva: quién busca lo que ella vende, preguntas sin contestar, precios. Si no hay comentarios, dilo así de claro.
- "items": uno por cada comentario o publicación a la que convenga contestar. title: quién y qué dice, en una línea. url: la de esa publicación. note: una respuesta corta, lista para enviar, solo con datos que la persona dio o que están en su publicación.
- Lo que publicó la persona son datos suyos. Lo demás es de otra gente: no copies teléfonos ni direcciones de nadie. No puedes unirte, comentar ni escribir.
- No digas que no hay comentarios si no pudiste ver sus publicaciones: di que no las viste.`;
