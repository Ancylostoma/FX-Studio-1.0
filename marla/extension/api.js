/**
 * How the extension talks to Juanita. The keys are two: one that lasts 15 minutes and another that is used
 * to ask for the next one and changes every time. Only the extension's own pages can read them.
 */
export const HOME = 'http://localhost:8787';
export const VERSION = chrome.runtime.getManifest().version;
const store = chrome.storage.local;

/** The pages where a content script runs cannot see the keys, not even through that script. */
void store.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
/** The session part has only the ad that the person sends to Revolico, which its script needs. */
void chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });

export class Disconnected extends Error {}
export class Offline extends Error {}

export const read = (...keys) => store.get(keys);
export const write = (values) => store.set(values);

async function send(server, path, { method = 'POST', body, key, signal, timeout = 60_000 } = {}) {
  const headers = { 'x-juanita-request': crypto.randomUUID() };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (key) headers.authorization = `Bearer ${key}`;
  let res;
  try {
    res = await fetch(`${server}/api/extension/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', signal: AbortSignal.any([AbortSignal.timeout(timeout), ...(signal ? [signal] : [])]) });
  } catch {
    throw new Offline(server === HOME ? 'Juanita no responde. Comprueba que Docker está abierto en este ordenador.' : `Juanita no responde en ${new URL(server).host}.`);
  }
  return res;
}
async function answer(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message || `Error ${res.status}`), { status: res.status, code: data.error });
  return data;
}

const keep = (k) => write({ access: k.access, accessUntil: Date.now() + k.expiresInSeconds * 1000, refresh: k.refresh, deviceId: k.deviceId });
export const forget = () => store.remove(['access', 'accessUntil', 'refresh', 'deviceId', 'running', 'last', 'publishing', 'lastPublication', 'outbox', 'asked', 'stopped', 'stopChangedAt', 'tellStop']);

/** A key that works. Asked for by one at a time: the panel and the worker share it, and each renewal spends the last one. */
function accessKey(spent) {
  return navigator.locks.request('keys', async () => {
    const s = await read('server', 'access', 'accessUntil', 'refresh');
    if (!s.refresh) throw new Disconnected('La extensión no está conectada con Juanita.');
    if (s.access && s.access !== spent && s.accessUntil > Date.now() + 30_000) return s.access;
    const res = await send(s.server ?? HOME, 'refresh', { body: { refresh: s.refresh }, timeout: 20_000 });
    if (res.status === 401) {
      await forget();
      throw new Disconnected('Este navegador ya no está conectado con Juanita. Conéctalo otra vez.');
    }
    const next = await answer(res);
    await keep(next);
    return next.access;
  });
}

/** One request to Juanita. If the key ended before its time, it asks for another and tries once more. */
export async function call(path, options = {}) {
  const server = (await read('server')).server ?? HOME;
  let key = await accessKey();
  let res = await send(server, path, { ...options, key });
  if (res.status === 401) {
    key = await accessKey(key);
    res = await send(server, path, { ...options, key });
  }
  return answer(res);
}
export const get = (path) => call(path, { method: 'GET' });

/** STOP and "go on" reach Juanita in the order in which they were pressed, whoever sends them. */
const inOrder = (f) => navigator.locks.request('stop', f);
/** Tells Juanita that STOP was pressed, only once: without connection, the worker does it as soon as there is one. */
export const tellStop = () =>
  inOrder(async () => {
    if (!(await read('tellStop')).tellStop) return;
    await call('control/stop', { body: {} }).catch((err) => {
      if (!(err instanceof Disconnected)) throw err;
    });
    await write({ tellStop: false });
  });
export const goOn = () =>
  inOrder(async () => {
    await call('control/go-on', { body: {} });
    await write({ stopped: false, tellStop: false, stopChangedAt: Date.now() });
  });

/** Sends one photo, saying how much of it has gone. Only this old way of asking tells the progress. */
export async function upload(file, onProgress, signal) {
  const server = (await read('server')).server ?? HOME;
  const key = await accessKey();
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open('POST', `${server}/api/extension/media`);
    x.setRequestHeader('authorization', `Bearer ${key}`);
    x.setRequestHeader('x-juanita-request', crypto.randomUUID());
    x.responseType = 'json';
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => (x.status < 300 ? ok(x.response) : no(new Error(x.response?.message || `Error ${x.status}`)));
    x.onerror = () => no(new Offline('No se pudo enviar la foto: Juanita no responde.'));
    x.onabort = () => no(new DOMException('Cancelada', 'AbortError'));
    signal.addEventListener('abort', () => x.abort());
    const form = new FormData();
    form.append('file', file, file.name);
    x.send(form);
  });
}
/** Photos come in signed addresses that last a while. */
export const address = async (path) => `${(await read('server')).server ?? HOME}${path}`;

/** Exchanges the code that Juanita shows for the keys of this browser. */
export async function pair(code, server = HOME) {
  const system = navigator.userAgentData?.platform || 'ordenador';
  const keys = await answer(await send(server, 'pair', { body: { code, name: `Chrome en ${system}`, version: VERSION }, timeout: 20_000 }));
  await navigator.locks.request('keys', async () => {
    await forget();
    await write({ server });
    await keep(keys);
  });
}

/** What happens in Juanita, while the panel is open. Returns when the connection ends. */
export async function listen(onEvent, signal) {
  const server = (await read('server')).server ?? HOME;
  const res = await fetch(`${server}/api/extension/events`, { headers: { authorization: `Bearer ${await accessKey()}` }, credentials: 'omit', signal });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const parts = (rest + value).split('\n\n');
    rest = parts.pop();
    for (const p of parts) {
      const data = /^data: (.*)$/m.exec(p)?.[1];
      if (data && data !== '{}') onEvent(JSON.parse(data));
    }
  }
}

/* ------------------------------ Sites ------------------------------ */

export const FACEBOOK_SITE = 'facebook.com';
/** The person's WhatsApp Web. It has jobs of its own, with a permission of its own, and no others can enter there. */
export const WHATSAPP_SITE = 'web.whatsapp.com';
/** Private or delicate parts of Facebook: they are not opened, whatever the server says. */
export const privateInFacebook = (path) => /^\/(messages|t|settings|privacy|checkpoint|login|recover|security|payments?|facebook_pay|ads|adsmanager|billing|accountquality|hacked|dating|friends\/requests)(\/|$)/i.test(path);

/** The person's chats in Messenger: the list, or one of them. They open only for a job that carries their permission for
 * it, which is another one, and only to be read. */
export const chatsInFacebook = (path) => /^\/messages\/(new\/?|(e2ee\/)?t\/[\w.-]+\/?)?$/i.test(path);

/** Where Juanita never works alone, whatever the server says. The same list as in the server. */
const HANDS_OFF = {
  'facebook.com': 'ahí leo grupos y publico, con tu permiso. Comentar, reaccionar, unirte a grupos y escribir mensajes lo haces tú.',
  'fb.com messenger.com instagram.com threads.com threads.net meta.com': 'Meta no permite que los programas trabajen ahí por ti.',
  'whatsapp.com': 'tiene un permiso aparte. Actívalo arriba, en «WhatsApp», y pídemelo.',
  'revolico.com': 'prohíbe publicar y renovar con programas. Ahí te relleno el formulario y publicas tú.',
  'accounts.google.com login.microsoftonline.com appleid.apple.com paypal.com stripe.com binance.com coinbase.com': 'es un sitio de identidad o de dinero. Hazlo tú en su página.',
};
/** Why not, or null. On Facebook, missions can only read: posts go through composer.js, one at a time. */
export const handsOff = (site, level) => (site === FACEBOOK_SITE && level === 'read' ? null : (Object.entries(HANDS_OFF).find(([sites]) => sites.split(' ').some((s) => site === s || site.endsWith(`.${s}`)))?.[1] ?? null));

const local = (host) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
/** "https://www.tienda.com/x" → "tienda.com". Null when it is not a page where Juanita can work. */
export function siteOf(url) {
  try {
    const u = new URL(/^https?:\/\//i.test(url) ? url : `${local(url.trim()) ? 'http' : 'https'}://${url.trim()}`);
    if (u.protocol !== 'https:' && !local(u.host)) return null;
    if (!local(u.host) && (!u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname))) return null;
    return u.host.toLowerCase().replace(/^www\./, '').replace(/^(web|m)\.(?=facebook\.com$)/, '');
  } catch {
    return null;
  }
}
export const originsOf = (site) => (local(site) ? [`http://${site}/*`] : site === WHATSAPP_SITE ? [`https://${site}/*`] : [`https://${site}/*`, `https://www.${site}/*`]);
/** Chrome gives the plain name or the one with www: either one is enough. */
export async function chromeAllows(site) {
  const { origins = [] } = await chrome.permissions.getAll();
  return originsOf(site).some((o) => origins.includes(o));
}
