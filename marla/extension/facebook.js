/**
 * Runs on Facebook, with the person's own session. It does nothing until they press a button in Juanita, or
 * until a mission that they ordered opens this page. Then it can read the text and the groups that are on
 * the screen, go down a few screens reading them (unfolding the text and the comments that are folded), or
 * write a text in the box that they opened. New posts are in composer.js.
 *
 * It never reads passwords, cookies or private chats, and it does not comment, join or react. The chats have a file
 * of their own, messages.js, which is not here unless the person allowed it.
 */
(() => {
// The extension can put it again in a page that was already open. If the one that is there works, it stays.
if (globalThis.juanitaFacebook?.alive()) return;
const POST_MAX = 3000;
const POSTS_MAX = 20;
const EDITABLE = '[contenteditable="true"], textarea';
/** Without the sign that Juanita puts in the tab where she works, nor the number of notifications. */
const titleOf = () => document.title.replace(/^Juanita: .*? — /, '').replace(/^\(\d+\+?\)\s*/, '');
/** Lines with nothing but names of buttons, how long ago it was, or loose letters. */
const NOISE = /^((me gusta|comentar|compartir|responder|enviar|seguir|unirte|unirse|visitar|ver grupo|ver más|see more|view group|like|comment|share|reply|send|follow|join|visit|·|\d+ ?(min|h|d|sem)|\S)(\s+|$))+$/iu;

const JOIN = /^(unirte( al grupo)?|unirme( al grupo)?|join( group)?|cancelar solicitud|cancel request)$/i;
const INSIDE = /^(visitar|ver grupo|visit|view group)$/i;
/** The tests make it shorter. */
const PATIENCE = 1;

/** Facebook draws nothing new in a page that nobody can see, so that time does not count: it stops there and goes on
 * when it is seen again. Only for a while in each page, and not at all if it is known that it will not be (`blind`). */
const AWAY_MS = 20_000;
let away = 0;
let blind = false;
const now = () => Date.now() - away;
const covered = () => !blind && away >= AWAY_MS * PATIENCE;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function wait(ms) {
  await pause(ms);
  const from = Date.now();
  while (!blind && document.visibilityState !== 'visible' && away + Date.now() - from < AWAY_MS * PATIENCE && !globalThis.juanitaStopped) await pause(300 * PATIENCE);
  away += Date.now() - from;
}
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

/** Text as a person reads it, without the names of the buttons or the loose letters Facebook hides in it. With
 * `ages`, how long ago each comment was written stays: it is what tells the new ones. */
function clean(text, { max = POST_MAX, ages = false } = {}) {
  const line = (l) => {
    if (!NOISE.test(l)) return l;
    const ago = ages && /\d+ ?(min|h|d|sem)\b/.exec(l);
    return ago ? `hace ${ago[0]}` : '';
  };
  return text.split('\n').map((l) => line(l.trim())).filter(Boolean).join('\n').slice(0, max);
}

/** The posts that are on the screen, each one with all that is inside of it. */
function blocks(box) {
  if (location.pathname.startsWith('/messages')) return [];
  // A post opened in its own window covers the rest. The window for writing a new one does not count.
  const dialog = openDialog();
  const post = dialog?.querySelector('[role="article"]') ? dialog : null;
  // Private chats float outside of the main part.
  const root = post ?? document.querySelector('[role="main"]');
  if (!root) return [];
  const all = [...root.querySelectorAll('[role="feed"] > *, [aria-posinset], [role="article"]')];
  const outer = all.filter((el) => !all.some((other) => other !== el && other.contains(el)));
  return (outer.length && !post ? outer : [root]).filter((el) => onScreen(el) && !(box && el === box));
}
function readPosts(box) {
  const texts = blocks(box).map((el) => clean(el.innerText));
  return [...new Set(texts)].filter((t) => t.length > 15).slice(0, POSTS_MAX);
}

/** Where a post, a comment or a notification takes: its address without what Facebook adds to follow people. */
const POST = /\/(posts|permalink)\/|\/permalink\.php|[?&](story_fbid|multi_permalinks|comment_id)=/;
const KEEP = ['story_fbid', 'id', 'multi_permalinks', 'comment_id', 'reply_comment_id'];
function addressOf(a) {
  const href = a.getAttribute('href');
  if (!POST.test(href)) return null;
  const u = new URL(href, location.href);
  if (u.origin !== location.origin && !/(^|\.)facebook\.com$/.test(u.hostname)) return null;
  const kept = new URLSearchParams([...u.searchParams].filter(([k]) => KEEP.includes(k))).toString();
  return `https://www.facebook.com${u.pathname}${kept && `?${kept}`}`;
}
const linksIn = (el) => [...el.querySelectorAll('a[href]')].flatMap((a) => (onScreen(a) && addressOf(a) ? [{ a, url: addressOf(a) }] : []));

function read() {
  const box = findBox();
  const usable = box && !isChat(box) ? box : null;
  const picked = document.getSelection();
  const selection = picked && !usable?.contains(picked.anchorNode) ? picked.toString().trim() : '';
  return {
    title: titleOf().replace(/\s*\|\s*Facebook$/, ''),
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
  let last = now();
  const start = last;
  const o = new MutationObserver(() => (last = now()));
  o.observe(document, { childList: true, subtree: true });
  while (now() - last < 500 * PATIENCE && now() - start < max * PATIENCE) await wait(100);
  o.disconnect();
}

/** What unfolds text that is already part of the page: the rest of a long post, and the comments that are folded. */
const REST = /^(ver más|see more)$/i;
const FOLDED = /^(ver|mostrar|view|see|show) (?=.*(comentario|respuesta|comment|repl))(más|otr[oa]s|l[oa]s|tod[oa]s|una?|all|more|previous|\d+|comentarios|respuestas|comments|replies|respuesta|reply|1)\b.{0,60}$/i;
const ANSWERED = /^.{1,80} (respondió|replied)\s*·?\s*\d+ (respuestas?|repl(y|ies))$/i;
const SOME = /^(más relevantes|most relevant)$/i;
const ALL = /^(todos los comentarios|all comments)/i;
const buttonsIn = (el) => [...el.querySelectorAll('[role="button"], button')].filter((b) => !b.closest('a[href]') && !b.closest('[aria-haspopup="dialog"]') && b.getClientRects().length);
const wordsOn = (b) => (b.innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();

/** A comment: Facebook says in its label whose it is and how long ago. */
const COMMENT = '[role="article"][aria-label]';
const isComment = (el) => /^(comentario|respuesta|comment|reply)\b/i.test(el.getAttribute('aria-label'));
const COUNT = /(?:^|\s)(\d+(?:[.,]\d+)?)\s?(mil|k)?\s(?:comentarios?|comments?)\b/i;

/** A post as text: what it says first, and then each comment in one line, with who wrote it and when. */
function postOf(el, max) {
  const inner = [...el.querySelectorAll(COMMENT)].filter((c) => isComment(c) && c.getClientRects().length);
  /** The text of a part, without the comments that are inside of it. */
  const own = (part) => inner.filter((c) => c !== part && part.contains(c) && !inner.some((o) => o !== c && o !== part && part.contains(o) && o.contains(c))).reduce((t, c) => t.replace(c.innerText, ''), part.innerText);
  const comments = inner.map((c) => {
    const label = c.getAttribute('aria-label').replace(/\s+/g, ' ').trim().slice(0, 160);
    const [first, ...rest] = clean(own(c), { max: 1500 }).split('\n');
    return `↳ ${label}: ${(first && label.includes(first) ? rest : [first, ...rest]).join(' / ') || '(sin texto)'}`;
  });
  const count = COUNT.exec(el.innerText.replace(/\s+/g, ' '));
  const counted = count ? Math.round(Number(count[1].replace(',', '.')) * (count[2] ? 1000 : 1)) : null;
  return {
    text: [clean(own(el), { max: max / 2, ages: true }), ...new Set(comments)].filter(Boolean).join('\n').slice(0, max),
    comments: counted === null && !comments.length ? null : Math.max(counted ?? 0, comments.length),
  };
}

const LOOK_MS = 30_000;
const STOPS = { sign_in: 'login', check: 'captcha', limited: 'blocked' };
/** What Juanita is told about a page. */
const pageAt = ({ pathname, search }) => (over) => ({ url: `https://www.facebook.com${pathname}${search}`, title: titleOf().slice(0, 300), barrier: null, detail: null, text: '', elements: [], groups: [], ...over });
/** Whether Facebook asks to sign in, checks who is there or sets a limit. */
const stopped = () => {
  const b = globalThis.juanitaFacebook.barrier?.();
  return b && { barrier: STOPS[b.code] ?? 'blocked', detail: b.message };
};
/**
 * For a mission: reads the page going down a few screens, as far as it is told, and says what there was. The only
 * things that it presses are the ones that unfold text: «Ver más», and in a post opened alone its comments and
 * answers. If Facebook asks to sign in, checks who is there or sets a limit, it stops and says so. If its window is
 * covered while it is at it, and nobody uncovers it, what it read is not all: it says that instead.
 */
async function look(screens, seconds) {
  const time = now() + (seconds ? seconds * 1000 : LOOK_MS) * PATIENCE;
  /** It goes on until the time is up, or until the person presses «Parar» in the sign. */
  const goes = () => now() < time && !globalThis.juanitaStopped && !stopped() && !covered();
  const posts = new Map();
  const groups = new Map();
  /** The list of notifications is read whole, and a post opened alone, with all its comments. */
  const notices = location.pathname.startsWith('/notifications');
  const all = (max) => clean(document.querySelector('[role="main"]')?.innerText ?? '', { max, ages: true });
  const alone = !notices && POST.test(location.pathname + location.search);
  const rows = new Map();
  const gather = () => {
    if (notices) {
      for (const { a, url } of linksIn(document.querySelector('[role="main"]') ?? document.body)) {
        const t = clean(a.innerText, { max: 150, ages: true }).replace(/\n/g, ' · ');
        if (t.length > 15 && (rows.get(url) ?? '').length < t.length) rows.set(url, t);
      }
      return;
    }
    for (const el of alone ? whole() : blocks(null)) {
      const { text: t, comments } = postOf(el, alone ? 12_000 : 1600);
      const key = alone ? 'alone' : (linksIn(el)[0]?.url.split('?comment_id')[0] ?? same(t).slice(0, 160));
      if (t.length <= 15 || (posts.size >= 60 && !posts.has(key))) continue;
      const known = posts.get(key);
      if (!known || known.text.length < t.length) posts.set(key, { text: t, comments: comments ?? known?.comments ?? null, url: linksIn(el)[0]?.url ?? known?.url });
    }
    for (const g of readGroups()) if (!groups.has(g.url)) groups.set(g.url, g);
  };
  /** A post in its own page is one thing, with everything that is in it. */
  const whole = () => {
    const dialog = openDialog();
    const root = dialog?.querySelector('[role="article"]') ? dialog : document.querySelector('[role="main"]');
    return root ? [root] : [];
  };
  const { origin, pathname } = location;
  const page = pageAt(location);
  if (pathname.startsWith('/messages') || !origin) return page({ barrier: 'blocked', detail: 'Tus mensajes no los leo.' });

  const pressed = new WeakSet();
  let left = alone ? 40 : 60;
  /** Unfolds what is on the screen. Each button once, and none that takes to another page. */
  const unfold = async () => {
    let some = false;
    for (const el of notices ? [] : alone ? whole() : blocks(null)) {
      for (const b of buttonsIn(el)) {
        const says = wordsOn(b);
        if (pressed.has(b) || !(REST.test(says) || (alone && (FOLDED.test(says) || ANSWERED.test(says))))) continue;
        if (left-- <= 0 || !goes() || location.pathname !== pathname) return some;
        pressed.add(b);
        b.click();
        some = true;
        await wait(120 * PATIENCE);
      }
    }
    return some;
  };
  /** Facebook hides comments that it takes for less relevant. The person wants all of them. */
  const showAll = async () => {
    const menu = alone && whole().flatMap(buttonsIn).find((b) => SOME.test(wordsOn(b)));
    if (!menu) return;
    menu.click();
    let option;
    for (let i = 0; i < 15 && !option; i++) {
      await wait(200 * PATIENCE);
      option = [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].find((o) => ALL.test(wordsOn(o)));
    }
    if (option) option.click();
    else menu.click(); // it is closed again
    await settled(2500);
  };

  // The page goes on drawing itself after it has "loaded".
  await settled(6000);
  gather();
  const something = () => posts.size || groups.size || (notices && all(100).length > 40);
  while (!something() && goes()) {
    await wait(400 * PATIENCE);
    gather();
  }
  if (goes()) {
    await showAll();
    posts.clear(); // they are read again below, unfolded
  }
  for (let i = 0; i <= screens && goes(); i++) {
    // Unfolding shows more to unfold: a few rounds in each screen.
    for (let n = 0; n < (alone ? 4 : 1) && (await unfold()); n++) await settled(1500);
    gather();
    if (i === screens) break;
    const before = [scrollY, document.documentElement.scrollHeight].join();
    scrollBy({ top: innerHeight * 0.85 });
    await settled(2500);
    if ([scrollY, document.documentElement.scrollHeight].join() !== before) continue;
    // This may be the end, or Facebook may still be bringing more.
    await wait(1200 * PATIENCE);
    if (document.documentElement.scrollHeight <= Number(before.split(',')[1])) break;
  }
  gather(); // the time may have come right after going down
  const stop = stopped();
  if (stop) return page(stop);
  if (covered()) return { covered: true };
  scrollTo({ top: 0 });
  const main = document.querySelector('[role="main"]');
  const name = globalThis.juanitaFacebook.groupId?.() && main?.querySelector('h1')?.innerText.trim();
  const found = [...groups.values()];
  const read = [...posts.values()];
  const links = [
    ...[...rows].map(([href, name]) => ({ name, href })),
    ...found.slice(0, 60).map((g) => ({ name: g.title, href: g.url })),
    ...read.flatMap(({ text: t, url }, i) => (url ? [{ name: `Publicación ${i + 1}: ${t.replace(/\s+/g, ' ').slice(0, 60)}`, href: url }] : [])),
  ];
  const text = read.length ? read.map((x, i) => `[Publicación ${i + 1}]\n${x.text}`).join('\n\n') : found.length ? found.map((g) => `${g.title}${g.note ? ` · ${g.note}` : ''}`).join('\n') : all(8000);
  return page({
    text: `${name ? `Grupo: ${name}\n\n` : ''}${text}`.slice(0, 18_000),
    elements: links.slice(0, 150).map((l, i) => ({ ref: `e${i + 1}`, role: 'link', ...l })),
    groups: found.slice(0, 500),
    posts: read.flatMap(({ url, comments }) => (url ? [{ url, comments }] : [])).slice(0, 80),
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
    [away, blind] = [0, msg.blind === true];
    look(Number(msg.screens) || 0, Number(msg.seconds) || 0).then((r) => respond(r.covered ? r : { page: r }), (err) => respond({ error: err.message }));
    return true; // the answer comes later
  }
  if (msg?.type === 'write') {
    write(String(msg.text)).then(respond);
    return true; // the answer comes later
  }
});

globalThis.juanitaFacebook = { alive: () => Boolean(chrome.runtime?.id), titleOf, wait, now, covered, watch: (not) => ([away, blind] = [0, not]), same, onScreen, labelOf, textOf, clean, write, pageAt, settled, stopped };
})();
