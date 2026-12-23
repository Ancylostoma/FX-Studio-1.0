/**
 * The extension's worker. Chrome starts it when something happens and stops it soon after, so it keeps
 * nothing in memory that matters: what it is doing is written down before it does it, and the next time
 * it wakes up it goes on from there. Juanita's server decides what to do; this only does it.
 *
 * It wakes up every 30 seconds to say that the browser is there and to ask for work. While a mission is
 * using the browser it asks again right after each step, for ten minutes at most.
 */
import { call, chromeAllows, Disconnected, handsOff, HOME, pair, read, siteOf, VERSION, write } from './api.js';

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
    }),
    ...(fromPanel && {
      work: async () => void work(),
      show: () => showPage(msg.missionId, msg.url),
    }),
  };
  const job = Object.hasOwn(jobs, msg?.type) && jobs[msg.type];
  if (!job) return;
  job().then(() => respond({ ok: true }), (err) => respond({ ok: false, error: err.message }));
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
    await deliver();
    const { paused = false, stopped = false, last } = await read('paused', 'stopped', 'last');
    const { origins = [] } = await chrome.permissions.getAll();
    const asked = Date.now();
    const site = await currentSite();
    waiting = new AbortController();
    const r = await call('work', { signal: waiting.signal, body: { version: VERSION, paused, origins, site, last, wait: more && !stopped ? 20 : 0 } }).catch((err) => {
      if (!waiting.signal.aborted) throw err;
    });
    if (!r) return; // the person paused this browser meanwhile: it starts over
    // If STOP was pressed while Juanita was answering, what the person pressed is newer than the answer.
    if (((await read('stopChangedAt')).stopChangedAt ?? 0) < asked) await write({ stopped: r.stopped });
    await write({ seenAt: Date.now(), trouble: null });
    await notifyAsks(r.asks);
    await badge({ asks: r.asks.length, paused, stopped: r.stopped });
    await closeTabs(r.missions);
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

/** STOP was pressed without connection: Juanita is told as soon as there is one. */
async function tellStop() {
  if (!(await read('tellStop')).tellStop) return;
  await call('control/stop', { body: {} });
  await write({ tellStop: false });
}

/* ------------------------------ Doing it ------------------------------ */

async function run(job) {
  // Juanita hands again what did not arrive here, so she has to know which was the last one that did.
  await write({ running: { job, pressing: false }, last: job.id });
  const result = await perform(job);
  // Writing both at once: the report is never lost nor made twice.
  const { outbox = [] } = await read('outbox');
  await write({ running: null, outbox: [...outbox, { id: job.id, result }] });
  await deliver();
}

async function perform(job) {
  try {
    if (!(await allowed(job.site))) return { ok: false, problem: 'no_permission', detail: `Chrome no deja entrar en ${job.site}` };
    if ((await read('stopped')).stopped) return { ok: false, problem: 'refused', detail: 'Parada de emergencia' };
    return await DO[job.kind](job);
  } catch (err) {
    return { ok: false, problem: err.problem ?? 'error', detail: err.message };
  }
}
const allowed = async (site) => !handsOff(site) && (await chromeAllows(site));

/** What was under way when Chrome closed or stopped the worker. Opening and writing are done again. A button is not:
 * nobody knows whether it was pressed. */
async function recover() {
  const { running } = await read('running');
  if (!running) return;
  if (!running.pressing) return run(running.job);
  const { outbox = [] } = await read('outbox');
  await write({ running: null, outbox: [...outbox, { id: running.job.id, result: { ok: false, problem: 'uncertain', detail: 'El navegador se cerró justo al pulsar' } }] });
}

/** Sends the reports that are waiting. If there is no connection, they stay for the next time. */
async function deliver() {
  for (const r of (await read('outbox')).outbox ?? []) {
    try {
      await call(`jobs/${r.id}/result`, { body: r.result });
    } catch (err) {
      // Juanita answered and does not want it (cancelled, or another browser has it): it is not sent again.
      if (!(err.status >= 400 && err.status < 500) || err.status === 429) throw err;
    }
    const { outbox = [] } = await read('outbox');
    await write({ outbox: outbox.filter((o) => o.id !== r.id) });
  }
}

const DO = {
  async open({ missionId, site, payload }) {
    if (siteOf(payload.url) !== site) return { ok: false, problem: 'refused', detail: 'Esa dirección es de otro sitio' };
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

/* ------------------------------ Tabs ------------------------------ */

const tabs = async () => (await chrome.storage.session.get('tabs')).tabs ?? {};

/** Each mission has its own tab, opened behind so as not to disturb. */
async function tabOf(missionId, mustExist = false) {
  const known = (await tabs())[missionId];
  if (known !== undefined && (await chrome.tabs.get(known).catch(() => null))) return known;
  if (mustExist) throw Object.assign(new Error('Se cerró la pestaña donde estaba trabajando'), { problem: 'stale' });
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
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
