/**
 * Runs on Facebook, with the person's own session. It does nothing until they press a button in Juanita, or
 * until a mission that they ordered opens this page. Then it can read the text and the groups that are on
 * the screen, go down a few screens reading them, or write a text in the box that they opened. New posts are
 * in composer.js.
 *
 * It never reads passwords, cookies or private chats, and it does not comment, join or react.
 */
(() => {
// The extension can put it again in a page that was already open. If the one that is there works, it stays.
if (globalThis.juanitaFacebook?.alive()) return;
const POST_MAX = 3000;
const POSTS_MAX = 20;
const EDITABLE = '[contenteditable="true"], textarea';
/** Lines with nothing but names of buttons, how long ago it was, or loose letters. */
const NOISE = /^((me gusta|comentar|compartir|responder|enviar|seguir|unirte|unirse|visitar|ver grupo|ver más|see more|view group|like|comment|share|reply|send|follow|join|visit|·|\d+ ?(min|h|d|sem)|\S)(\s+|$))+$/iu;

const JOIN = /^(unirte( al grupo)?|unirme( al grupo)?|join( group)?|cancelar solicitud|cancel request)$/i;
const INSIDE = /^(visitar|ver grupo|visit|view group)$/i;
/** The tests make it shorter. */
const PATIENCE = 1;

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Facebook may draw emojis and line breaks its own way: only letters and numbers are compared. */
const same = (s) => s.replace(/[^\p{L}\p{N}]+/gu, '') || s.trim();
const onScreen = (el) => [...el.getClientRects()].some((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight);
/** Private chats, in their own page or in the small windows over any other. */
const isChat = (el) => location.pathname.startsWith('/messages') || /messenger|mensaje|message/i.test(labelOf(el));
const labelOf = (el) => el.getAttribute('aria-label') || el.getAttribute('aria-placeholder') || el.getAttribute('placeholder') || '';
const textOf = (el) => el.value ?? el.innerText;

let last = null;
document.addEventListener('focusin', (e) => (last = e.target.closest?.(EDITABLE) ?? last), true);

const openDialog = () => [...document.querySelectorAll('[role="dialog"]')].filter(onScreen).at(-1);

/** The box to write in: the one the person clicked, or the one of the window that is open. Never a guess. */
function findBox() {
  const dialog = openDialog();
  if (last?.isConnected && onScreen(last) && (!dialog || dialog.contains(last))) return last;
  const inside = dialog ? [...dialog.querySelectorAll(EDITABLE)].filter(onScreen) : [];
  return inside.length === 1 ? inside[0] : null;
}

/** Text as a person reads it, without the names of the buttons or the loose letters Facebook hides in it. */
const clean = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !NOISE.test(l))
    .join('\n')
    .slice(0, POST_MAX);

function readPosts(box) {
  if (location.pathname.startsWith('/messages')) return [];
  // A post opened in its own window covers the rest. The window for writing a new one does not count.
  const dialog = openDialog();
  const post = dialog?.querySelector('[role="article"]') ? dialog : null;
  // Private chats float outside of the main part.
  const root = post ?? document.querySelector('[role="main"]');
  if (!root) return [];
  const all = [...root.querySelectorAll('[role="feed"] > *, [aria-posinset], [role="article"]')];
  const outer = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
  const blocks = outer.length && !post ? outer : [root];
  const texts = blocks.filter((el) => onScreen(el) && !(box && el === box)).map((el) => clean(el.innerText));
  return [...new Set(texts)].filter((t) => t.length > 15).slice(0, POSTS_MAX);
}

function read() {
  const box = findBox();
  const usable = box && !isChat(box) ? box : null;
  const picked = document.getSelection();
  const selection = picked && !usable?.contains(picked.anchorNode) ? picked.toString().trim() : '';
  return {
    title: document.title.replace(/^\(\d+\+?\)\s*/, '').replace(/\s*\|\s*Facebook$/, ''),
    selection,
    posts: selection ? [] : readPosts(usable),
    box: usable ? { label: labelOf(usable), text: textOf(usable).trim() } : null,
  };
}

/** The groups that the person has in front: name, address and what Facebook says under them. */
function readGroups() {
  const root = openDialog() ?? document.querySelector('[role="main"]') ?? document.body;
  const found = new Map();
  for (const a of root.querySelectorAll('a[href*="/groups/"]')) {
    const id = /\/groups\/([\w.-]+)/.exec(a.getAttribute('href'))?.[1];
    if (!id || ['feed', 'discover', 'joins', 'create', 'search', 'notifications'].includes(id) || !onScreen(a)) continue;
    const name = clean(a.innerText).split('\n')[0] || a.getAttribute('aria-label') || '';
    const known = found.get(id);
    if (known && known.title.length >= name.length) continue;
    // The card is the biggest block around the link that speaks of this group and no other.
    let card = a;
    while (card.parentElement && card.parentElement !== root && [...card.parentElement.querySelectorAll('a[href*="/groups/"]')].every((o) => o.getAttribute('href').includes(`/groups/${id}`))) card = card.parentElement;
    const note = clean(card.innerText).split('\n').filter((l) => l !== name).join(' · ').slice(0, 200);
    const says = [...card.querySelectorAll('[role="button"], button, a')].map((b) => (b.getAttribute('aria-label') || b.innerText || '').trim());
    // Whether the person is in it, when the page says so.
    const member = says.some((s) => JOIN.test(s)) ? false : /^\/groups\/joins/.test(location.pathname) || says.some((s) => INSIDE.test(s)) ? true : null;
    found.set(id, { title: name.slice(0, 150), url: `https://www.facebook.com/groups/${id}`, note, member });
  }
  return [...found.values()].filter((g) => g.title).slice(0, 60);
}

/** Waits until the page stops changing, or a few seconds: Facebook never stops altogether. */
async function settled(max) {
  let last = Date.now();
  const start = last;
  const o = new MutationObserver(() => (last = Date.now()));
  o.observe(document, { childList: true, subtree: true });
  while (Date.now() - last < 500 * PATIENCE && Date.now() - start < max * PATIENCE) await wait(100);
  o.disconnect();
}

const LOOK_MS = 20_000;
const STOPS = { sign_in: 'login', check: 'captcha', limited: 'blocked' };
/**
 * For a mission: reads the page going down a few screens, as far as it is told, and says what there was. It
 * presses nothing. If Facebook asks to sign in, checks who is there or sets a limit, it stops and says so.
 */
async function look(screens) {
  const end = Date.now() + LOOK_MS * PATIENCE;
  const posts = new Map();
  const groups = new Map();
  const gather = () => {
    for (const t of readPosts(null)) {
      const key = same(t).slice(0, 160);
      if (!posts.has(key) || posts.get(key).length < t.length) posts.set(key, t.slice(0, 1200));
    }
    for (const g of readGroups()) if (!groups.has(g.url)) groups.set(g.url, g);
  };
  const { origin, pathname, search } = location;
  const page = (over) => ({ url: `https://www.facebook.com${pathname}${search}`, title: document.title.replace(/^\(\d+\+?\)\s*/, '').slice(0, 300), barrier: null, detail: null, text: '', elements: [], groups: [], ...over });
  const stopped = () => {
    const b = globalThis.juanitaFacebook.barrier?.();
    return b && page({ barrier: STOPS[b.code] ?? 'blocked', detail: b.message });
  };
  if (pathname.startsWith('/messages') || !origin) return page({ barrier: 'blocked', detail: 'Tus mensajes no los leo.' });

  // The page goes on drawing itself after it has "loaded".
  await settled(6000);
  gather();
  while (!posts.size && !groups.size && Date.now() < end && !stopped()) {
    await wait(400 * PATIENCE);
    gather();
  }
  for (let i = 0; i < screens && Date.now() < end && !stopped(); i++) {
    const before = [scrollY, document.documentElement.scrollHeight].join();
    scrollBy({ top: innerHeight * 0.85 });
    await settled(2500);
    gather();
    if ([scrollY, document.documentElement.scrollHeight].join() === before) break; // this is the end
  }
  const stop = stopped();
  if (stop) return stop;
  scrollTo({ top: 0 });
  const main = document.querySelector('[role="main"]');
  const name = globalThis.juanitaFacebook.groupId?.() && main?.querySelector('h1')?.innerText.trim();
  const found = [...groups.values()];
  const text = posts.size ? [...posts.values()].map((t, i) => `[Publicación ${i + 1}]\n${t}`).join('\n\n') : found.length ? found.map((g) => `${g.title}${g.note ? ` · ${g.note}` : ''}`).join('\n') : clean(main?.innerText ?? '');
  return page({
    text: `${name ? `Grupo: ${name}\n\n` : ''}${text}`.slice(0, 9000),
    elements: found.slice(0, 60).map((g, i) => ({ ref: `e${i + 1}`, role: 'link', name: g.title, href: g.url })),
    groups: found.slice(0, 200),
  });
}

/** Replaces what is in the box, in the way that Facebook's editor accepts: as if the person pasted it. */
async function write(text, box = findBox()) {
  if (!box) return { ok: false, reason: 'no_box' };
  const where = labelOf(box);
  box.focus({ preventScroll: true });
  if (box.tagName === 'TEXTAREA') {
    box.select();
    document.execCommand('insertText', false, text);
  } else {
    const selectAll = async () => {
      document.getSelection().selectAllChildren(box);
      await wait(60); // the editor learns about the selection a moment later
    };
    await selectAll();
    const data = new DataTransfer();
    data.setData('text/plain', text);
    const ignored = box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    await wait(150);
    if (ignored && same(textOf(box)) !== same(text)) {
      await selectAll();
      document.execCommand('insertText', false, text);
      await wait(150);
    }
  }
  return same(textOf(box)) === same(text) ? { ok: true, where } : { ok: false, reason: 'not_written' };
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'read') respond(read());
  if (msg?.type === 'groups') respond({ items: readGroups().map(({ title, url, note }) => ({ title, url, note })) });
  if (msg?.type === 'look') {
    look(Number(msg.screens) || 0).then((page) => respond({ page }), (err) => respond({ error: err.message }));
    return true; // the answer comes later
  }
  if (msg?.type === 'write') {
    write(String(msg.text)).then(respond);
    return true; // the answer comes later
  }
});

globalThis.juanitaFacebook = { alive: () => Boolean(chrome.runtime?.id), wait, same, onScreen, labelOf, textOf, clean, write };
})();
