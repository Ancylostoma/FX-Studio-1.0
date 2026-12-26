import type { MissionStep } from '../../generated/prisma/client.ts';
import { asObject, prisma } from '../../db.ts';
import { sha256 } from '../../lib/crypto.ts';
import type { StepOutput } from './types.ts';

/* What is new in a page since the last time Juanita read it for this person. Of what was there she keeps only
 * a mark for each line, never the line: it is enough to know whether it was already there. */

/** "hace 3 h", "12 min", "2 d": it changes by itself, so it says nothing about being new. */
const AGO = /\b(hace )?(aproximadamente |alrededor de |about )?(\d+|una?|an?|unos|unas) ?(s|seg|segundos?|m|min|minutos?|h|horas?|d|dias?|sem|semanas?|mes(es)?|a|anos?|w|mins?|hours?|minutes?|hrs?|days?|weeks?)\b( ago)?/g;
const MAX_MARKS = 1500;

const bare = (line: string) =>
  line
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(AGO, ' ')
    .replace(/[^\p{L}]+/gu, ' ')
    .trim();
/** Null for what is too short to tell apart, and for the titles that Juanita puts herself. */
function mark(line: string): string | null {
  if (/^(\[Publicación \d+\]|Grupo: )/.test(line)) return null;
  const words = bare(line);
  return words.length < 8 ? null : sha256(words).slice(0, 10);
}
export const marksOf = (text: string) => [...new Set(text.split('\n').flatMap((l) => mark(l) ?? []))];
export const joinMarks = (now: string[], before: string[] = []) => [...new Set([...now, ...before])].slice(0, MAX_MARKS);

export interface Before {
  at: Date;
  marks: Set<string>;
  pages: Set<string>;
}
const place = (url: string) => url.split(/[?#]/)[0]!.replace(/\/$/, '').toLowerCase();

/** The last time that this same page was read to the end, in any of the person's missions. */
export async function lastLook(userId: string, step: Pick<MissionStep, 'id'>, url: string): Promise<Before | null> {
  const s = await prisma.missionStep.findFirst({
    where: { id: { not: step.id }, kind: 'browse', status: 'completed', finishedAt: { not: null }, mission: { userId }, input: { path: ['url'], equals: url } },
    orderBy: { finishedAt: 'desc' },
  });
  const out = s && asObject<Partial<StepOutput>>(s.output);
  return out?.marks?.length ? { at: s!.finishedAt!, marks: new Set(out.marks), pages: new Set((out.visited ?? []).map((v) => place(v.url))) } : null;
}

export const NEW = '(nuevo)';
/** The text of a page with a sign in front of each line that was not there the last time. */
export function pointOutNew(text: string, url: string, before: Before | null): { text: string; says: string } {
  if (!before?.pages.has(place(url))) return { text, says: 'Es la primera vez que miras esta página: no sabes qué es nuevo desde la última vez. Di lo que hay y, si se ve, de cuándo es.' };
  let fresh = 0;
  const lines = text.split('\n').map((l) => {
    const m = mark(l);
    if (!m || before.marks.has(m)) return l;
    fresh++;
    return `${NEW} ${l}`;
  });
  return { text: lines.join('\n'), says: `La última vez que miraste esta página fue el ${before.at.toISOString().slice(0, 16).replace('T', ' ')} (UTC). ${fresh ? `Lo que empieza por ${NEW} no estaba entonces; lo demás ya estaba.` : 'No hay nada que no estuviera entonces.'}` };
}
