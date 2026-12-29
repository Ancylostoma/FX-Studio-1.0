/**
 * Works in the person's WhatsApp Web: reads the list of chats, opens the one that they named, writes one message, posts
 * one status and puts one chat in order. The worker puts it in the page only for an order of theirs, with the permission that they
 * give for this and for nothing else.
 *
 * WhatsApp has no names for its parts that last, so it goes by what a person would go by: the list, the title of the
 * chat, the box, the button. If something is not where it should be it stops and says what is missing. It never
 * writes in a chat whose title is not the one that was asked for, and it never presses «Enviar» twice.
 *
 * It does not read keys nor what WhatsApp keeps in the browser, and it does not call, delete, block or leave groups.
 * Who sees the statuses is what the person chose: it does not touch that.
 */
globalThis.juanitaWhatsapp = (() => {
/** The tests make it shorter. */
const PATIENCE = 1;
const CHATS_MAX = 60;
const MESSAGES_MAX = 80;

/** WhatsApp does not draw everything while nobody can see it. That time does not count, up to a limit; then it goes on
 * with what there is, and what it is not sure of it does not do. */
const AWAY_MS = 20_000;
let away = 0;
const now = () => Date.now() - away;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms * PATIENCE));
async function wait(ms) {
  await pause(ms);
  const from = Date.now();
  while (document.visibilityState !== 'visible' && away + Date.now() - from < AWAY_MS * PATIENCE && !globalThis.juanitaStopped) await pause(300);
  away += Date.now() - from;
}
async function until(what, ms) {
  const end = now() + ms * PATIENCE;
  for (;;) {
    const r = what();
    if (r || now() > end || globalThis.juanitaStopped) return r;
    await wait(150);
  }
}
const shown = (el) => el.getClientRects().length > 0;
const all = (selector, root = document) => [...(root?.querySelectorAll(selector) ?? [])].filter(shown);
const labelOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim();

/** WhatsApp draws emojis as pictures: their name is part of the text. */
const words = (el) => [...el.childNodes].map((n) => (n.nodeType === 3 ? n.data : n.nodeName === 'IMG' ? n.alt : n.nodeName === 'BR' ? '\n' : n.nodeType === 1 ? words(n) : '')).join('');
/** What is read in it, line by line, as it is seen. */
function linesOf(el) {
  const out = [''];
  const walk = (n) => {
    if (n.nodeType === 3) out[out.length - 1] += n.data;
    else if (n.nodeName === 'IMG') out[out.length - 1] += n.alt;
    else if (n.nodeName === 'BR') out.push('');
    else if (n.nodeType === 1 && getComputedStyle(n).display !== 'none') {
      const apart = !getComputedStyle(n).display.startsWith('inline');
      if (apart) out.push('');
      n.childNodes.forEach(walk);
      if (apart) out.push('');
    }
  };
  walk(el);
  return out.map(norm).filter(Boolean);
}
const norm = (s) => s.normalize('NFC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufe0f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
/** The same text, whatever is done with the spaces and the lines. */
const squash = (s) => norm(s).replace(/ /g, '');
const loose = (s) => squash(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const no = (detail, problem = 'error') => ({ ok: false, problem, detail });
const page = (over) => ({ url: 'https://web.whatsapp.com/', title: 'WhatsApp', text: '', elements: [], ...over });

/** As the mouse would do it: WhatsApp listens to the button going down. */
function press(el) {
  const r = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, at));
}
const buttons = (root) => all('button, [role="button"], [role="menuitem"], [role="tab"], li', root);
const called = (how, root) => buttons(root).find((b) => how.test(labelOf(b)) || how.test(norm(words(b))));

/* ------------------------------ What is in the page ------------------------------ */

const pane = () => all('#pane-side')[0];
const main = () => all('#main')[0];
const dialog = () => all('[role="dialog"], [data-animate-modal-popup="true"]').at(-1);
const LIMITED = /(cuenta|n[uú]mero|account|number)\b.{0,80}(restringid|restricted|bloquead|banned|suspend|no (tiene|tienen) permiso|not allowed)|no puedes (iniciar|enviar).{0,40}(por ahora|en este momento|temporal)/is;
const LOGIN = /dispositivos vinculados|linked devices|vincular con (el |tu )?n[uú]mero|log in with (your )?phone|escanea|scan (the|to)|c[oó]digo qr|qr code/i;

const limited = (says) => (LIMITED.test(says) ? { ok: false, page: page({ barrier: 'blocked', detail: `WhatsApp ha puesto un límite a tu cuenta: «${says.slice(0, 200)}»` }) } : null);
/** What only the person can solve. */
function wall() {
  const says = norm(dialog()?.innerText ?? (pane() ? '' : document.body.innerText));
  if (limited(says)) return limited(says);
  if (!pane() && !main() && (all('canvas').length || LOGIN.test(says))) return { ok: false, page: page({ barrier: 'login', detail: 'WhatsApp Web no está vinculado con tu teléfono.' }) };
  return null;
}

/** Waits until the chats are there. With WhatsApp open in another window, it says to use it here. */
async function ready() {
  let here = false;
  const r = await until(() => {
    if (wall()) return wall();
    const use = !here && called(/^(usar aqu[ií]|use here)$/i, dialog());
    if (use) press(use), (here = true);
    if (!pane()) {
      // The person left it in its settings, or in the statuses.
      const chats = called(/^chats\b/i);
      if (chats && chats.getAttribute('aria-pressed') !== 'true') press(chats);
      return null;
    }
    return rowsNow().length ? { ok: true } : null;
  }, 45_000);
  return r || (pane() ? { ok: true } : no(globalThis.juanitaStopped ? 'Lo paraste.' : 'WhatsApp Web no terminó de cargar. Ábrelo tú y mira que tenga conexión.'));
}

/* ------------------------------ The list ------------------------------ */

const UNREAD = /no le[ií]d|sin leer|unread/i;
const SECTION = /^(mensajes|messages)$/i;

/** The rows that are drawn now, from top to bottom: WhatsApp keeps them in another order inside. */
function rowsNow() {
  const found = all('[role="row"], [role="listitem"], [data-testid="cell-frame-container"]', pane());
  const rows = found.filter((r) => !found.some((o) => o !== r && o.contains(r))).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
  let section = '';
  return rows.flatMap((el) => {
    const title = el.querySelector('span[title]');
    if (!title) {
      section = norm(words(el));
      return [];
    }
    const name = norm(title.getAttribute('title')).slice(0, 150);
    if (!name) return [];
    const unread = [...el.querySelectorAll('[aria-label]')].some((e) => UNREAD.test(labelOf(e)));
    const says = linesOf(el).filter((l, i) => !(i < 2 && l === name) && !(unread && (/^\d+$/.test(l) || UNREAD.test(l))));
    return [{ el, name, unread, message: SECTION.test(section), says: says.join(' · ').slice(0, 400) }];
  });
}
const plain = ({ name, unread, says, message }) => ({ name, unread, says, message });

/** Two rows with the same name at once are two people. The same row in two looks is only one. */
function keep(found, rows) {
  for (const r of rows) {
    const times = rows.filter((o) => o.name === r.name && o.message === r.message).indexOf(r);
    const key = `${r.name}\n${r.message ? r.says : times}`;
    if (!found.has(key) && found.size < CHATS_MAX) found.set(key, plain(r));
  }
}

/** Goes down the list until `found` says that it is enough. */
async function goDown(screens, look) {
  const box = pane();
  box.scrollTo({ top: 0 });
  await wait(250);
  for (let i = 0; ; i++) {
    if (look() || i >= screens || globalThis.juanitaStopped) return;
    const before = box.scrollTop;
    box.scrollBy({ top: box.clientHeight * 0.8 });
    await wait(350);
    if (box.scrollTop === before) return;
  }
}

async function list(screens = 10) {
  if (!(await clearSearch())) return no(FILTERED);
  // With only the groups, or only the unread ones, in sight, others would be missing.
  const every = called(/^(todos|all)$/i, document.querySelector('#side') ?? undefined);
  if (every?.getAttribute('aria-selected') === 'false') press(every), await wait(500);
  const found = new Map();
  await goDown(screens, () => (keep(found, rowsNow()), found.size >= CHATS_MAX));
  pane().scrollTo({ top: 0 });
  return { ok: true, chats: [...found.values()] };
}

/* ------------------------------ Its search ------------------------------ */

const searchBox = () => all('#side input[type="text"], #side [contenteditable="true"], input[data-tab="3"], [contenteditable="true"][data-tab="3"]').find((b) => !main()?.contains(b));
const inside = (box) => box.value ?? words(box);

/** With words in the search, the list has titles between its rows. The box may look empty and the list go on like that. */
const searching = () => all('[role="row"], [role="listitem"]', pane()).some((r) => !r.querySelector('span[title]') && /^(chats|contactos|contacts|grupos|groups|mensajes|messages|no se encontr|no .* found)/i.test(norm(words(r))));
/** Whether the whole list is there again. Otherwise what is in sight would be taken for everything. */
async function clearSearch() {
  const box = searchBox();
  const clean = () => !norm(inside(box)) && !searching();
  if (!box || clean()) return true;
  const away = called(/^(cancelar (la )?b[uú]squeda|borrar (la )?b[uú]squeda|cancel search|clear search)$/i, document.querySelector('#side') ?? undefined);
  for (const how of [away && (() => press(away)), () => put(box, ''), () => (box.focus(), escape(box))]) {
    await how?.();
    if (await until(clean, 1500)) return true;
  }
  return false;
}
const escape = (el) => el?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
const FILTERED = 'No pude vaciar el buscador de WhatsApp, y así solo veo una parte de tus chats. Vacíalo tú y me lo pides otra vez.';

/** What WhatsApp finds: chats, contacts and messages that have those words. Null when there is no search. */
async function search(what) {
  const box = searchBox();
  if (!box) return null;
  const look = () => rowsNow().map((r) => `${r.name}|${r.says}`).join('\n');
  const before = look();
  await put(box, what);
  await until(() => look() !== before, 2500);
  // It fills in little by little: the chats first, and the messages after.
  for (let last = null, i = 0; i < 8 && last !== look(); i++) {
    last = look();
    await wait(500);
  }
  return rowsNow();
}
async function find(what) {
  const found = new Map();
  if (!(await search(what))) return no('No encuentro el buscador de WhatsApp.');
  await goDown(2, () => void keep(found, rowsNow()));
  await clearSearch();
  return { ok: true, chats: [...found.values()] };
}

/* ------------------------------ A chat ------------------------------ */

/** The title of the chat that is open. The first text of its head: the names of a group's people come after. */
function titleNow() {
  const head = main()?.querySelector('header');
  const at = head && [...head.querySelectorAll('[data-testid="conversation-info-header-chat-title"], span[dir="auto"], span[title]')].find((e) => shown(e) && norm(words(e)));
  return at ? norm(at.getAttribute('title') || words(at)) : '';
}
/** Whether that is the chat. Without its emojis only if there is no other that could be taken for it. */
const isIt = (title, name) => norm(title) === norm(name) || (loose(title) !== '' && loose(title) === loose(name) && new Set(rowsNow().map((r) => r.name).filter((n) => loose(n) === loose(name))).size <= 1);

/** `careful`: something is going to be written there, so there cannot be two that are called like that. */
async function open(name, careful) {
  const mine = () => rowsNow().filter((r) => !r.message && r.name === norm(name));
  const twins = () => no(`Tienes más de un chat que se llama «${name}». Dime su número, con el código del país.`);
  if (!careful && isIt(titleNow(), name)) return { ok: true };
  if (searchBox()) {
    await search(name);
    if (mine().length > 1 && careful) return (await clearSearch(), twins());
  }
  if (!mine().length) {
    await clearSearch();
    await goDown(12, () => mine().length > 0);
  }
  const [row, other] = mine();
  if (!row) return no(`No encuentro el chat «${name}» en tu WhatsApp.`);
  if (other && careful) return twins();
  if (globalThis.juanitaStopped) return no('Lo paraste.', 'refused');
  press(row.el.querySelector('span[title]'));
  const there = await until(() => isIt(titleNow(), name) || wall(), 15_000);
  await clearSearch();
  if (there === true) return { ok: true };
  return there || no(`WhatsApp no abrió el chat «${name}».`);
}

/** After going to the address of a number. The page is new, so the chat that opens is the one that was asked for. */
async function openedByNumber(phone) {
  const r = await until(() => {
    const says = norm(dialog()?.innerText ?? '');
    if (/no es v[aá]lido|invalid|no est[aá] en whatsapp|isn.t on whatsapp/i.test(says)) return no(`El número +${phone} no tiene WhatsApp, o no es válido.`);
    return titleNow() ? { ok: true, title: titleNow() } : wall();
  }, 30_000);
  return r || no(`WhatsApp no abrió el chat de +${phone}.`);
}

const rowsOf = () => {
  const found = all('[role="row"], [data-id]', main());
  return found.filter((r) => !found.some((o) => o !== r && o.contains(r)) && !r.closest('header, footer'));
};
/** The ticks are only in what the person sent. */
const isMine = (row) => row.matches('[data-id^="true_"]') || Boolean(row.querySelector('.message-out, [data-id^="true_"], [data-icon="tail-out"], [data-icon^="msg-"]'));
const KINDS = [['(audio)', '[data-icon^="audio"], [data-icon^="ptt"], audio'], ['(vídeo)', '[data-icon^="video"], [data-icon^="media-play"], video'], ['(documento)', '[data-icon*="document"]'], ['(foto)', 'img[src^="blob:"], img[src^="data:image/jpeg"]']];

function messageIn(row, name) {
  const at = [...row.querySelectorAll('[data-pre-plain-text]')].at(-1);
  const [, when = '', who = ''] = /^\[(.*?)\]\s*(.*?):\s*$/.exec(norm(at?.getAttribute('data-pre-plain-text') ?? '')) ?? [];
  const texts = [...(at ?? row).querySelectorAll('.selectable-text, [data-testid="selectable-text"]')];
  const says = texts.filter((t) => !texts.some((o) => o !== t && o.contains(t)) && !t.closest('[aria-label*="citad"], [aria-label*="uoted"]')).map((t) => words(t).trim()).filter(Boolean).join('\n');
  const kind = KINDS.filter(([, how]) => row.querySelector(how)).map(([k]) => k)[0] ?? '';
  const text = [kind, says || (kind ? '' : norm(at?.innerText ?? ''))].filter(Boolean).join(' ');
  // Dates, notices of a group and the like go as they are, without anybody's name.
  if (!text) return linesOf(row).join(' · ').slice(0, 200);
  const hour = when || [...row.innerText.matchAll(/\b\d{1,2}:\d{2}( ?[ap]\.? ?m\.?)?/gi)].at(-1)?.[0] || '';
  return `${hour ? `[${hour}] ` : ''}${isMine(row) ? 'Tú' : who || name}: ${text}`;
}

/** The last messages of the chat that is open, from the oldest to the newest. */
async function read() {
  const name = titleNow();
  await until(() => rowsOf().length, 6000);
  await wait(500);
  const scroller = [...(main()?.querySelectorAll('div') ?? [])].find((d) => d.scrollHeight > d.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(d).overflowY) && d.contains(rowsOf()[0]));
  for (let i = 0; scroller && i < 4 && rowsOf().length < MESSAGES_MAX && !globalThis.juanitaStopped; i++) {
    const before = rowsOf().length;
    scroller.scrollTo({ top: 0 });
    await until(() => rowsOf().length > before, 1500);
    if (rowsOf().length <= before) break;
  }
  // Long messages come folded.
  for (const more of buttons(main()).filter((b) => /^(leer m[aá]s|read more)/i.test(norm(words(b)))).slice(0, 20)) press(more);
  await wait(200);
  const text = rowsOf().slice(-MESSAGES_MAX).map((r) => messageIn(r, name)).filter(Boolean).join('\n').slice(-14_000);
  scroller?.scrollTo({ top: scroller.scrollHeight });
  return { ok: true, page: page({ text: text || 'Este chat no tiene mensajes.' }) };
}

/* ------------------------------ Writing ------------------------------ */

function selectAll(box) {
  box.focus();
  if (box.select) return box.select();
  const range = document.createRange();
  range.selectNodeContents(box);
  const now = getSelection();
  now.removeAllRanges();
  now.addRange(range);
}
function paste(box, data) {
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}

/** Leaves the box with that text and no other. */
async function put(box, text) {
  selectAll(box);
  if (box.value !== undefined) {
    Object.getOwnPropertyDescriptor((box instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement).prototype, 'value').set.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (!text) {
    // First as the keyboard would tell it, so that the box does it itself. Behind its back it could keep the text.
    if (box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }))) document.execCommand('delete');
    return void (await until(() => !squash(inside(box)), 1000));
  }
  await wait(100);
  const data = new DataTransfer();
  data.setData('text/plain', text);
  paste(box, data);
  if (await until(() => squash(inside(box)), 1000)) return void (await wait(150));
  for (const [i, line] of text.split('\n').entries()) {
    if (i) document.execCommand('insertLineBreak');
    if (line) document.execCommand('insertText', false, line);
  }
  await wait(200);
}

const boxOf = (chat) => all('footer [contenteditable="true"]', chat)[0] ?? all('[contenteditable="true"][role="textbox"]', chat)[0];
const SEND = '[data-icon="send"], [data-icon*="send-filled"], [data-icon*="ic-send"], [data-testid="send"], [data-testid="compose-btn-send"], [aria-label="Enviar"], [aria-label="Send"]';
/** With photos there is a window over the chat, with its own box and its own button. */
const sendIn = (photos) => {
  const found = all(SEND).filter((b) => Boolean(b.closest('footer')) !== photos && !b.closest('#side'));
  return found[0]?.closest('button, [role="button"]') ?? found[0];
};
const captionBox = (chatBox) => all('[contenteditable="true"]').find((b) => b !== chatBox && !b.closest('#side') && !b.closest('footer'));

const filesOf = (photos) => {
  const data = new DataTransfer();
  for (const p of photos) data.items.add(new File([Uint8Array.from(atob(p.data), (c) => c.charCodeAt(0))], p.name, { type: p.mime }));
  return data;
};

/** Leaves the message ready to go out. Nothing is sent here. */
async function write({ name, text, photos = [] }) {
  if (name !== undefined && !isIt(titleNow(), name)) return no(`El chat abierto no es «${name}».`, 'changed');
  const box = await until(() => boxOf(main()), 4000);
  if (!box) return no(`WhatsApp no deja escribir en este chat. ${norm(main()?.querySelector('footer')?.innerText ?? '').slice(0, 150)}`.trim());
  const draft = squash(inside(box));
  if (draft && draft !== squash(text)) return no('En ese chat hay un texto tuyo a medio escribir. No lo toqué: mándalo o bórralo, y me lo pides otra vez.');
  let at = box;
  if (photos.length) {
    if (draft) await put(box, '');
    box.focus();
    paste(box, filesOf(photos));
    if (!(await until(() => sendIn(true), 5000))) {
      const input = [...document.querySelectorAll('input[type="file"]')].find((i) => /image/.test(i.accept));
      if (input) {
        input.files = filesOf(photos).files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (!input || !(await until(() => sendIn(true), 5000))) return no('WhatsApp no aceptó las fotos.');
    }
    if (!text) return { ok: true };
    at = await until(() => captionBox(box), 3000);
    if (!at) return (discard(), no('No encontré dónde poner el texto de las fotos.'));
  }
  if (squash(inside(at)) !== squash(text)) await put(at, text);
  if (squash(inside(at)) !== squash(text)) {
    if (photos.length) discard();
    else await put(at, '');
    return no('El texto no quedó bien escrito en el cuadro, así que no lo mandé.');
  }
  return (await until(() => sendIn(photos.length > 0), 3000)) ? { ok: true } : no('No encuentro el botón «Enviar» de WhatsApp.');
}
const discard = () => {
  const out = called(/^(cerrar|close|descartar|discard)$/i, document.querySelector('#app') ?? undefined);
  if (out && !out.closest('#side')) press(out);
};

/** Presses «Enviar», once, and looks for the message in the chat. */
async function send({ name, text, photos = 0 }) {
  if (globalThis.juanitaStopped) return no('Lo paraste.', 'refused');
  if (name !== undefined && !photos && !isIt(titleNow(), name)) return no(`El chat abierto ya no es «${name}».`, 'changed');
  const button = sendIn(photos > 0);
  if (!button) return no('No encuentro el botón «Enviar» de WhatsApp.');
  const mine = () => rowsOf().filter((r) => isMine(r) && (!text || squash(words(r)).includes(squash(text))));
  const before = mine().length;
  press(button);

  const waits = (row) => Boolean(row.querySelector('[data-icon="msg-time"], [aria-label*="endiente"], [aria-label*="ending"]'));
  const out = await until(() => {
    const now = mine();
    return now.length > before && !waits(now.at(-1)) && !broke(now.at(-1)) ? 'sent' : wall() || (now.length > before && broke(now.at(-1)) ? 'broke' : null);
  }, photos ? 60_000 : 20_000);
  if (out === 'sent') return { ok: true, value: 'sent' };
  if (out === 'broke') return no('WhatsApp dice que no pudo enviarlo. Está en el chat con un aviso rojo.');
  if (mine().length > before) return { ok: true, value: 'pending' };
  if (out) return out;
  const box = boxOf(main());
  if (!photos && box && squash(inside(box)) === squash(text)) {
    await put(box, '');
    return no(`WhatsApp no lo aceptó: el texto se quedó en el cuadro. ${squash(inside(box)) ? 'Bórralo tú.' : 'Lo borré.'}`);
  }
  return no('No vi aparecer el mensaje en el chat.', 'uncertain');
}
const broke = (row) => Boolean(row.querySelector('[data-icon="error"], [data-icon*="alert-notification"], [aria-label*="no se envi" i], [aria-label*="no se ha enviado" i], [aria-label*="not sent" i]'));

/* ------------------------------ Their status ------------------------------ */

const STATUS_TAB = /^(estados?|status|novedades|updates)\b|\b(en|in) (los )?(estados?|status)$/i;
const STATUS_ICON = '[data-icon="status-refreshed"], [data-icon="status-filled-refreshed"], [data-icon="status-outline"], [data-icon="status-filled"]';
const ADD = /^(a[ñn]adir|agregar|nuevo|crear|add|new|create) (un |a )?(estado|status)\b|clic para (a[ñn]adir|agregar).*estado|click to add status/i;
const PICTURES = /^(fotos?|im[aá]genes|photos?|images?) (y|e|and|&) v[ií]deos?$/i;
const WORDS = /^(texto|text|estado de texto|text status)$/i;
const MINE = /^(mi estado|my status)$/i;
const SENDING = /enviando|subiendo|sending|uploading/i;
const FAILED = /no se (pudo|ha podido)|no enviado|couldn.t|failed|not sent|reintentar|try again|retry/i;
const HOUR = /\b\d{1,2}:\d{2}\b|\bahora\b|just now|\b(hace|ago)\b/i;

/** Buttons that are not of the chats nor of what someone wrote. */
const around = (how) => buttons().find((b) => !pane()?.contains(b) && !main()?.contains(b) && (how.test(labelOf(b)) || how.test(norm(words(b)))));
/** What was in the page before starting. Only in what appears after it is anything written or pressed. */
let known = new Set();
const ANY = '[contenteditable="true"], textarea, button, [role="button"]';
const fresh = (selector) => all(selector).filter((e) => !known.has(e) && !e.closest('#side') && !(titleNow() && main().contains(e)));
const statusBox = () => fresh('[contenteditable="true"], textarea')[0];
const statusSend = () => {
  const at = fresh(SEND)[0];
  return at && (at.closest('button, [role="button"]') ?? at);
};
/** What WhatsApp says below «Mi estado»: that it is going, the hour of the last one, or nothing yet. */
function myStatus() {
  const name = all('span, div, p, h2, h3').find((e) => !e.firstElementChild && MINE.test(norm(words(e))) && !main()?.contains(e));
  let at = name?.closest('button, [role="button"], [role="listitem"], [role="row"], li') ?? name;
  for (let i = 0; at && i < 4; i++, at = at.parentElement) {
    const lines = linesOf(at);
    const next = lines[lines.findIndex((l) => MINE.test(l)) + 1];
    if (next && lines.some((l) => MINE.test(l))) return next;
  }
  return '';
}
/** Leaves nothing half done, and the person where the chats are. */
async function leaveStatus() {
  if (statusBox() || statusSend()) {
    const out = buttons().find((b) => !known.has(b) && /^(cerrar|close|descartar|discard|atr[aá]s|volver|back)$/i.test(labelOf(b)));
    if (out) press(out);
    else escape(document.activeElement);
    const sure = await until(() => (statusBox() || statusSend() ? called(/^(descartar|discard)$/i, dialog() ?? document.createElement('div')) : 'gone'), 1500);
    if (sure && sure !== 'gone') press(sure), await wait(300);
  }
  const chats = around(/^chats\b/i);
  if (chats) press(chats);
}
const stop = async (r) => (await leaveStatus(), r);

/** Leaves the status ready to go out: the text, the photos or both. Nothing is sent here. */
async function writeStatus({ text, photos = [] }) {
  const there = () => around(ADD);
  if (!there()) {
    const tab = around(STATUS_TAB) ?? all(STATUS_ICON).find((i) => !pane()?.contains(i) && !main()?.contains(i))?.closest('button, [role="button"], [role="tab"]');
    if (!tab) return no('No encuentro «Estados» en tu WhatsApp Web.');
    press(tab);
    if (!(await until(there, 12_000))) return stop(no(`WhatsApp no me enseñó dónde añadir un estado. ${norm(dialog()?.innerText ?? '').slice(0, 150)}`.trim()));
  }
  await wait(400);
  known = new Set(all(ANY));
  const files = new Set(document.querySelectorAll('input[type="file"]'));
  press(there());
  const item = await until(() => around(photos.length ? PICTURES : WORDS), 5000);
  if (!item) return stop(no('WhatsApp no me enseñó el menú para añadir un estado.'));
  if (photos.length) {
    // Its box for files comes with the menu, or when it is pressed. The one of a chat was there before.
    const input = () => [...document.querySelectorAll('input[type="file"]')].find((i) => !files.has(i) && /image/.test(i.accept));
    if (!input()) press(item);
    const at = await until(input, 3000);
    if (at) {
      at.files = filesOf(photos).files;
      at.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (!at || !(await until(statusSend, 8000))) return stop(no('WhatsApp no aceptó las fotos para el estado.'));
    if (!text) return { ok: true };
  } else press(item);
  const box = await until(statusBox, 5000);
  if (!box) return stop(no('No encontré dónde escribir el texto del estado.'));
  await put(box, text);
  if (squash(inside(box)) !== squash(text)) return stop(no('El texto no quedó bien escrito en el estado, así que no lo subí.'));
  return (await until(statusSend, 3000)) ? { ok: true } : stop(no('No encuentro el botón «Enviar» del estado.'));
}

/** Presses «Enviar», once, and looks at what WhatsApp says of «Mi estado». */
async function sendStatus({ text, photos = 0 }) {
  if (globalThis.juanitaStopped) return stop(no('Lo paraste.', 'refused'));
  const button = statusSend();
  if (!button || (text && squash(inside(statusBox() ?? button)) !== squash(text))) return stop(no('El estado que iba a subir ya no está en la pantalla.', 'changed'));
  const before = myStatus();
  press(button);

  let going = false;
  const out = await until(() => {
    const says = dialog();
    const limit = says && !says.querySelector('[contenteditable="true"], textarea') && limited(norm(says.innerText));
    if (limit) return limit;
    const now = myStatus();
    if (SENDING.test(now)) return void (going = true);
    if (FAILED.test(now) && now !== before) return 'broke';
    // «Hace 5 minutos» becomes «hace 6 minutos» by itself: that is not a new one.
    const changed = now !== before && !(/\b(hace|ago)\b/i.test(now) && HOUR.test(before));
    return !statusSend() && HOUR.test(now) && (going || changed) ? 'sent' : null;
  }, photos ? 60_000 : 25_000);
  if (out === 'sent') return stop({ ok: true, value: 'sent' });
  if (out === 'broke') return stop(no('WhatsApp dice que no pudo subirlo. Está en «Mi estado» con un aviso.'));
  if (out) return stop(out);
  if (going) return stop({ ok: true, value: 'pending' });
  if (statusSend()) return stop(no(`WhatsApp no lo aceptó. ${norm(dialog()?.innerText ?? '').slice(0, 150)}`.trim()));
  return stop(no('No vi cambiar «Mi estado».', 'uncertain'));
}

/* ------------------------------ Putting in order ------------------------------ */

const DOES = { archive: /^(archivar|archive)\b/i, pin: /^(fijar|pin)\b/i, unpin: /^(desfijar|dejar de fijar|desanclar|unpin)\b/i, mute: /^(silenciar|mute)\b/i, unmute: /^(cancelar silencio|desactivar silencio|quitar silencio|dejar de silenciar|activar (el )?(sonido|notificaciones)|unmute)/i, read: /^(marcar como le[ií]do|mark as read)\b/i, unread: /^(marcar como no le[ií]do|mark as unread)\b/i };
const OPPOSITE = { archive: 'none', pin: 'unpin', unpin: 'pin', mute: 'unmute', unmute: 'mute', read: 'unread', unread: 'read' };

/** With the menu that WhatsApp opens on a chat of the list. The chat is not opened. */
async function tidy(name, action) {
  const mine = () => rowsNow().filter((r) => !r.message && r.name === norm(name));
  await clearSearch();
  await goDown(12, () => mine().length > 0);
  if (!mine().length && searchBox()) await search(name);
  const [row, other] = mine();
  if (!row) return no(`No encuentro el chat «${name}» en tu WhatsApp.`);
  if (other) return no(`Tienes más de un chat que se llama «${name}». Hazlo tú con el que sea.`);
  const known = new Set(buttons());
  const r = row.el.getBoundingClientRect();
  row.el.querySelector('span[title]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, button: 2, clientX: r.left + 80, clientY: r.top + r.height / 2 }));
  const item = (how) => buttons().find((b) => !known.has(b) && (how?.test(norm(words(b))) || how?.test(labelOf(b))));
  const away = () => escape(document.activeElement);
  const found = await until(() => item(DOES[action]) ?? (item(DOES[OPPOSITE[action]]) && 'already'), 4000);
  if (found === 'already') return (away(), await clearSearch(), { ok: true, value: 'already' });
  if (!found) return (away(), await clearSearch(), no('WhatsApp no me enseñó esa opción en el menú del chat.'));
  press(found);
  if (action === 'mute') {
    // It asks for how long.
    const ask = await until(dialog, 2500);
    if (ask) {
      const always = all('label, [role="radio"], input[type="radio"]', ask).find((l) => /^(siempre|always)$/i.test(norm(words(l)) || labelOf(l)));
      if (always) press(always), await wait(150);
      const yes = called(/^(silenciar|mute)/i, ask);
      if (!yes) return no('WhatsApp preguntó por cuánto tiempo silenciarlo y no supe contestar.');
      press(yes);
    }
  }
  await wait(700);
  const says = norm(dialog()?.innerText ?? '');
  await clearSearch();
  if (says) return no(`WhatsApp no lo hizo: «${says.slice(0, 200)}»`);
  return { ok: true, value: 'done' };
}

return { ready, list, find, open, openedByNumber, read, write, send, writeStatus, sendStatus, leaveStatus, tidy };
})();
