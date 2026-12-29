/* Which of the person's groups they mean. People do not say whole names: "los grupos de revolico" are all the
 * ones with that word, and "el grupo de pokemon" is Pokémon Latinoamérica if there is no other. They also write
 * in a hurry, without accents and with letters out of place. */

export interface Named {
  name: string;
  url?: string | null;
}

export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const tokens = (s: string) => plain(s).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Words that do not tell one group from another. */
const FILLER = new Set('a al cada con de del e el ed en es esta este fb facebook group groups grupo grupos in la las llama llamado llaman lo los lsa lso mi mis my o of para por que se son su sus the todas todo todos tu tus un una uno y all'.split(' '));
export const wordsOf = (s: string) => tokens(s).filter((w) => w.length > 1 && !FILLER.has(w) && !like(w, 'grupo') && !like(w, 'grupos'));

/** How many letters have to be changed, added, taken out or swapped with the next one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1);
    }
  }
  return d[a.length]![b.length]!;
}
/** The same word with a slip: "pokenom", "revolcio", "grupso". */
function like(a: string, b: string): boolean {
  if (a === b) return true;
  const long = Math.max(a.length, b.length);
  return Math.min(a.length, b.length) >= 5 && a[0] === b[0] && distance(a, b) <= (long >= 7 ? 2 : 1);
}
/** What was said against a word of the name: "revolico" is in "RevolicoHabana", and "ventas" is "venta". */
const same = (said: string, inName: string) => said === inName || (said.length >= 4 && inName.includes(said)) || (inName.length >= 4 && said.startsWith(inName) && said.length - inName.length <= 2);
/** Slips are only looked for when nothing is written like that: "casas" and "cosas" are not the same. */
const WAYS = [same, (a: string, b: string) => same(a, b) || like(a, b)];

/**
 * The groups that a name, or a part of it, speaks of: all of them. A whole name of several words is that group and
 * no other, unless they asked for all the ones that are called like that.
 */
export function groupsNamed<T extends Named>(name: string, groups: T[], all = false): T[] {
  const wanted = wordsOf(name);
  const exact = groups.filter((g) => plain(g.name) === plain(name) || (wanted.length > 0 && wordsOf(g.name).join(' ') === wanted.join(' ')));
  if (!wanted.length) return exact.length ? exact : groups; // "todos", "mis grupos"
  if (exact.length && wanted.length > 1 && !all) return exact;
  for (const way of WAYS) {
    const found = groups.filter((g) => wanted.every((w) => wordsOf(g.name).some((n) => way(w, n))));
    if (found.length) return found;
  }
  // "Revolico y Pokemon": two names in one.
  const parts = plain(name).split(/\s*[,;/]\s*|\s+(?:y|e|o|and|or)\s+/).filter((p) => wordsOf(p).length);
  if (parts.length > 1) return [...new Set(parts.flatMap((p) => groupsNamed(p, groups, all)))];
  // They said more than the name says: "Ventas Holguín oficial".
  return groups.filter((g) => wordsOf(g.name).length > 0 && wordsOf(g.name).every((n) => wanted.some((w) => same(w, n))));
}

type Way = (a: string, b: string) => boolean;
/** Words that go together, and where they are in the line. */
interface Run {
  words: string[];
  from: number;
  to: number;
}
/** The words of a line that name this group, by the ones that go together. "Pokemon… en La Habana" is two things. */
function runs(g: Named, line: string, way: Way): Run[] {
  const names = wordsOf(g.name);
  const found: Run[] = [];
  tokens(line).forEach((w, i) => {
    if (w.length < 2 || FILLER.has(w) || !names.some((n) => way(w, n))) return;
    const near = found.at(-1);
    if (near && i - near.to <= 3) Object.assign(near, { words: [...new Set([...near.words, w])], to: i });
    else found.push({ words: [w], from: i, to: i });
  });
  return found;
}
/** The words of a text that name this group. The ones that were said to name another one whole are of that one. */
function heard(g: Named, text: string, way: Way, others: Named[]): string[] {
  return text.split('\n').flatMap((line) => {
    const mine = runs(g, line, way);
    const whole = (o: Named) => runs(o, line, same).filter((r) => wordsOf(o.name).every((n) => r.words.some((w) => same(w, n))));
    const taken = mine.length > 1 ? others.filter((o) => o !== g && wordsOf(o.name).length > 1).flatMap(whole) : [];
    const free = mine.filter((r) => !taken.some((t) => r.from >= t.from && r.to <= t.to));
    return (free.length ? free : mine).reduce<string[]>((best, r) => (r.words.length > best.length ? r.words : best), []);
  });
}

export interface Meant<T> {
  /** The words that they used for it. */
  name: string;
  /** The groups that fit those words as well as this one. */
  groups: T[];
  /** Whether they spoke of several: "los grupos de…", "todos los de…". */
  all: boolean;
}
/**
 * Somebody (the model) picked this group from what the person said. Which others fit the same words? Null when what
 * they said does not name it at all.
 */
export function meant<T extends Named>(picked: T, text: string, groups: T[]): Meant<T> | null {
  if (picked.url && text.includes(picked.url)) return { name: picked.name, groups: [picked], all: false };
  for (const way of WAYS) {
    const said = heard(picked, text, way, groups);
    if (!said.length) continue;
    const all = speaksOfSeveral(text, said);
    const fit = groups.filter((g) => said.every((w) => wordsOf(g.name).some((n) => way(w, n))));
    // The whole name was said, and it is not only one word that others have too.
    const whole = fit.filter((g) => wordsOf(g.name).length > 1 && wordsOf(g.name).every((n) => said.some((w) => way(w, n))));
    return { name: said.join(' '), groups: whole.length && !all ? whole : fit, all };
  }
  return null;
}

const SEVERAL = new Set(['todos', 'todas', 'cada', 'varios', 'varias', 'all', 'every', 'groups']);
const isGroups = (w: string) => w === 'grupos' || (w !== 'grupo' && w.includes('s') && like(w, 'grupos'));
const isGroup = (w: string) => w === 'grupo' || w === 'group' || (!isGroups(w) && like(w, 'grupo'));
/** "en el grupo de…", and not "en este grupo", which is the one that they have in front. */
export const speaksOfGroup = (text: string): boolean =>
  text.split('\n').some((line) => {
    const all = tokens(line);
    return all.some((w, i) => (isGroup(w) || isGroups(w)) && !['este', 'ese', 'this'].includes(all[i - 1] ?? ''));
  });
/** The groups that a text names: after "el grupo de…" by any of its words, and otherwise only by the whole name. */
export function namedIn<T extends Named>(text: string, groups: T[]): T[] {
  const loose = speaksOfGroup(text);
  return groups.filter((g) => {
    const said = meant(g, text, groups);
    return said && (loose || (wordsOf(g.name).length > 1 && said.name.split(' ').length >= wordsOf(g.name).length));
  });
}

/** "en los grupos de revolico", "en todos los de revolico"; and not "en el grupo de pokemon". Without a name, anywhere. */
export function speaksOfSeveral(text: string, name: string[] = []): boolean {
  return text.split('\n').some((line) => {
    const all = tokens(line);
    if (!name.length) return all.some(isGroups);
    return all.some((w, at) => {
      if (!name.includes(w)) return false;
      for (let i = at - 1; i >= Math.max(0, at - 6); i--) {
        const t = all[i]!;
        if (isGroups(t) || SEVERAL.has(t)) return true;
        if (['los', 'las', 'mis'].includes(t) && ['de', 'del', 'que'].includes(all[i + 1]!)) return true;
        if (isGroup(t) || ['el', 'un', 'mi'].includes(t)) return false;
      }
      return false;
    });
  });
}

const ORDER = [['1', 'primero', 'primera'], ['2', 'segundo', 'segunda'], ['3', 'tercero', 'tercera'], ['4', 'cuarto', 'cuarta'], ['5', 'quinto', 'quinta']];
const EVERY = ['todos', 'todas', 'ambos', 'ambas', 'all', 'both'];
/** What goes around a name when somebody answers. With more than one other word, they are speaking of something else. */
const AROUND = new Set('ahi alli dale ese esa favor hazlo mejor nombre nomas ok okey porfa porfavor pon ponlo pues publica publicalo publicala publicar quiero seria si solo also please yes just'.split(' '));

/** What they answer when they are asked which one: "el de latinoamerica", "todos", "el segundo". Null if it is not an answer. */
export function chosen<T extends Named>(text: string, options: T[]): T[] | null {
  const said = tokens(text);
  if (!said.length || said.length > 14 || text.includes('?')) return null;
  const names = options.flatMap((o) => wordsOf(o.name));
  const others = wordsOf(text).filter((w) => !AROUND.has(w) && !ORDER.flat().includes(w) && !EVERY.includes(w) && !names.some((n) => same(w, n) || like(w, n)));
  if (others.length > 1) return null;
  if (said.some((w) => EVERY.includes(w))) return options;
  // What tells one from the others: the word that they share does not.
  const own = (o: T) => wordsOf(o.name).filter((n) => !options.every((x) => wordsOf(x.name).includes(n)));
  for (const way of WAYS) {
    const score = options.map((o) => ({ o, own: own(o), hits: own(o).filter((n) => said.some((w) => !FILLER.has(w) && way(w, n))) })).filter((s) => s.hits.length);
    if (!score.length) continue;
    // "Cuba" is the one that is called only that, and "Cuba Oriente" is not also "Cuba".
    const full = score.filter((s) => s.hits.length === s.own.length);
    const apart = full.filter((s) => !full.some((x) => x !== s && x.own.length > s.own.length && s.own.every((n) => x.own.includes(n))));
    const most = Math.max(...score.map((s) => s.hits.length));
    const best = (apart.length ? apart : score.filter((s) => s.hits.length === most)).map((s) => s.o);
    return best.length === 1 || said.some((w) => w === 'y' || w === 'and') ? best : null;
  }
  const whole = options.filter((o) => wordsOf(o.name).length > 0 && wordsOf(o.name).join(' ') === wordsOf(text).join(' '));
  if (whole.length === 1) return whole;
  const n = said.length <= 5 ? ORDER.findIndex((names) => said.some((w) => names.includes(w))) : -1;
  return n >= 0 && options[n] ? [options[n]!] : null;
}

/** Words of an order about messages that are not the name of anybody. */
const NOT_NAMES = new Set('mensaje mensajes messenger mesenger chat chats inbox nuevo nuevos nueva nuevas ultimo ultimos mira mirar revisa revisar lee leer leeme dime dice dijo tengo hay quien algo cliente clientes persona personas'.split(' '));
/** The chats of whoever the order names: «¿qué me dijo María?». Slips count only when nobody is called just like that. */
export function chatsNamed(chats: string[], order: string): string[] {
  const said = tokens(order).filter((w) => w.length > 2 && !FILLER.has(w) && !NOT_NAMES.has(w));
  for (const way of [(a: string, b: string) => a === b, like]) {
    const found = chats.filter((c) => tokens(c).some((n) => n.length > 2 && !FILLER.has(n) && said.some((w) => way(w, n))));
    if (found.length) return found;
  }
  return [];
}
