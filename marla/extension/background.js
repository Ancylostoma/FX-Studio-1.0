/**
 * The extension's worker. Chrome starts it when something happens and stops it soon after, so it keeps
 * nothing in memory that matters: what it is doing is written down before it does it, and the next time
 * it wakes up it goes on from there. Juanita's server decides what to do; this only does it.
 *
 * It wakes up every 30 seconds to say that the browser is there and to ask for work. While a mission is
 * using the browser it asks again right after each step, for ten minutes at most.
 */
import { address, call, chromeAllows, Disconnected, FACEBOOK_SITE, handsOff, HOME, pair, privateInFacebook, read, siteOf, tellStop, VERSION, write } from './api.js';
import { FACEBOOK, helper } from './front.js';

const REVOLICO = 'https://www.revolico.com/';
const LOOP_MS = 10 * 60_000;
const LOAD_MS = 25_000;
const store = chrome.storage.local;

/* ------------------------------ When it wakes up ------------------------------ */

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'review', title: 'Juanita: revisar este anuncio', contexts: ['selection'] });
  chrome.contextMenus.create({ id: 'reply', title: 'Juanita: responder a este mensaje', contexts: ['selection'] });
  void store.remove('token'); // the key of versions before 1.2
  void work();
});
chrome.runtime.onStartup.addListener(() => void work());
chrome.alarms.onAlarm.addListener(() => void work());
chrome.permissions.onAdded.addListener(() => void work());
chrome.permissions.onRemoved.addListener(() => void work());
store.onChanged.addListener((c) => {
  if (!('paused' in c)) return;
  waiting?.abort();
  void work();
});
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
void chrome.alarms.get('work').then((a) => a ?? chrome.alarms.create('work', { periodInMinutes: 0.5 }));

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const fromPanel = sender.id === chrome.runtime.id && sender.url?.startsWith(chrome.runtime.getURL(''));
  const fromJuanita = sender.id === chrome.runtime.id && sender.url?.startsWith(`${HOME}/`);
  const jobs = {
    ...(fromJuanita && {
      'marla:ad': () => chrome.storage.session.set({ ad: { ...msg.ad, at: Date.now() } }).then(() => chrome.tabs.create({ url: REVOLICO })),
      'marla:connect': () => pair(String(msg.code)).then(() => void work()),
      'marla:work': async () => void work(),
    }),
    ...(sender.id === chrome.runtime.id && sender.tab && sender.url?.startsWith(`${FACEBOOK}/`) && {
      'composer:stage': () => stage(msg, sender.tab.id),
      'composer:done': () => composed(msg, sender.tab.id),
    }),
    ...(fromPanel && {
      work: async () => void work(),
      show: () => showPage(msg.missionId, msg.url),
    }),
  };
  const job = Object.hasOwn(jobs, msg?.type) && jobs[msg.type];
  if (!job) return;
  job().then((r) => respond({ ok: true, ...r }), (err) => respond({ ok: false, error: err.message }));
  return true; // the answer comes later
});

// Only the selected text travels, inside the address after "#", which browsers never send to a server.
chrome.contextMenus.onClicked.addListener(async (info) => {
  const text = (info.selectionText ?? '').slice(0, 10000);
  const query = info.menuItemId === 'review' ? { tab: 'review', text } : { tab: 'mine', message: text };
  void chrome.tabs.create({ url: `${await server()}/#/ads?${new URLSearchParams(query)}` });
});

const server = async () => (await read('server')).server ?? HOME;

/* ------------------------------ Asking for work ------------------------------ */

/** One loop at a time, whoever wakes it up: if it was already at it, it goes round once more. The lock goes away
 * with the worker. */
let again = false;
let waiting = null;
async function work() {
  again = true;
  const mine = await navigator.locks.request('work', { ifAvailable: true }, async (lock) => {
    while (lock && again) await loop().catch(trouble);
    return Boolean(lock);
  });
  if (mine && again) void work();
}

async function loop() {
  const until = Date.now() + LOOP_MS;
  let more = false;
  do {
    again = false;
    if (!(await read('refresh')).refresh) return void badge({});
    await tellStop();
    await recover();
    await recoverPublication();
    await deliver();
    const { paused = false, stopped = false, last, publishing, lastPublication } = await read('paused', 'stopped', 'last', 'publishing', 'lastPublication');
    const { origins = [] } = await chrome.permissions.getAll();
    const asked = Date.now();
    const site = await currentSite();
    waiting = new AbortController();
    const r = await call('work', { signal: waiting.signal, body: { version: VERSION, paused, origins, site, last, lastPublication, publishes: !publishing, wait: more && !stopped ? 20 : 0 } }).catch((err) => {
      if (!waiting.signal.aborted) throw err;
    });
    if (!r) return; // the person paused this browser meanwhile: it starts over
    // If STOP was pressed while Juanita was answering, what the person pressed is newer than the answer.
    if (((await read('stopChangedAt')).stopChangedAt ?? 0) < asked) await write({ stopped: r.stopped });
    await write({ seenAt: Date.now(), trouble: null });
    await notifyAsks(r.asks);
    await badge({ asks: r.asks.length, paused, stopped: r.stopped });
    await closeTabs(r.missions);
    if (r.publication) await publish(r.publication);
    if (r.job) await run(r.job);
    more = r.more;
  } while (more && Date.now() < until);
}

/** Without connection there is nothing to do: the next alarm tries again, and the panel says so. */
async function trouble(err) {
  again = false;
  await write({ trouble: err.message });
  await badge({ off: true });
  if (!(err instanceof Disconnected)) console.warn('Juanita:', err.message);
}

/** The site that the person has in front, only if they gave permission for it: otherwise Chrome does not say. */
async function currentSite() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab?.url ? siteOf(tab.url) : null;
}

/* ------------------------------ Doing it ------------------------------ */

async function run(job) {
  // Juanita hands again what did not arrive here, so she has to know which was the last one that did.
  await write({ running: { job, pressing: false }, last: job.id });
  const result = await perform(job);
  await report({ id: job.id, result }, { running: null });
  await deliver();
}

async function perform(job) {
  try {
    if (!(await allowed(job.site, job.kind === 'open' ? 'read' : 'execute'))) return { ok: false, problem: 'no_permission', detail: `Chrome no deja entrar en ${job.site}` };
    if ((await read('stopped')).stopped) return { ok: false, problem: 'refused', detail: 'Parada de emergencia' };
    return await DO[job.kind](job);
  } catch (err) {
    return { ok: false, problem: err.problem ?? 'error', detail: err.message };
  }
}
const allowed = async (site, level) => !handsOff(site, level) && (await chromeAllows(site));

/** What was under way when Chrome closed or stopped the worker. Opening and writing are done again. A button is not:
 * nobody knows whether it was pressed. */
async function recover() {
  const { running } = await read('running');
  if (!running) return;
  if (!running.pressing) return run(running.job);
  await report({ id: running.job.id, result: { ok: false, problem: 'uncertain', detail: 'El navegador se cerró justo al pulsar' } }, { running: null });
}

/** Leaves a report ready to send. What it was about ends in the same write: it is never lost nor made twice. */
const outbox = (change, also = {}) => navigator.locks.request('outbox', async () => write({ ...also, outbox: change((await read('outbox')).outbox ?? []) }));
const report = (r, also) => outbox((all) => [...all, r], also);

/** Sends the reports that are waiting. If there is no connection, they stay for the next time. */
const deliver = () =>
  navigator.locks.request('deliver', async () => {
    for (const r of (await read('outbox')).outbox ?? []) {
      try {
        await call(`${r.publication ? 'publications' : 'jobs'}/${r.id}/result`, { body: r.result });
      } catch (err) {
        // Juanita answered and does not want it (cancelled, or another browser has it): it is not sent again.
        if (!(err.status >= 400 && err.status < 500) || err.status === 429) throw err;
      }
      await outbox((all) => all.filter((o) => o.id !== r.id));
    }
  });

const DO = {
  async open({ missionId, site, payload }) {
    if (siteOf(payload.url) !== site) return { ok: false, problem: 'refused', detail: 'Esa dirección es de otro sitio' };
    if (site === FACEBOOK_SITE) return readFacebook(missionId, payload);
    const tabId = await tabOf(missionId);
    const why = await afterLoading(tabId, () => chrome.tabs.update(tabId, { url: payload.url }));
    if (why === 'closed') return { ok: false, problem: 'stale', detail: 'Se cerró la pestaña' };
    return { ok: true, page: await look(tabId, site, payload.url) };
  },
  async fill({ missionId, payload }) {
    return inPage(await tabOf(missionId, true), 'fill', payload);
  },
  async press({ id, missionId, site, payload, ...job }) {
    const tabId = await tabOf(missionId, true);
    // From here on, if the worker dies nobody knows whether the button was pressed.
    await write({ running: { job: { id, missionId, site, payload, ...job }, pressing: true } });
    if ((await read('stopped')).stopped) return { ok: false, problem: 'refused', detail: 'Parada de emergencia' };
    let answer;
    try {
      answer = await inPage(tabId, 'press', payload);
    } catch (err) {
      return err.problem === 'stale' ? { ok: false, problem: 'stale', detail: err.message } : { ok: false, problem: 'uncertain', detail: err.message };
    }
    if (!answer.ok) return answer;
    await afterLoading(tabId, async () => {}, 1500);
    try {
      return { ok: true, page: await look(tabId, site, payload.page) };
    } catch {
      return { ok: true, page: null };
    }
  },
};

/** Facebook, only to read. In front, so that the person sees it: in a hidden tab Facebook does not draw it all. */
async function readFacebook(missionId, { url, scroll = 0 }) {
  const { pathname, search } = new URL(url);
  if (privateInFacebook(pathname)) return { ok: false, problem: 'refused', detail: 'Esa parte de Facebook es privada y no la abro' };
  const tabId = await tabOf(missionId);
  const why = await afterLoading(tabId, () => chrome.tabs.update(tabId, { url: new URL(pathname + search, FACEBOOK).href, active: true }));
  if (why === 'closed') return { ok: false, problem: 'stale', detail: 'Se cerró la pestaña' };
  const tab = await chrome.tabs.get(tabId);
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  const now = tab.url ? siteOf(tab.url) : null;
  if (now !== FACEBOOK_SITE) return { ok: true, page: { url, title: '', text: '', elements: [], barrier: now ? 'elsewhere' : 'error', detail: now ?? 'no se pudo abrir' } };
  await helper(tabId);
  const slow = new Promise((_, no) => setTimeout(() => no(new Error('Facebook no responde')), 40_000));
  const r = await Promise.race([chrome.tabs.sendMessage(tabId, { type: 'look', screens: scroll }), slow]);
  if (!r?.page) throw new Error(r?.error ?? 'Facebook no responde');
  return { ok: true, page: r.page };
}

/* ------------------------------ Posts on Facebook ------------------------------ */

/**
 * Takes one publication to the page where it goes and leaves it in the hands of composer.js, which does it
 * inside the page and says how it went. Chrome can stop this worker meanwhile: what is under way is written
 * down, and also the moment right before the button is pressed.
 */
async function publish(p) {
  await write({ publishing: { id: p.id, mode: p.mode, pressing: false, tabId: null }, lastPublication: p.id });
  const cannot = (code, detail) => report({ id: p.id, publication: true, result: { outcome: 'not_done', code, detail } }, { publishing: null }).then(deliver);
  try {
    if ((await read('stopped')).stopped) return await cannot('stopped', 'Lo paraste antes de empezar.');
    if (!(await chrome.permissions.contains({ origins: [`${FACEBOOK}/*`] }))) return await cannot('no_permission', 'Chrome no me deja entrar en Facebook. Abre el panel de Juanita con Facebook delante y pulsa «Dar permiso para Facebook».');
    const tabId = await openPlace(p.destination.url);
    await write({ publishing: { id: p.id, mode: p.mode, pressing: false, tabId } });
    const place = await helper(tabId);
    if (place.code !== 'ok') return await cannot(place.code, place.reason);
    for (const [i, photo] of p.photos.entries()) {
      const { ok } = await chrome.tabs.sendMessage(tabId, { type: 'composer:photo', id: p.id, i, ...(await download(photo)) });
      if (!ok) throw new Error('La página no aceptó una foto');
    }
    const { started } = await chrome.tabs.sendMessage(tabId, { type: 'composer:start', id: p.id, text: p.text, mode: p.mode, photos: p.photos.length, place: p.destination.type });
    if (!started) await cannot('busy', 'Esa página todavía está con otra publicación.');
  } catch (err) {
    // Nothing is pressed before "start" answers.
    const { publishing } = await read('publishing');
    if (publishing?.id === p.id && !publishing.pressing) await cannot('error', err.problem ? err.message : `No pude abrir Facebook: ${err.message}`);
  }
}

/** In front, so that the person sees it being written. Facebook does not draw everything in a hidden tab. */
async function openPlace(url) {
  const to = new URL(new URL(url).pathname, FACEBOOK).href;
  const same = (t) => t.url && t.url.split(/[?#]/)[0].replace(/\/$/, '') === to.replace(/\/$/, '');
  const [known] = (await chrome.tabs.query({ url: `${FACEBOOK}/*` })).filter(same);
  // A page that is already open is not loaded again: it may have a post that the person left half written.
  const tab = known ? await chrome.tabs.update(known.id, { active: true }) : await chrome.tabs.create({ url: to, active: true });
  await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  if (!(await settled(tab.id))) throw Object.assign(new Error('Se cerró la pestaña de Facebook. No se publicó nada.'), { problem: 'closed' });
  return tab.id;
}

/** Waits until a tab has its page. If it takes too long it goes on with what there is. */
async function settled(tabId) {
  const end = Date.now() + LOAD_MS;
  for (;;) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return false;
    if ((tab.status === 'complete' && !tab.pendingUrl) || Date.now() > end) return true;
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

/** Photos go to the page as text, because Chrome does not pass files between its parts. */
async function download({ name, url }) {
  const res = await fetch(await address(url), { credentials: 'omit', signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error('no me llegó una foto');
  const type = res.headers.get('content-type').split(';')[0];
  const bytes = new Uint8Array(await res.arrayBuffer());
  let data = '';
  for (let i = 0; i < bytes.length; i += 0x8000) data += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name: `${name}.${type.split('/')[1].replace('jpeg', 'jpg')}`, mime: type, data: btoa(data) };
}

/** composer.js asks before each part. "No" when everything was stopped or it is not the one under way. */
async function stage({ id, stage: name }, tabId) {
  const { publishing, stopped } = await read('publishing', 'stopped');
  if (stopped || publishing?.id !== id || publishing.tabId !== tabId) return { go: false };
  if (name === 'pressing') await write({ publishing: { ...publishing, pressing: true } });
  return { go: true };
}

/** How it ended. Also, later, that the person published what was left ready. */
async function composed({ id, result }, tabId) {
  const { publishing, lastPublication } = await read('publishing', 'lastPublication');
  const mine = publishing?.id === id && publishing.tabId === tabId;
  if (!mine && !(lastPublication === id && ['published', 'sent'].includes(result.outcome))) return;
  await report({ id, publication: true, result }, mine ? { publishing: null } : {});
  void deliver().catch(trouble).then(work);
}

/** The page was closed or changed, or its message got lost. Whether it had pressed decides what is said. */
async function recoverPublication() {
  const { publishing: p } = await read('publishing');
  if (!p) return;
  const state = p.tabId === null ? null : await chrome.tabs.sendMessage(p.tabId, { type: 'composer:state', id: p.id }).catch(() => null);
  if (state?.working && !state.result) return;
  const cut = p.pressing
    ? { outcome: 'uncertain', code: 'cut', detail: 'La página de Facebook se cerró justo al publicar.' }
    : { outcome: 'not_done', code: 'cut', detail: 'La página de Facebook se cerró mientras lo preparaba. No se publicó nada.' };
  if ((await read('publishing')).publishing?.id !== p.id) return; // it ended meanwhile
  await report({ id: p.id, publication: true, result: state?.result ?? cut }, { publishing: null });
}
chrome.tabs.onRemoved.addListener((id) => void read('publishing').then(({ publishing }) => publishing?.tabId === id && work()));

/* ------------------------------ Tabs ------------------------------ */

const tabs = async () => (await chrome.storage.session.get('tabs')).tabs ?? {};

/** Each mission has its own tab, opened behind so as not to disturb. */
async function tabOf(missionId, mustExist = false) {
  const known = (await tabs())[missionId];
  if (known !== undefined && (await chrome.tabs.get(known).catch(() => null))) return known;
  if (mustExist) throw Object.assign(new Error('Se cerró la pestaña donde estaba trabajando'), { problem: 'stale' });
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  await settled(tab.id); // or the end of this empty page would be taken for the end of the next one
  await chrome.storage.session.set({ tabs: { ...(await tabs()), [missionId]: tab.id } });
  return tab.id;
}

/** The person wants to see it: to sign in, or to do by hand what Juanita does not do. */
async function showPage(missionId, url) {
  const known = (await tabs())[missionId];
  const tab = known === undefined ? null : await chrome.tabs.get(known).catch(() => null);
  if (!tab) return void (await chrome.tabs.create({ url }));
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

/** Closes the ones of missions that are over, unless the person is looking at them. */
async function closeTabs(open) {
  const mine = await tabs();
  const over = Object.entries(mine).filter(([mission]) => !open.includes(mission));
  if (!over.length) return;
  for (const [mission, id] of over) {
    const tab = await chrome.tabs.get(id).catch(() => null);
    if (tab && !tab.active) await chrome.tabs.remove(id).catch(() => undefined);
    delete mine[mission];
  }
  await chrome.storage.session.set({ tabs: mine });
}

/** Does something and waits until the page has loaded. With `quiet`, only if it starts to load in that time. */
function afterLoading(tabId, start, quiet) {
  return new Promise((resolve, reject) => {
    let timer = setTimeout(() => finish('timeout'), quiet ?? LOAD_MS);
    const changed = (id, c) => {
      if (id !== tabId) return;
      if (c.status === 'complete') finish('complete');
      if (c.status === 'loading' && quiet) {
        clearTimeout(timer);
        timer = setTimeout(() => finish('timeout'), LOAD_MS);
      }
    };
    const removed = (id) => id === tabId && finish('closed');
    const finish = (why) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(changed);
      chrome.tabs.onRemoved.removeListener(removed);
      resolve(why);
    };
    chrome.tabs.onUpdated.addListener(changed);
    chrome.tabs.onRemoved.addListener(removed);
    start().catch((err) => {
      finish('error');
      reject(err);
    });
  });
}

/** Runs one of the functions of page.js in the page. */
async function inPage(tabId, name, input) {
  const where = { target: { tabId } };
  if (name === 'look') await chrome.scripting.executeScript({ ...where, files: ['page.js'] });
  const slow = new Promise((_, no) => setTimeout(() => no(new Error('La página no responde')), 40_000));
  const [r] = await Promise.race([chrome.scripting.executeScript({ ...where, args: [name, input ?? null], func: (n, i) => globalThis.juanita?.[n](i) ?? null }), slow]);
  if (!r?.result) throw Object.assign(new Error('La página se volvió a cargar'), { problem: 'stale' });
  return r.result;
}

/** What the page says. If it went to a place without permission, only that. */
async function look(tabId, site, url) {
  const nothing = { url, title: '', text: '', elements: [] };
  const tab = await chrome.tabs.get(tabId);
  const now = tab.url ? siteOf(tab.url) : null;
  if (now && now !== site) return { ...nothing, url: tab.url, barrier: 'elsewhere', detail: now };
  try {
    return await inPage(tabId, 'look');
  } catch (err) {
    if (/error page|showing error/i.test(err.message)) return { ...nothing, barrier: 'error', detail: 'no se pudo abrir' };
    if (/cannot access|permission/i.test(err.message)) return { ...nothing, barrier: 'elsewhere', detail: '' };
    throw err;
  }
}

/* ------------------------------ Telling the person ------------------------------ */

/** Each thing once. Chrome shows it even with the panel closed. */
async function notifyAsks(asks) {
  const { asked = [] } = await read('asked');
  for (const a of asks) {
    if (asked.includes(a.id)) continue;
    await chrome.notifications.create(`mission:${a.missionId}`, { type: 'basic', iconUrl: 'icon.png', title: a.title, message: a.body });
  }
  const ids = asks.map((a) => a.id);
  if (ids.join() !== asked.join()) await write({ asked: ids });
}
chrome.notifications.onClicked.addListener(async (id) => {
  await chrome.notifications.clear(id);
  await chrome.tabs.create({ url: `${await server()}/#/control/${id.split(':')[1] ?? ''}` });
});

async function badge({ asks = 0, paused, stopped, off }) {
  const [text, color, title] = stopped ? ['■', '#b91c1c', 'Juanita: todo parado'] : off ? ['!', '#b45309', 'Juanita: sin conexión'] : paused ? ['II', '#475569', 'Juanita: este navegador está en pausa'] : asks ? [String(asks), '#4f46e5', `Juanita: ${asks} ${asks === 1 ? 'cosa te espera' : 'cosas te esperan'}`] : ['', '#4f46e5', 'Abrir Juanita'];
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setTitle({ title });
}
