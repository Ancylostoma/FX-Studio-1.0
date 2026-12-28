import { prisma } from '../db.ts';
import { unknownNumbers } from './ads.ts';
import { askedFor, ordersMessage, ordersStatus, refuses } from './intent.ts';

/* What can go out in the person's name without them looking at it: only facts that came from them. A phone,
 * a price or a link that was read in somebody else's post, or that the model made up, is stopped here. */

/** What the person wrote themselves in Juanita, which is where the facts of a post can come from. */
export async function givenByPerson(userId: string, from: { conversationId?: string | null; words?: string | null }): Promise<string> {
  const [messages, ads, memories, groups] = await Promise.all([
    from.conversationId ? prisma.message.findMany({ where: { conversationId: from.conversationId, role: 'user', conversation: { userId } }, orderBy: { createdAt: 'desc' }, take: 40, select: { content: true } }) : [],
    prisma.ad.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50, select: { details: true } }),
    prisma.memory.findMany({ where: { userId, source: 'user' }, take: 200, select: { content: true } }),
    prisma.facebookGroup.findMany({ where: { userId, membership: 'member' }, select: { url: true } }),
  ]);
  return [from.words ?? '', ...messages.map((m) => m.content), ...ads.map((a) => a.details), ...memories.map((m) => m.content), ...groups.map((g) => g.url)].join('\n');
}

const DRAFTS = ['draft_created', 'media_ready'];

/**
 * What the person has ordered with this message. If they asked to publish, Juanita asked them for something
 * that was missing and now they answer it, the order is both messages together. Once it has been carried out,
 * it is not an order any more.
 */
export async function wordsOfOrder(conversationId: string, history: { role: string; content: string; createdAt: Date }[], input: string): Promise<string> {
  if (askedFor(input) !== 'draft' || refuses(input)) return input;
  const said = history.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim());
  const words = [input];
  for (let i = said.length - 1, back = 0; back < 3 && said[i]?.role === 'assistant'; back++) {
    let asked = false;
    for (; said[i]?.role === 'assistant'; i--) asked ||= said[i]!.content.includes('?');
    const before = said[i--];
    if (!asked || !before) break;
    words.unshift(before.content);
    if (askedFor(before.content) !== 'publish' && !ordersMessage(before.content) && !ordersStatus(before.content)) continue;
    if (before.createdAt.getTime() < Date.now() - 86400_000) break;
    const since = { conversationId, createdAt: { gt: before.createdAt } };
    const [publications, missions] = await Promise.all([prisma.publication.count({ where: { ...since, status: { notIn: DRAFTS } } }), prisma.mission.count({ where: since })]);
    return publications || missions ? input : words.join('\n');
  }
  return input;
}

/**
 * The same in the panel of the extension, where the conversation is only on the screen. "Ábrelos tú" says little
 * without what they had asked for just before. What was already carried out does not count again, and an earlier
 * "publica" only counts if Juanita asked something about it and this is the answer.
 */
export function wordsInPanel(history: { who: 'person' | 'juanita'; text: string; did?: boolean }[], input: string): string {
  if (refuses(input)) return input;
  const words = [input];
  for (let i = history.length - 1; i > 0 && words.length < 4; i -= 2) {
    const [asked, answer] = [history[i - 1]!, history[i]!];
    if (answer.who !== 'juanita' || asked.who !== 'person' || answer.did || refuses(asked.text)) break;
    if (askedFor(asked.text) === 'publish' && askedFor(input) !== 'publish' && !answer.text.includes('?')) break;
    words.unshift(asked.text);
  }
  return words.join('\n');
}

const LINK = /(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|info|me|link|shop|store|app|site|online|io|ly|gl|cu|es|mx|us|eu|tv|co)\b(?:\/\S*)?|(?<![\w.])@[\w.]{3,}/gi;
const bare = (link: string) => link.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[)\].,;:!?»"']+$/, '').replace(/\/$/, '');
/** Things that bind whoever sells. */
const PROMISES = [/garant[ií]a/i, /factura/i, /env[ií]os?\b|domicilio|mensajer[ií]a/i];

/** Numbers, links and promises of a text that are not in what the person gave. */
export function notFromPerson(text: string, given: string, now = new Date()): string[] {
  const known = given.toLowerCase();
  const links = (text.match(LINK) ?? []).filter((l) => !known.includes(bare(l)));
  const years = [now.getFullYear(), now.getFullYear() + 1].map(String);
  const numbers = unknownNumbers(text.replace(LINK, ' '), given).filter((n) => !years.includes(n));
  const promises = PROMISES.flatMap((re) => (re.test(given) ? [] : (text.match(re) ?? []).slice(0, 1)));
  return [...new Set([...links, ...numbers, ...promises])].slice(0, 6);
}
