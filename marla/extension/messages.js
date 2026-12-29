/**
 * Reads the person's chats in Messenger. The extension puts it in the page only for an order of theirs, with the
 * permission that they give for this and for nothing else. It presses nothing and writes nothing.
 *
 * The list says who wrote, what and when, and looking at it tells nobody. Opening a chat does: the other person may
 * see «Visto». Juanita only asks for one when the person named who it is with.
 */
(() => {
const { clean, covered, now, pageAt, settled, stopped, wait, watch } = globalThis.juanitaFacebook;
const CHATS_MAX = 60;
/** The tests make it shorter. */
const PATIENCE = 1;

const CHAT = /^\/messages\/(e2ee\/)?t\/[\w.-]+/;
const pathOf = (a) => CHAT.exec(new URL(a.getAttribute('href'), location.href).pathname)?.[0];
const shown = (el) => el.getClientRects().length > 0;
/** Messenger says it only for those who listen to the page instead of seeing it. */
const UNREAD = /^(mensajes? (sin leer|no leídos?)|unread messages?)\s*:?\s*/i;

/** The person's encrypted chats are behind a number that only they know. */
const asksForPin = () => [...document.querySelectorAll('[role="dialog"], form')].some((d) => shown(d) && /\bPIN\b/.test(d.innerText));

/** What is in thick letters, apart from the name, has not been read. */
const thick = (row, name) => [...row.querySelectorAll('*')].some((e) => !e.children.length && shown(e) && e.textContent.trim().length > 2 && !name.includes(e.textContent.trim()) && Number(getComputedStyle(e).fontWeight) >= 600);

const links = () => [...document.querySelectorAll('a[href*="/messages/"]')].filter((a) => pathOf(a) && shown(a));

function rows(found) {
  for (const a of links()) {
    const path = pathOf(a);
    if (found.has(path) || found.size >= CHATS_MAX) continue;
    const around = a.closest('[role="row"], [role="listitem"], li');
    const row = around && ![...around.querySelectorAll('a[href]')].some((o) => ![undefined, path].includes(pathOf(o))) ? around : a;
    const lines = clean(row.innerText, { max: 600, ages: true }).split('\n');
    const unread = lines.some((l) => UNREAD.test(l)) || [row, ...row.querySelectorAll('[aria-label]')].some((e) => UNREAD.test(e.getAttribute('aria-label') ?? ''));
    const [name, ...says] = lines.map((l) => l.replace(UNREAD, '').trim()).filter((l) => l && l !== '·');
    if (!name) continue;
    found.set(path, { name: name.slice(0, 150), unread: unread || thick(row, name), says: says.join(' · ').slice(0, 400) });
  }
}

const elementsOf = (chats) => chats.map(([path, c], i) => ({ ref: `e${i + 1}`, role: 'link', name: c.name, href: `https://www.facebook.com${path}` }));

/** The part of the page that moves when the person goes down the list. */
function listOf(a) {
  for (let el = a?.parentElement; el && el !== document.body; el = el.parentElement) if (el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  return null;
}

/** The last messages of the chat that is open, from the oldest to the newest. */
function conversation() {
  const main = document.querySelector('[role="main"]');
  const log = main && [...main.querySelectorAll('[role="log"], [role="grid"], [aria-label*="ensajes"], [aria-label*="essages"]')].filter(shown).sort((a, b) => b.innerText.length - a.innerText.length)[0];
  return clean((log ?? main)?.innerText ?? '', { max: Infinity, ages: true }).slice(-12_000);
}

/** `path` is what was asked for: Facebook may take the tab to the last chat, and that is not asking for it. */
globalThis.juanitaMessages = async (path, screens, seconds, blind) => {
  watch(blind === true);
  const until = now() + (seconds || 30) * 1000 * PATIENCE;
  const goes = () => now() < until && !globalThis.juanitaStopped && !stopped() && !covered();
  const asked = CHAT.test(path);
  // Whatever the tab is called, with a name in it or not, does not go to the record of what was done.
  const page = (over) => pageAt({ pathname: path, search: '' })({ title: 'Messenger', ...over });
  await settled(6000);

  if (asked) {
    while (conversation().length < 20 && !asksForPin() && goes()) await wait(400 * PATIENCE);
    if (stopped()) return page(stopped());
    if (covered()) return { covered: true };
    const text = conversation();
    if (asksForPin() && text.length < 20) return page({ barrier: 'login', detail: 'Messenger pide tu PIN para enseñar este chat.' });
    // The list is still next to it: the person may have named somebody else too.
    const found = new Map();
    rows(found);
    return page({ text: text.length < 20 ? 'Este chat no me enseña ningún mensaje.' : `Los últimos mensajes de este chat, del más antiguo al más nuevo:\n${text}`, elements: elementsOf([...found]) });
  }

  const found = new Map();
  rows(found);
  while (!found.size && !asksForPin() && goes()) {
    await wait(400 * PATIENCE);
    rows(found);
  }
  const list = listOf(links()[0]);
  for (let i = 0; list && i < screens && goes() && found.size < CHATS_MAX; i++) {
    const before = list.scrollTop;
    list.scrollBy({ top: list.clientHeight * 0.85 });
    await settled(2000);
    rows(found);
    if (list.scrollTop === before) break;
  }
  list?.scrollTo({ top: 0 });
  if (stopped()) return page(stopped());
  if (covered()) return { covered: true };
  const pin = asksForPin();
  if (!found.size) return page(pin ? { barrier: 'login', detail: 'Messenger pide tu PIN para enseñar tus chats.' } : { barrier: 'error', detail: 'no vi la lista de tus chats' });

  const chats = [...found];
  // Facebook may open the last chat by itself. The person has to know: whoever it is with may see it as read.
  const alone = CHAT.exec(location.pathname)?.[0];
  const notes = [
    alone && `Aviso: Facebook abrió sola la conversación con ${found.get(alone)?.name ?? 'la última persona'}, y puede salirle como vista.`,
    pin && 'Aviso: Messenger pide el PIN de la persona. Sin él, de los chats cifrados puede faltar el texto.',
  ];
  return page({
    text: [`Lista de chats, del más reciente al más antiguo (${chats.length}):`, ...notes, ...chats.map(([, c], i) => `[Chat ${i + 1}] ${c.name}${c.unread ? ' · SIN LEER' : ''} · ${c.says || '(sin texto)'}`)].filter(Boolean).join('\n').slice(0, 18_000),
    elements: elementsOf(chats),
  });
};
})();
