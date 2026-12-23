/**
 * New posts on Facebook: opens the box, writes the text, adds the photos and, only when the person
 * approved that publication in Juanita, presses "Publish" once and looks at whether it came out.
 *
 * Things are found by their role and by what they say, as a screen reader does, and never by Facebook's
 * internal names. Each button is pressed once: if something does not answer as expected, it stops there and
 * says what happened. It also stops at any check, warning or limit that Facebook shows. It does not write
 * over something that the person left half done.
 */
(() => {
const fb = globalThis.juanitaFacebook;
if (fb.start) return;
const { wait, same, labelOf, textOf, write } = fb;

/** The tests make it shorter. */
const PATIENCE = 1;
const OPEN = /^(escrib[ea]?(r|e)? algo|¿?qu[eé] (est[aá]s pensando|quieres compartir)|crea(r)? (una )?publicaci[oó]n( p[uú]blica)?|inicia(r)? (un )?debate|write something|what'?s on your mind|create (a )?(public )?post|start (a )?discussion)/i;
const SELL = /^(vender algo|¿?qu[eé] (quieres|est[aá]s) vend|sell something|what are you selling|crear anuncio)/i;
const JOIN = /^(unirte( al grupo)?|unirme( al grupo)?|join( group)?|cancelar solicitud|cancel request)$/i;
const PHOTO = /^(foto\/?s?|fotos?\s*\/\s*v[ií]deos?|a[ñg]\w+ fotos?.*|photos?\s*\/\s*videos?|add photos?.*)$/i;
const NEXT = /^(siguiente|next)$/i;
const PUBLISH = /^(publicar|post|publish)$/i;
const NOT_A_POST = /coment|comment|respond|respuesta|repl(y|ies)|mensaje|message|buscar|search/i;
const SENT = /(pendiente de (aprobaci[oó]n|revisi[oó]n)|(revis|aprob)\w+ (por )?(un|los|el) admin|enviad\w+ (a los administradores|para (su )?(aprobaci|revisi))|pending (admin )?(approval|review)|submitted (to|for) (the )?(admin|approval|review))/i;
const SHARED = /(se (ha )?public(ó|ado)( tu publicaci[oó]n)?|tu publicaci[oó]n (se ha publicado|se public[oó]|se comparti[oó])|your post (was|has been|is now) (shared|published|live|posted))/i;
const REFUSED = /(no se pudo (publicar|compartir|crear)|hubo un problema|algo sali[oó] mal|int[eé]ntalo (de nuevo|otra vez)|(couldn'?t|could not|unable to) (post|share|publish|create)|something went wrong|try again)/i;
const LIMIT = /(no puedes usar esta funci[oó]n|bloquead\w+ temporalmente|temporalmente bloquead|vas demasiado r[aá]pido|l[ií]mite de publicaciones|you can'?t use this feature|temporarily blocked|going too fast|misusing this feature|infringe nuestras normas|against our community standards)/i;
const HUMAN = /(confirma que eres (t[uú]|una persona|human)|no eres un robot|comprobaci[oó]n de seguridad|introduce el c[oó]digo|confirm (that )?(you'?re|you are|it'?s) (human|you)|security check|not a robot|captcha)/i;
const RESERVED = ['feed', 'discover', 'joins', 'create', 'search', 'notifications', 'categories'];

const visible = (el) => [...el.getClientRects()].some((r) => r.width > 1 && r.height > 1) && getComputedStyle(el).visibility !== 'hidden';
const nameOf = (el) => (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim();
const buttons = (root) => [...root.querySelectorAll('[role="button"], button')].filter(visible);
const enabled = (el) => el.getAttribute('aria-disabled') !== 'true' && !el.disabled;
const dialogs = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].filter(visible);
const main = () => document.querySelector('[role="main"]') ?? document.body;

/** Waits until there is something, looking again and again for as long as it is given. */
async function until(look, seconds, every = 200) {
  const end = Date.now() + seconds * 1000 * PATIENCE;
  for (;;) {
    const found = look();
    if (found) return found;
    if (Date.now() > end) return null;
    await wait(every);
  }
}

class Stop extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** What Facebook puts in the way. None of it is answered or gone around: it is for the person. */
function barrier() {
  if (/^\/(login|recover)/.test(location.pathname) || document.querySelector('input[name="pass"]')) return new Stop('sign_in', 'Facebook pide iniciar sesión en este navegador. Entra tú y vuelve a pulsar.');
  const notices = [...dialogs(), ...document.querySelectorAll('[role="alert"]')].filter((el) => !editorIn(el)).map((el) => el.innerText).join('\n');
  if (/^\/(checkpoint|captcha)/.test(location.pathname) || HUMAN.test(notices) || [...document.querySelectorAll('iframe[src*="captcha"], iframe[title*="captcha" i]')].some(visible)) return new Stop('check', 'Facebook pide una comprobación de seguridad. Resuélvela tú en la página: yo no la toco.');
  const limit = LIMIT.exec(notices);
  if (limit) return new Stop('limited', `Facebook ha puesto un límite: «${lineOf(notices, limit[0])}». No insisto.`);
  return null;
}
const lineOf = (text, part) => (text.split('\n').find((l) => l.includes(part)) ?? part).trim().slice(0, 200);
function check() {
  const b = barrier();
  if (b) throw b;
}

/* ------------------------------ Where we are ------------------------------ */

const groupId = () => {
  const id = /^\/groups\/([\w.-]+)/.exec(location.pathname)?.[1];
  return id && !RESERVED.includes(id) ? id : null;
};
/** What kind of place this is and whether a post can be written in it. It does not touch anything. */
function context() {
  const b = barrier();
  const id = groupId();
  const type = id ? 'facebook_group' : /^\/(home\.php)?$/.test(location.pathname) ? 'facebook_profile' : null;
  const title = document.title.replace(/^\(\d+\+?\)\s*/, '').replace(/\s*\|\s*Facebook$/, '');
  const name = id ? (clean(document.querySelector('[role="main"] h1')?.innerText) || title) : type ? 'Mi perfil' : title;
  return { url: location.href, type, id, name: name.slice(0, 150), title, code: b?.code ?? 'ok', reason: b?.message ?? null, box: Boolean(opener()) };
}
const clean = (s) => (s ?? '').split('\n')[0].trim();

/** The button that opens the box for a new post. Never one inside a post, nor a box for comments. */
function opener() {
  const all = buttons(main()).filter((b) => !b.closest('[role="article"], [role="dialog"], [aria-posinset]') && !NOT_A_POST.test(b.getAttribute('aria-label') ?? ''));
  return all.find((b) => OPEN.test(nameOf(b)) || OPEN.test(clean(b.innerText)));
}
/** The box where a new post is written, inside its window. */
function editorIn(dialog) {
  if (dialog.querySelector('[role="article"]')) return null; // a post opened with its comments
  const all = [...dialog.querySelectorAll('[contenteditable="true"], textarea')].filter((e) => visible(e) && !NOT_A_POST.test(labelOf(e)));
  return all.length ? (all.find((e) => e.getAttribute('role') === 'textbox') ?? all[0]) : null;
}
const composer = () => {
  const dialog = dialogs().findLast((d) => editorIn(d));
  return dialog ? { dialog, editor: editorIn(dialog) } : null;
};

/* ------------------------------ Writing it ------------------------------ */

async function openComposer() {
  const open = composer();
  if (open) return open;
  scrollTo({ top: 0 });
  // The page goes on drawing itself after it has "loaded".
  const button = await until(() => barrier() ?? opener(), 20);
  if (button instanceof Stop) throw button;
  if (!button) {
    const all = buttons(main());
    if (all.some((b) => JOIN.test(nameOf(b)))) throw new Stop('not_member', 'Todavía no eres miembro de este grupo, así que Facebook no deja publicar en él.');
    if (all.some((b) => SELL.test(nameOf(b)))) throw new Stop('sell_only', 'Este grupo solo deja publicar con su formulario de venta. Ese lo rellenas tú; el texto lo tienes en Juanita para copiarlo.');
    throw new Stop('no_box', 'No encuentro dónde escribir una publicación en esta página. Puede que aquí no te dejen publicar o que Facebook la haya cambiado.');
  }
  button.scrollIntoView({ block: 'center' });
  button.click();
  const opened = await until(() => barrier() ?? composer(), 15);
  if (opened instanceof Stop) throw opened;
  if (!opened) throw new Stop('not_opened', 'Pulsé el cuadro de Facebook y no se abrió. No lo vuelvo a intentar sola: ábrelo tú y pulsa otra vez en Juanita.');
  return opened;
}

const big = (el) => {
  const r = el.getBoundingClientRect();
  return r.width >= 60 && r.height >= 60;
};
const pictures = (dialog) => [...dialog.querySelectorAll('img, video, canvas')].filter(big).length;
const busy = (dialog) => [...dialog.querySelectorAll('[role="progressbar"], progress')].some(visible);
const fileInput = (dialog) => [...dialog.querySelectorAll('input[type="file"]')].find((i) => !i.accept || /image/.test(i.accept));

async function addPhotos(files) {
  const { dialog, editor } = composer() ?? {};
  if (!dialog) throw new Stop('closed', 'El cuadro se cerró mientras lo preparaba. No se publicó nada.');
  const before = pictures(dialog);
  let input = fileInput(dialog);
  if (!input) {
    const button = buttons(dialog).find((b) => PHOTO.test(nameOf(b)));
    if (button) {
      button.click();
      input = await until(() => fileInput(composer()?.dialog ?? dialog), 6);
    }
  }
  const put = (some) => {
    const data = new DataTransfer();
    for (const f of some) data.items.add(f);
    return data;
  };
  if (input) {
    // Without "multiple" it takes one each time, and Facebook puts a new input after each one.
    for (const some of input.multiple ? [files] : files.map((f) => [f])) {
      const now = fileInput(composer()?.dialog ?? dialog) ?? input;
      const seen = pictures(composer()?.dialog ?? dialog);
      now.files = put(some).files;
      now.dispatchEvent(new Event('input', { bubbles: true }));
      now.dispatchEvent(new Event('change', { bubbles: true }));
      if (some.length < files.length) await until(() => pictures(composer()?.dialog ?? dialog) > seen, 20);
    }
  } else editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: put(files), bubbles: true, cancelable: true }));
  // Facebook draws five at most, and a number over the last one.
  const wanted = before + Math.min(files.length, 5);
  const ready = await until(() => {
    const d = composer()?.dialog;
    return barrier() ?? (d && pictures(d) >= wanted && !busy(d));
  }, 90);
  if (ready instanceof Stop) throw ready;
  if (!ready) throw new Stop('photos', 'Escribí el texto, pero no veo todas las fotos en el cuadro de Facebook. No la publiqué. Ponlas tú o vuelve a intentarlo.');
}

/* ------------------------------ Publishing it ------------------------------ */

const posts = () => [...main().querySelectorAll('[role="feed"] > *, [aria-posinset], [role="article"]')];
/** Facebook cuts long texts: the start is enough to know it. */
const mine = (text) => posts().filter((el) => text && same(el.innerText).includes(same(text).slice(0, 120)));
/** What there was before publishing, so as not to take an old post, or an old notice, for this one. */
const now = (text) => {
  const old = mine(text);
  return { old, addresses: old.map(addressOf).filter(Boolean), sent: SENT.test(main().innerText) };
};
const isNew = (el, before) => !before.old.includes(el) && !before.addresses.includes(addressOf(el));
const addressOf = (el) => {
  const a = [...el.querySelectorAll('a[href]')].find((x) => /\/(posts|permalink)\/|story_fbid=|\/permalink\.php/.test(x.getAttribute('href')));
  return a ? new URL(a.getAttribute('href'), location.href).href.split(/[?&](__cft__|__tn__|ref)/)[0] : null;
};

/** Waits for the box to close and for the post to be seen. What cannot be seen is said, and not supposed. */
async function outcome(text, before, seconds) {
  const seen = await until(() => {
    const b = barrier();
    if (b) return { outcome: 'uncertain', code: b.code, detail: b.message };
    const open = composer();
    const notices = [...document.querySelectorAll('[role="alert"], [role="status"], [role="alertdialog"]')].map((e) => e.innerText).join('\n');
    if (open) {
      const no = REFUSED.exec(`${notices}\n${open.dialog.innerText.replace(textOf(open.editor), '')}`);
      return no ? { outcome: 'not_done', code: 'refused', detail: `Facebook no la aceptó: «${lineOf(`${notices}\n${open.dialog.innerText}`, no[0])}».` } : null;
    }
    const post = mine(text).find((el) => isNew(el, before));
    const said = `${notices}\n${dialogs().map((d) => d.innerText).join('\n')}\n${before.sent ? '' : main().innerText}`.replaceAll(text || '\0', '');
    if (SENT.test(said)) return { outcome: 'sent' };
    if (post) return { outcome: 'published', postUrl: addressOf(post) };
    return SHARED.test(notices) ? { outcome: 'published' } : null;
  }, seconds, 500);
  if (seen) return seen;
  return composer() ? { outcome: 'uncertain', code: 'no_answer', detail: 'Pulsé «Publicar» y Facebook no contestó: el cuadro sigue abierto.' } : { outcome: 'uncertain', code: 'not_seen', detail: 'El cuadro se cerró, pero no veo la publicación en la página.' };
}

async function pressPublish(text, stage) {
  const pick = (words) => buttons(composer()?.dialog ?? document.createElement('i')).filter((b) => words.test(nameOf(b)));
  /** Usable and only one: between two that say the same, it does not choose. */
  const one = (words) => {
    const found = pick(words).filter(enabled);
    if (found.length > 1) throw new Stop('two_buttons', 'Hay más de un botón de publicar y no sé cuál es. Púlsalo tú: ya está todo puesto.');
    return found[0];
  };
  let button = await until(() => one(PUBLISH) ?? one(NEXT), 20);
  if (button && NEXT.test(nameOf(button))) {
    button.click();
    button = await until(() => {
      const last = dialogs().at(-1);
      return last && buttons(last).filter((b) => PUBLISH.test(nameOf(b)) && enabled(b))[0];
    }, 15);
  }
  if (!button) throw new Stop('no_publish', 'Está todo puesto, pero el botón «Publicar» de Facebook no se puede pulsar. Míralo tú: puede que falte algo en su formulario.');
  check();
  const before = now(text);
  await stage('pressing'); // from here on, if this is cut off nobody knows whether it came out
  button.click();
  return outcome(text, before, 45);
}

let job = null;
const files = new Map();

async function compose({ id, text, mode, photos, place: kind }) {
  const place = location.pathname;
  /** Juanita writes down how far it got, and says no if everything was stopped meanwhile. */
  const stage = async (name) => {
    const r = await chrome.runtime.sendMessage({ type: 'composer:stage', id, stage: name });
    if (!r?.go) throw new Stop('stopped', 'Lo paraste antes de publicar.');
    if (location.pathname !== place) throw new Stop('moved', 'La página cambió mientras lo preparaba. No se publicó nada.');
  };
  check();
  // A group that does not exist, or that sends the person somewhere else, is not the place they chose.
  if (kind === 'facebook_group' && !groupId()) throw new Stop('elsewhere', 'Facebook no abrió ese grupo: puede que ya no exista o que no tengas acceso.');
  await stage('writing');
  const opened = await openComposer();
  const has = textOf(opened.editor).trim();
  if (same(has) !== same(text)) {
    if (same(has)) throw new Stop('has_text', 'Ya tienes una publicación a medias en ese cuadro y no la borro. Termínala o ciérrala, y vuelve a pulsar.');
    if (text) {
      const r = await write(text, opened.editor);
      if (!r.ok) throw new Stop('not_written', 'Facebook no aceptó el texto en su cuadro. Cópialo desde Juanita y pégalo con Ctrl+V.');
    }
  }
  if (photos) {
    const mineNow = [...files.entries()].filter(([k]) => k.startsWith(`${id}:`)).map(([, f]) => f);
    if (mineNow.length !== photos) throw new Stop('photos', 'No me llegaron todas las fotos. No escribí nada más.');
    // Left ready before with the same text: its photos are already there, and are not put twice.
    const there = same(has) && same(has) === same(text) ? pictures(opened.dialog) : 0;
    if (there && there < Math.min(photos, 5)) throw new Stop('photos', 'En el cuadro de Facebook ya hay fotos y no son las mismas. Ciérralo y vuelve a pulsar.');
    await stage('photos');
    if (!there) await addPhotos(mineNow);
  }
  // Facebook draws the window again when photos arrive: what counts is what it says now.
  const ready = composer();
  if (!ready || same(textOf(ready.editor)) !== same(text)) throw new Stop('changed', 'El texto del cuadro cambió mientras lo preparaba. Míralo antes de publicar.');
  if (mode === 'prepare') {
    void watch(id, text);
    return { outcome: 'prepared', detail: 'Está escrita en Facebook, con sus fotos. Revísala y pulsa «Publicar» allí.' };
  }
  return pressPublish(text, stage);
}

/** The person presses the button themselves: if the post is seen in the next minutes, Juanita knows it. */
async function watch(id, text) {
  const before = now(text);
  const end = Date.now() + 10 * 60_000;
  const mineNow = job;
  while (composer() && Date.now() < end && job === mineNow) await wait(1500);
  if (composer() || job !== mineNow) return;
  const r = await outcome(text, before, 20);
  if (r.outcome === 'published' || r.outcome === 'sent') await chrome.runtime.sendMessage({ type: 'composer:done', id, result: r }).catch(() => undefined);
}

function start(msg) {
  if (job?.working) return { started: false };
  const mineNow = (job = { id: msg.id, working: true });
  void compose(msg)
    .catch((err) => ({ outcome: 'not_done', code: err.code ?? 'error', detail: err instanceof Stop ? err.message : `Algo falló en la página: ${err.message}` }))
    .then(async (result) => {
      files.clear();
      mineNow.result = result; // if the message gets lost, the extension asks for it
      await chrome.runtime.sendMessage({ type: 'composer:done', id: msg.id, result }).catch(() => undefined);
      mineNow.working = false;
    });
  return { started: true };
}

function photo({ id, i, name, mime, data }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  files.set(`${id}:${String(i).padStart(3, '0')}`, new File([bytes], name, { type: mime }));
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'context') respond(context());
  if (msg?.type === 'composer:photo') respond(photo(msg));
  if (msg?.type === 'composer:start') respond(start(msg));
  if (msg?.type === 'composer:state') respond(job?.id === msg.id ? { working: job.working, result: job.result } : { working: false });
});
fb.start = start;
fb.barrier = barrier;
fb.groupId = groupId;
})();
