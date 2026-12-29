/** Photos and publications in the panel: what goes out, where, and one button for each thing that can be done. */
import { address, call, get, upload } from './api.js';
import { $, button, el, p, row } from './ui.js';

const TYPES = 'image/jpeg,image/png,image/gif,image/webp,image/avif,image/tiff';
const MAX = 10;

/* ------------------------------ Photos ------------------------------ */

/**
 * A row of photos that can be added, moved and removed. Each one goes up on its own, with its progress, and
 * can be cancelled. `changed` is called when what is in it changes.
 */
export function tray(photos = [], changed = () => {}) {
  const box = el('ul', { className: 'photos', 'aria-label': 'Fotos' });
  const status = p('', 'small');
  const picker = el('input', { type: 'file', accept: TYPES, multiple: true, hidden: true, 'aria-label': 'Elegir fotografías' });
  const items = photos.map((photo) => ({ photo }));
  const done = () => items.filter((i) => i.photo).map((i) => i.photo);

  const small = (symbol, label, onclick, disabled) => el('button', { type: 'button', className: 'quiet', text: symbol, 'aria-label': label, title: label, onclick, disabled });
  const move = (item, step) => {
    const at = items.indexOf(item);
    items.splice(at, 1);
    items.splice(at + step, 0, item);
    draw();
    changed();
  };
  const remove = (item) => {
    item.stop?.abort();
    items.splice(items.indexOf(item), 1);
    draw();
    changed();
  };
  function draw() {
    box.replaceChildren(...items.map((item, i) => {
      const name = item.photo?.name ?? item.name;
      const img = el('img', { alt: name });
      if (item.photo) void address(item.photo.thumbUrl).then((src) => (img.src = src));
      return el('li', { className: item.error ? 'bad' : '' },
        item.photo ? img : item.error ? el('span', { className: 'small bad', text: item.error }) : (item.bar ??= el('progress', { max: 1, value: 0, 'aria-label': `Subiendo ${name}` })),
        el('div', { className: 'row' },
          item.photo && small('←', `Mover ${name} antes`, () => move(item, -1), i === 0),
          item.photo && small('→', `Mover ${name} después`, () => move(item, 1), i === items.length - 1),
          small('✕', item.photo || item.error ? `Quitar ${name}` : `Cancelar ${name}`, () => remove(item))));
    }));
    box.hidden = !items.length;
    const busy = items.some((i) => !i.photo && !i.error);
    status.textContent = busy ? 'Subiendo…' : items.length ? `${done().length} ${done().length === 1 ? 'foto lista' : 'fotos listas'}` : '';
  }
  async function add(files) {
    const room = MAX - items.length;
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    const mine = list.slice(0, room).map((file) => ({ name: file.name, file, stop: new AbortController() }));
    items.push(...mine);
    draw();
    if (list.length > room) status.textContent = `Como mucho ${MAX} fotos: las demás no las añadí.`;
    await Promise.all(mine.map(async (item) => {
      try {
        item.photo = await upload(item.file, (part) => item.bar && (item.bar.value = part), item.stop.signal);
      } catch (err) {
        if (err.name === 'AbortError') return;
        item.error = err.message;
      }
      draw();
      changed();
    }));
  }
  picker.onchange = () => {
    void add(picker.files);
    picker.value = '';
  };
  draw();
  return {
    node: el('div', {}, picker, box, status),
    pick: () => picker.click(),
    add,
    ready: () => done(),
    busy: () => items.some((i) => !i.photo && !i.error),
    /** The ones that went somewhere. Another one may have been attached meanwhile, for the next order. */
    drop(gone) {
      items.splice(0, items.length, ...items.filter((i) => !gone.includes(i.photo)));
      draw();
    },
  };
}

/* ------------------------------ Publications ------------------------------ */

const STATUS = {
  draft_created: 'Borrador sin fotos', media_uploading: 'Subiendo fotos', media_ready: 'Borrador con fotos', destination_checking: 'Comprobando el sitio…', waiting_approval: 'Espera tu visto bueno', ready_to_publish: 'En cola para tu navegador',
  publishing: 'En ello…', published: 'Publicada', partially_completed: 'A medias', failed: 'No salió', user_assistance_required: 'Te toca a ti',
};
const TONE = { published: 'good', failed: 'bad', partially_completed: 'warn', user_assistance_required: 'warn', waiting_approval: 'warn' };
const SEEN = { api: 'Meta la muestra publicada.', screen: 'La vi publicada en Facebook.', person: 'Me dijiste que salió.' };
const BUSY = ['destination_checking', 'ready_to_publish', 'publishing'];
const keyOf = (d) => (d ? `${d.type}:${d.type === 'facebook_profile' ? '' : (d.id ?? d.url)}` : '');

/** The place of the page in front, as the server wants it. */
export const destinationOf = (place) =>
  place?.type === 'facebook_group' ? { type: place.type, name: place.name, url: `https://www.facebook.com/groups/${place.id}` } : place?.type === 'facebook_profile' ? { type: place.type, name: 'Mi perfil' } : null;

/** Whether it was sent and nobody knows yet how it ended. */
const inTelegram = (x) => x.destination?.type === 'telegram_channel';
const maybeOut = (x) => x.mode === 'publish' && (x.way === 'browser' || inTelegram(x)) && Boolean(x.attemptedAt) && ['user_assistance_required', 'partially_completed'].includes(x.status);

const shown = new Map();
/** Juanita says that a publication changed: whoever is showing it asks for it again. */
export const publicationChanged = (id) => shown.get(id)?.forEach((again) => again());

/**
 * One publication. `then` does something as soon as it is drawn, when the person asked for it in words:
 * only leaving it ready in Facebook, never publishing.
 */
export function publicationCard(first, { then, published } = {}) {
  let now = first;
  let places = [];
  /** Juanita said that the same thing is already out there: the person can want it twice. */
  let repeated = false;
  const card = el('section', { className: 'card post', 'aria-label': 'Publicación' });
  const text = el('textarea', { value: first.text, rows: Math.min(12, 1 + first.text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 45)), 0)), 'aria-label': 'Texto de la publicación' });
  const where = el('select', { 'aria-label': 'Dónde se publica' });
  const photos = tray(first.media, () => void save().catch(say));
  const badge = el('span', { className: 'badge' });
  const note = p('', 'small');
  const buttons = row();
  const say = (err) => Object.assign(note, { className: 'small bad', textContent: err.message });

  const chosen = () => places.find((d) => keyOf(d) === where.value) ?? null;
  function options() {
    const value = keyOf(now.destination);
    if (now.destination && !places.some((d) => keyOf(d) === value)) places.unshift(now.destination);
    where.replaceChildren(el('option', { value: '', text: 'Elige dónde…' }), ...places.map((d) => el('option', { value: keyOf(d), text: `${{ facebook_page: 'Página', facebook_group: 'Grupo', telegram_channel: 'Telegram' }[d.type] ?? 'Perfil'}: ${d.name ?? d.url}` })));
    where.value = value;
  }

  let saving = Promise.resolve();
  /** What the person sees is what goes out: it is kept before doing anything with it. */
  function save() {
    saving = saving.catch(() => undefined).then(async () => {
      if (BUSY.includes(now.status) || now.status === 'published') return;
      const media = photos.ready().map((m) => ({ id: m.id, caption: m.caption, altText: m.altText }));
      const same = text.value.trim() === now.text && where.value === keyOf(now.destination) && media.map((m) => m.id).join() === now.media.map((m) => m.id).join();
      if (same) return;
      repeated = false;
      const d = chosen();
      now = await call(`publications/${now.id}`, { method: 'PATCH', body: { version: now.version, text: text.value, media, destination: d && { type: d.type, id: d.id, name: d.name, url: d.url, connectorId: d.connectorId } } });
      now = await call(`publications/${now.id}/check`, { body: {} });
      draw();
    });
    return saving;
  }
  const act = (what, body = {}) => async () => {
    if (photos.busy()) throw new Error('Espera a que suban las fotos.');
    await save();
    if (['publish', 'prepare'].includes(what)) body = { ...body, version: now.version };
    try {
      now = await call(`publications/${now.id}/${what}`, { body, timeout: 180_000 });
    } catch (err) {
      repeated = err.code === 'duplicate';
      await again();
      throw err;
    }
    repeated = false;
    draw();
    void chrome.runtime.sendMessage({ type: 'work' }).catch(() => undefined);
  };

  function fix() {
    const c = now.check;
    if (c?.fix === 'open_computer' || c?.fix === 'connect_extension') return null; // this browser is the computer
    if (c?.fix === 'resume_browser') return button('Quitar la pausa', async () => {
      await chrome.storage.local.set({ paused: false });
      setTimeout(() => void again(), 1500);
    });
    return ['connect_page', 'page_actions'].includes(c?.fix) ? button('Abrir Conexiones', async () => chrome.tabs.create({ url: await address('/#/connectors') })) : null;
  }

  function draw() {
    const { status, check: c } = now;
    const over = status === 'published';
    const busy = BUSY.includes(status);
    const asked = maybeOut(now);
    badge.textContent = status === 'publishing' && now.mode === 'prepare' ? 'Preparándola en Facebook…' : status === 'partially_completed' && asked ? 'Enviada al administrador' : STATUS[status];
    badge.className = `badge ${TONE[status] ?? ''}`;
    for (const i of [text, where, ...photos.node.querySelectorAll('button')]) i.disabled = busy || over || asked;
    const words = now.error ?? now.note ?? (over ? (now.verifiedBy === 'api' && inTelegram(now) ? 'Telegram la aceptó.' : (SEEN[now.verifiedBy] ?? '')) : c?.reason ?? (now.destination ? '' : 'Elige dónde publicarla.'));
    Object.assign(note, { textContent: words, className: `small ${now.error ? 'bad' : now.note ? 'warn' : over ? 'good' : ''}` });
    const warnings = [...new Set(now.media.flatMap((m) => m.warnings ?? []))];
    if (warnings.length && !over) note.textContent += ` ${warnings.join(' ')}`;
    const can = now.destination && c?.way !== 'by_hand' && (c?.way !== 'api' || c.ready);
    buttons.replaceChildren(...[
      asked && button('Sí, salió', act('confirm', { published: true }), 'go'),
      asked && button('No salió', act('confirm', { published: false })),
      status === 'ready_to_publish' && button('Cancelar', act('cancel')),
      !busy && !over && !asked && [
        repeated ? button('Publicarla otra vez', act('publish', { again: true })) : Object.assign(button('Publicar ahora', act('publish'), 'go'), { disabled: !can }),
        c?.way !== 'api' && Object.assign(button('Preparar en Facebook', act('prepare')), { disabled: !can }),
        button('Adjuntar fotografías', async () => photos.pick()),
        button('Guardar borrador', async () => {
          await save();
          Object.assign(note, { className: 'small good', textContent: 'Guardado. Lo tienes en tu Juanita, en «Publicaciones».' });
        }),
        fix(),
      ],
      !over && button('Copiar', () => navigator.clipboard.writeText(text.value), 'quiet'),
      over && now.postUrl?.startsWith('https://') && button(inTelegram(now) ? 'Verla en Telegram' : 'Verla en Facebook', () => chrome.tabs.create({ url: now.postUrl })),
    ].flat().filter(Boolean));
    if (over) published?.(now);
  }
  async function again() {
    const next = await get(`publications/${now.id}`);
    if (next.version !== now.version && document.activeElement !== text) text.value = next.text;
    now = { ...next, check: now.check };
    draw();
    if (!card.isConnected) shown.get(first.id)?.delete(again);
  }
  shown.set(first.id, (shown.get(first.id) ?? new Set()).add(again));

  where.onchange = () => void save().catch(say);
  text.onchange = () => void save().catch(say);
  card.append(el('div', { className: 'title' }, el('h3', { text: 'Publicación' }), badge), el('label', { className: 'field' }, el('span', { text: 'Dónde' }), where), el('label', { className: 'field' }, el('span', { text: 'Editar publicación' }), text), photos.node, note, buttons);
  options();
  draw();
  void (async () => {
    const [d, checked] = await Promise.all([get('destinations'), now.destination && !BUSY.includes(now.status) && now.status !== 'published' ? call(`publications/${now.id}/check`, { body: {} }) : null]);
    places = [...d.pages, ...d.groups, d.profile, ...(d.telegram ?? [])];
    if (checked) now = checked;
    options();
    draw();
    if (then === 'prepare' && now.check?.way === 'browser' && !BUSY.includes(now.status)) await act('prepare')();
  })().catch(say);
  return card;
}

/** Makes a publication from what Juanita wrote, for the place in front, and shows it. */
export async function newPublication({ text, category, place, photos, conversationId }, options) {
  const p = await call('publications', { body: { text, category, destination: destinationOf(place), media: photos.map((m) => ({ id: m.id })), conversationId } });
  return publicationCard(p, options);
}

/* ------------------------------ The photos of the next request ------------------------------ */

export const attached = tray([], () => ($('attached-note').hidden = !attached.ready().length));
