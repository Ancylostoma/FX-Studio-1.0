/**
 * The extension's worker. Chrome starts it when something happens and stops it soon after, so it keeps
 * nothing in memory that matters: what it is doing is written down before it does it, and the next time
 * it wakes up it goes on from there. Juanita's server decides what to do; this only does it.
 *
 * It wakes up every 30 seconds to say that the browser is there and to ask for work. While a mission is
 * using the browser it asks again right after each step, for ten minutes at most.
 *
 * It does several things at once, but only one in each site: a message of WhatsApp goes out while Facebook is being
 * read, and two orders for Facebook take turns.
 */
import { address, call, chatsInFacebook, chromeAllows, Disconnected, FACEBOOK_SITE, handsOff, HOME, pair, privateInFacebook, read, siteOf, tellStop, VERSION, WHATSAPP_SITE, write } from './api.js';
import { FACEBOOK, helper } from './front.js';
import { ALONE, askedForRoom, callAttention, giveRoomBack, inSight, onTop, release, seen, settled, showHerWindow, showPage, tabOf, tabs, yieldChats } from './tabs.js';

const REVOLICO = 'https://www.revolico.com/';
const WHATSAPP = 'https://web.whatsapp.com';
const LOOP_MS = 10 * 60_000;
const LOAD_MS = 25_000;
/** How long it waits for somebody to uncover its window before it reads what there is, and says so. */
const PATIENT_MS = 2 * 60_000;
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
  if (c.stopped?.newValue) for (const { missionId } of lanes.values()) void quiet(missionId);
  if (!('paused' in c)) return;
  waiting?.abort();
  void work();
});
chrome.tabs.onUpdated.addListener((id, { url }) => url && siteOf(url) === WHATSAPP_SITE && void yieldChats(id));
chrome.windows.onFocusChanged.addListener((id) => id !== chrome.windows.WINDOW_ID_NONE && void giveRoomBack());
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
    ...(sender.id === chrome.runtime.id && sender.tab && { 'sign:stop': () => stopHere(sender.tab.id), 'sign:seen': async () => void nudge() }),
    ...(fromPanel && {
      work: async () => void work(),
      show: () => showPage(msg.missionId, msg.url),
      room: () => askedForRoom().then(nudge),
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
/** What it is doing now: site → which one it is, and when it ends. It goes away with the worker; what has to outlive it
 * is in `running` and in `publishing`. */
const lanes = new Map();
/** Something changed here that Juanita does not know: it asks again now. */
function nudge() {
  waiting?.abort();
  void work();
}
function take(site, { id, missionId }, doing) {
  const done = doing()
    .catch(trouble)
    .finally(() => {
      lanes.delete(site);
      nudge();
    });
  lanes.set(site, { id, missionId: missionId ?? ALONE, done });
  return done;
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** What Juanita said last about what is under way. She answers at once if it is not that any more. */
let state;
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
    if (!lanes.has(FACEBOOK_SITE)) await recoverPublication();
    await deliver();
    // In one read: a job goes from `running` to the outbox in one write, so it is always in one of the two.
    const { paused = false, stopped = false, publishing, lastPublication, running, outbox: ended = [] } = await read('paused', 'stopped', 'publishing', 'lastPublication', 'running', 'outbox');
    const holding = [...Object.values(bySite(running)).map(({ job }) => job.id), ...ended.filter((r) => !r.publication).map((r) => r.id)];
    const busy = [...new Set([...lanes.keys(), ...(await covered())])];
    const { origins = [] } = await chrome.permissions.getAll();
    const asked = Date.now();
    const site = await currentSite();
    waiting = new AbortController();
    const body = { version: VERSION, paused, origins, site, holding, busy, lastPublication, publishes: !publishing && !lanes.has(FACEBOOK_SITE), wait: (more || lanes.size) && !stopped ? 20 : 0, state };
    const r = await call('work', { signal: waiting.signal, body }).catch((err) => {
      if (!waiting.signal.aborted) throw err;
    });
    waiting = null;
    if (!r) {
      more = true; // something ended, or the person paused this browser: it asks again
      continue;
    }
    // If STOP was pressed while Juanita was answering, what the person pressed is newer than the answer.
    if (((await read('stopChangedAt')).stopChangedAt ?? 0) < asked) await write({ stopped: r.stopped });
    state = r.state;
    await write({ seenAt: Date.now(), trouble: null });
    await notifyAsks(r.asks);
    await badge({ asks: r.asks.length, paused, stopped: r.stopped });
    if (!r.stopped) await drop(r.missions);
    await signs(r);
    await release({ missions: [...r.missions, ...[...lanes.values()].map((l) => l.missionId)] });
    await giveRoomBack(!lanes.size && !r.job && !r.publication && !(r.doing ?? []).some((d) => !d.waits));
    await covered(); // what was covered and is over is forgotten
    // What it is going to do is written down before it asks for anything else.
    if (r.publication) {
      await write({ publishing: { id: r.publication.id, mode: r.publication.mode, pressing: false, tabId: null }, lastPublication: r.publication.id });
      take(FACEBOOK_SITE, r.publication, () => publish(r.publication));
    }
    if (r.job) {
      await hold(r.job.site, { job: r.job, pressing: false });
      if (!cancelling.has(r.job.missionId)) await halt(r.job.missionId, false); // it failed before, and they want it again
      const done = take(r.job.site, r.job, () => run(r.job));
      await Promise.race([done, pause(1200)]); // most things are quick, and then one question is enough
    }
    // Stopped or in pause it is answered at once, always the same.
    if ((r.stopped || paused) && lanes.size) await Promise.race([...lanes.values()].map((l) => l.done));
    more = r.more;
  } while ((more || lanes.size) && Date.now() < until);
}

/* Her window may be covered by another one, and then the page does not draw itself. It waits a little for the person to
 * let it show; if they do not, it reads what there is and says so. */
const coveredKey = (site) => `covered:${site}`;
/** The sites that nobody can see yet, and it is still worth waiting for. */
async function covered() {
  const out = [];
  for (const site of [FACEBOOK_SITE, WHATSAPP_SITE]) {
    const { [coveredKey(site)]: c } = await chrome.storage.session.get(coveredKey(site));
    if (!c) continue;
    if (!Object.values(await tabs()).includes(c.tabId) || (await seen(c.tabId))) await uncovered(site);
    else if (Date.now() - c.since < PATIENT_MS) out.push(site);
  }
  return out;
}
async function uncovered(site) {
  if (!(await chrome.storage.session.get(coveredKey(site)))[coveredKey(site)]) return;
  await chrome.storage.session.remove(coveredKey(site));
  await chrome.notifications.clear('covered');
}
/** Leaves the page where it is drawn. `blind`: it is not, and there is nothing else to wait for. */
async function light(tabId, site) {
  if (await inSight(tabId)) {
    await uncovered(site);
    return { blind: false };
  }
  const { [coveredKey(site)]: c } = await chrome.storage.session.get(coveredKey(site));
  const since = c?.since ?? Date.now();
  await chrome.storage.session.set({ [coveredKey(site)]: { since, tabId } });
  const blind = Date.now() - since >= PATIENT_MS || (await chrome.idle.queryState(60)) === 'locked';
  if (!c && !blind) {
    await callAttention(tabId);
    await chrome.notifications.create('covered', { type: 'basic', iconUrl: 'icon.png', title: 'Mi ventana está tapada', message: 'Así la página no se dibuja y no puedo leerla. Déjala asomar un poco, o pulsa aquí para verla. Si no, en dos minutos sigo con lo que haya.' });
  }
  return { blind, why: !blind && COVERED };
}
const COVERED = { ok: false, problem: 'covered', detail: 'Mi ventana está tapada' };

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
  let result = await perform(job);
  // They closed her window, or took it to another page. Nothing was pressed: it opens it again, once.
  if (result.problem === 'stale' && !['fill', 'press'].includes(job.kind) && !(await halted(job.missionId))) result = await perform(job);
  await finish(job, result);
  await deliver();
}

async function perform(job) {
  try {
    if (!(await allowed(job.site, job.kind))) return { ok: false, problem: 'no_permission', detail: `Chrome no deja entrar en ${job.site}` };
    if ((await read('stopped')).stopped) return { ok: false, problem: 'refused', detail: 'Parada de emergencia' };
    return await DO[job.kind](job);
  } catch (err) {
    return { ok: false, problem: err.problem ?? 'error', detail: err.message };
  }
}
/** WhatsApp has its own jobs, and they are of no use in any other site. */
const IN_WHATSAPP = ['chats', 'message', 'status', 'tidy'];
const allowed = async (site, kind) => (site === WHATSAPP_SITE) === IN_WHATSAPP.includes(kind) && (site === WHATSAPP_SITE || !handsOff(site, kind === 'open' ? 'read' : 'execute')) && (await chromeAllows(site));

/** Before 1.10 there was only one. */
const bySite = (running) => (running?.job ? { [running.job.site]: running } : (running ?? {}));
/** What was under way when Chrome closed or stopped the worker. Opening and writing are done again. A button is not,
 * nor a message: nobody knows whether it was pressed. */
async function recover() {
  for (const { job, pressing } of Object.values(bySite((await read('running')).running))) {
    if (lanes.has(job.site)) continue;
    if (pressing) await finish(job, { ok: false, problem: 'uncertain', detail: 'El navegador se cerró justo al pulsar' });
    else take(job.site, job, () => run(job));
  }
}

/** What is under way and the reports that are waiting change one at a time, and what one is about ends in the same write
 * that leaves its report ready: it is never lost nor made twice. */
const change = (how) => navigator.locks.request('outbox', async () => write(await how(await read('running', 'outbox'))));
const hold = (site, now) => change(({ running }) => ({ running: { ...bySite(running), [site]: now } }));
const report = (r, also) => change(({ outbox = [] }) => ({ ...also, outbox: [...outbox, r] }));
const finish = (job, result) =>
  change(({ running, outbox = [] }) => {
    const { [job.site]: _, ...others } = bySite(running);
    return { running: others, outbox: [...outbox, { id: job.id, result }] };
  });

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
      await change(({ outbox = [] }) => ({ outbox: outbox.filter((o) => o.id !== r.id) }));
    }
  });

const DO = {
  async open({ missionId, site, payload, words }) {
    if (siteOf(payload.url) !== site) return { ok: false, problem: 'refused', detail: 'Esa dirección es de otro sitio' };
    if (site === FACEBOOK_SITE) return readFacebook(missionId, payload, words);
    const tabId = await tabOf(missionId, site);
    await sign(tabId, working(words));
    const why = await afterLoading(tabId, () => chrome.tabs.update(tabId, { url: payload.url }));
    if (why === 'closed') return { ok: false, problem: 'stale', detail: 'Se cerró la pestaña' };
    await sign(tabId);
    return { ok: true, page: await look(tabId, site, payload.url) };
  },
  async fill({ missionId, site, payload, words }) {
    const tabId = await tabOf(missionId, site, true);
    await sign(tabId, working(words));
    return inPage(tabId, 'fill', payload);
  },
  async press({ id, missionId, site, payload, words, ...job }) {
    const tabId = await tabOf(missionId, site, true);
    await sign(tabId, working(words));
    // From here on, if the worker dies nobody knows whether the button was pressed.
    await hold(site, { job: { id, missionId, site, payload, ...job }, pressing: true });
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

/* ------------------------------ WhatsApp ------------------------------ */

const inChats = async (tabId, name, ...args) => {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, args: [name, args], func: (n, a) => globalThis.juanitaWhatsapp?.[n](...a) });
  if (!r?.result) throw Object.assign(new Error('WhatsApp se volvió a cargar'), { problem: 'stale' });
  return r.result;
};

/** Leaves WhatsApp ready where it can be seen, because that is how it draws it all, with the chat open if one was asked for.
 * Returns the tab and the title of the chat, or why it could not be. */
async function enterWhatsapp({ missionId, words, payload: { open, phone } }, careful) {
  if (phone && !/^\d{8,15}$/.test(phone)) return { why: { ok: false, problem: 'refused', detail: 'Ese número no es válido' } };
  const tabId = await tabOf(missionId, WHATSAPP_SITE);
  await onTop(tabId);
  await sign(tabId, working(words));
  const tab = await chrome.tabs.get(tabId);
  const there = tab.url && siteOf(tab.url) === WHATSAPP_SITE;
  // Without a number it is not loaded again: what the person has there stays as it is.
  const go = phone ? () => chrome.tabs.update(tabId, { url: `${WHATSAPP}/send?phone=${phone}` }) : !there ? () => chrome.tabs.update(tabId, { url: `${WHATSAPP}/` }) : tab.discarded ? () => chrome.tabs.reload(tabId) : null;
  if (go && (await afterLoading(tabId, go)) === 'closed') return { why: { ok: false, problem: 'stale', detail: 'Se cerró la pestaña de WhatsApp' } };
  const { why } = await light(tabId, WHATSAPP_SITE);
  if (why) return { why };
  await sign(tabId);
  await chrome.scripting.executeScript({ target: { tabId }, func: () => void (globalThis.juanitaStopped = false) });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['whatsapp.js'] });
  let r = await inChats(tabId, 'ready');
  if (r.ok && phone) r = await inChats(tabId, 'openedByNumber', phone);
  if (r.ok && open) r = await inChats(tabId, 'open', open, careful);
  return r.ok ? { tabId, name: open ?? r.title } : { why: r };
}
/** They pressed STOP, or «Parar» in the sign, while it was at it. */
const halted = async (missionId) => (await read('stopped')).stopped || ((await chrome.storage.session.get('halted')).halted ?? []).includes(missionId);
/** This order is over: nothing else of it is done here. */
async function halt(missionId, over = true) {
  await navigator.locks.request('halted', async () => {
    const { halted = [] } = await chrome.storage.session.get('halted');
    await chrome.storage.session.set({ halted: [...halted.filter((m) => m !== missionId), ...(over ? [missionId] : [])].slice(-50) });
  });
  if (over) await quiet(missionId);
}
/** What is reading in the page of a mission stops now. */
async function quiet(missionId) {
  const tabId = (await tabs())[missionId];
  if (tabId !== undefined) await chrome.scripting.executeScript({ target: { tabId }, func: () => void (globalThis.juanitaStopped = true) }).catch(() => undefined);
}
/** An order that was cancelled from another place, like the phone, or all of them: what it is doing for it ends too. */
async function drop(missions) {
  for (const { missionId } of lanes.values()) if (missionId !== ALONE && !missions.includes(missionId)) await halt(missionId);
}
const HALTED = { ok: false, problem: 'refused', detail: 'Lo paraste' };

Object.assign(DO, {
  /** Looking: the list, what its search finds, or one chat. */
  async chats(job) {
    const { payload } = job;
    const { tabId, why } = await enterWhatsapp(job, false);
    if (why) return why;
    if (payload.open || payload.phone) return inChats(tabId, 'read');
    return inChats(tabId, ...(payload.find ? ['find', payload.find] : ['list']));
  },
  /** One message to one chat. Until it is written and checked nothing is sent. */
  async message(job) {
    const { id, missionId, site, payload } = job;
    const { text, photos = [] } = payload;
    const files = [];
    for (const p of photos) files.push(await download(p));
    const { tabId, name, why } = await enterWhatsapp(job, true);
    if (why) return why;
    const ready = await inChats(tabId, 'write', { name, text, photos: files });
    if (!ready.ok) return ready;
    if (await halted(missionId)) return HALTED;
    // From here on, if the worker dies nobody knows whether it went out.
    await hold(site, { job: { id, missionId, site, kind: 'message' }, pressing: true });
    try {
      return await inChats(tabId, 'send', { name, text, photos: files.length });
    } catch (err) {
      return { ok: false, problem: 'uncertain', detail: err.message };
    }
  },
  /** One status, with the text, the photos or both. The same care as with a message. */
  async status(job) {
    const { id, missionId, site, payload } = job;
    const { text, photos = [] } = payload;
    const files = [];
    for (const p of photos) files.push(await download(p));
    const { tabId, why } = await enterWhatsapp({ ...job, payload: {} }, true);
    if (why) return why;
    const ready = await inChats(tabId, 'writeStatus', { text, photos: files });
    if (!ready.ok) return ready;
    if (await halted(missionId)) {
      await inChats(tabId, 'leaveStatus').catch(() => undefined);
      return HALTED;
    }
    await hold(site, { job: { id, missionId, site, kind: 'status' }, pressing: true });
    try {
      return await inChats(tabId, 'sendStatus', { text, photos: files.length });
    } catch (err) {
      return { ok: false, problem: 'uncertain', detail: err.message };
    }
  },
  /** Archiving, pinning, muting or marking one. */
  async tidy(job) {
    const { payload } = job;
    const { tabId, why } = await enterWhatsapp({ ...job, payload: {} }, false);
    return why ?? inChats(tabId, 'tidy', payload.open, payload.action);
  },
});

/** Facebook, only to read, in her own window. */
async function readFacebook(missionId, { url, scroll = 0, seconds = 30, messages }, words) {
  const { pathname, search } = new URL(url);
  if (messages ? !chatsInFacebook(pathname) : privateInFacebook(pathname)) return { ok: false, problem: 'refused', detail: 'Esa parte de Facebook es privada y no la abro' };
  const tabId = await tabOf(missionId, FACEBOOK_SITE);
  await onTop(tabId);
  await sign(tabId, working(words));
  const why = await afterLoading(tabId, () => chrome.tabs.update(tabId, { url: new URL(pathname + search, FACEBOOK).href }));
  if (why === 'closed') return { ok: false, problem: 'stale', detail: 'Se cerró la pestaña' };
  const lit = await light(tabId, FACEBOOK_SITE);
  if (lit.why) return lit.why;
  const tab = await chrome.tabs.get(tabId);
  const now = tab.url ? siteOf(tab.url) : null;
  if (now !== FACEBOOK_SITE) return { ok: true, page: { url, title: '', text: '', elements: [], barrier: now ? 'elsewhere' : 'error', detail: now ?? 'no se pudo abrir' } };
  await sign(tabId);
  await helper(tabId);
  const slow = new Promise((_, no) => setTimeout(() => no(new Error('Facebook no responde')), (seconds + 40) * 1000));
  const reading = messages ? chats(tabId, pathname, scroll, seconds, lit.blind) : chrome.tabs.sendMessage(tabId, { type: 'look', screens: scroll, seconds, blind: lit.blind });
  // The page went away while it was being read: they closed it, or took it to another place.
  const gone = () => Promise.reject(Object.assign(new Error('Se cerró la pestaña'), { problem: 'stale' }));
  const r = await Promise.race([reading.catch(gone), slow]);
  if (r?.covered) return COVERED;
  if (!r?.page) throw new Error(r?.error ?? 'Facebook no responde');
  return { ok: true, page: { ...r.page, ...(lit.blind && { partial: true }) } };
}

/** What reads the chats is put in the page only now, and it is not in any other. */
async function chats(tabId, path, screens, seconds, blind) {
  const target = { tabId };
  await chrome.scripting.executeScript({ target, files: ['messages.js'] });
  const [r] = await chrome.scripting.executeScript({ target, args: [path, screens, seconds, blind], func: (...a) => globalThis.juanitaMessages(...a) });
  return r?.result?.covered ? r.result : { page: r?.result };
}

/* ------------------------------ Posts on Facebook ------------------------------ */

/**
 * Takes one publication to the page where it goes and leaves it in the hands of composer.js, which does it
 * inside the page and says how it went. Chrome can stop this worker meanwhile: what is under way is written
 * down, and also the moment right before the button is pressed.
 */
async function publish(p) {
  const cannot = (code, detail) => report({ id: p.id, publication: true, result: { outcome: 'not_done', code, detail } }, { publishing: null }).then(deliver);
  try {
    if ((await read('stopped')).stopped) return await cannot('stopped', 'Lo paraste antes de empezar.');
    if (!(await chrome.permissions.contains({ origins: [`${FACEBOOK}/*`] }))) return await cannot('no_permission', 'Chrome no me deja entrar en Facebook. Abre el panel de Juanita con Facebook delante y pulsa «Dar permiso para Facebook».');
    const tabId = await openPlace(p.destination.url, p.missionId ?? ALONE, p.mode);
    await write({ publishing: { id: p.id, mode: p.mode, pressing: false, tabId } });
    await sign(tabId, working(`Abriendo ${p.destination.name ?? 'Facebook'}`));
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

/** The page that the person already has open for it, or her own window. In front only when they have to press something
 * there, or when nobody could see it being written. */
async function openPlace(url, missionId, mode) {
  const to = new URL(new URL(url).pathname, FACEBOOK).href;
  const same = (t) => t.url && t.url.split(/[?#]/)[0].replace(/\/$/, '') === to.replace(/\/$/, '');
  // A page that is already open is not loaded again: it may have a post that the person left half written.
  const [open] = missionId === ALONE ? (await chrome.tabs.query({ url: `${FACEBOOK}/*` })).filter(same) : [];
  const tabId = await tabOf(missionId, FACEBOOK_SITE, false, open?.id);
  const closed = () => Promise.reject(Object.assign(new Error('Se cerró la pestaña de Facebook. No se publicó nada.'), { problem: 'closed' }));
  if (!open) await onTop(tabId).catch(closed);
  if (!same(await chrome.tabs.get(tabId).catch(closed))) await afterLoading(tabId, () => chrome.tabs.update(tabId, { url: to }));
  if (!(await settled(tabId))) return closed();
  if (open || mode === 'prepare' || !(await inSight(tabId))) {
    const tab = await chrome.tabs.update(tabId, { active: true }).catch(closed);
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
  }
  return tabId;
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
  if (stopped || publishing?.id !== id || publishing.tabId !== tabId || publishing.halt) return { go: false };
  void sign(tabId, working(STAGES[name] ?? 'Publicando'));
  if (name === 'pressing') await write({ publishing: { ...publishing, pressing: true } });
  return { go: true };
}

/** How it ended. Also, later, that the person published what was left ready. */
async function composed({ id, result }, tabId) {
  const { publishing, lastPublication } = await read('publishing', 'lastPublication');
  const mine = publishing?.id === id && publishing.tabId === tabId;
  if (!mine && !(lastPublication === id && ['published', 'sent'].includes(result.outcome))) return;
  await report({ id, publication: true, result }, mine ? { publishing: null } : {});
  // A mission goes on, and says itself what comes next.
  const mission = Object.entries(await tabs()).some(([m, id]) => id === tabId && m !== ALONE);
  void sign(tabId, { state: mission ? 'working' : 'over', words: HOW[result.outcome] ?? 'He terminado.', canStop: mission });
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

/* ------------------------------ The sign at the top of the tab ------------------------------ */

const STAGES = { writing: 'Escribiendo la publicación', photos: 'Poniendo las fotos', pressing: 'Publicando y comprobando que sale' };
const HOW = { published: 'Publicada.', sent: 'Enviada: la tiene que aprobar un administrador del grupo.', prepared: 'Está lista: revísala y pulsa tú «Publicar».', not_done: 'No se publicó. En Juanita te digo por qué.', uncertain: 'No pude comprobar si salió. Míralo tú.' };
const working = (words) => ({ state: 'working', words: words || 'Trabajando', canStop: true });

/** What each tab says. It outlives the worker, but not the browser. */
const said = async () => (await chrome.storage.session.get('signs')).signs ?? {};
/**
 * Puts it, or puts it back after the page changed. It only informs: where Chrome does not let write (an empty page,
 * a site without permission) there is no sign, and the work goes on.
 */
async function sign(tabId, next) {
  try {
    const all = await said();
    const what = next ?? all[tabId];
    if (!what) return;
    if (next) await navigator.locks.request('signs', async () => chrome.storage.session.set({ signs: { ...(await said()), [tabId]: next } }));
    const where = { target: { tabId }, injectImmediately: true };
    await chrome.scripting.executeScript({ ...where, files: ['sign.js'] });
    await chrome.scripting.executeScript({ ...where, args: [what], func: (w) => globalThis.juanitaSign(w) });
  } catch {
    // nothing to do
  }
}

/** Each mission's tab says what the mission is doing, or that it ended. */
async function signs({ doing = [], ended = [] }) {
  const { publishing } = await read('publishing');
  const all = await said();
  for (const [mission, tabId] of Object.entries(await tabs())) {
    if (publishing?.tabId === tabId) continue; // it says each part of the publication
    const now = doing.find((d) => d.id === mission);
    const over = ended.find((d) => d.id === mission);
    if (now) await sign(tabId, { state: now.waits ? 'waits' : 'working', words: now.words, canStop: true });
    else if (over && all[tabId]?.state !== 'over') await sign(tabId, { state: 'over', words: over.words });
  }
}

/** The ones that Juanita is being told about now. */
const cancelling = new Set();
/** «Parar» in the sign: this one stops here, and the others go on. */
async function stopHere(tabId) {
  const { publishing } = await read('publishing');
  if (publishing?.tabId === tabId) await write({ publishing: { ...publishing, halt: true } });
  const mission = Object.entries(await tabs()).find(([m, id]) => id === tabId && m !== ALONE)?.[0];
  if (mission) {
    cancelling.add(mission);
    await halt(mission);
    await call(`control/missions/${mission}/cancel`, { body: {} }).finally(() => cancelling.delete(mission)).catch((err) => {
      if (err.status === 409) return; // it had already ended
      void halt(mission, false); // Juanita does not know, so it goes on, and the sign says it
      throw err;
    });
  }
  void work();
}

/* ------------------------------ In the page ------------------------------ */

/** Does something and waits until the page has loaded. With `quiet`, only if it starts to load in that time. */
function afterLoading(tabId, start, quiet) {
  return new Promise((resolve, reject) => {
    let timer = setTimeout(() => finish('timeout'), quiet ?? LOAD_MS);
    const changed = (id, c) => {
      if (id !== tabId) return;
      if (c.status === 'complete') finish('complete');
      else if (c.status === 'loading') void sign(tabId); // before Facebook has finished drawing itself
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
  if (id === 'covered') {
    await showHerWindow();
    return nudge();
  }
  await chrome.tabs.create({ url: `${await server()}/#/control/${id.split(':')[1] ?? ''}` });
});

async function badge({ asks = 0, paused, stopped, off }) {
  const [text, color, title] = stopped ? ['■', '#b91c1c', 'Juanita: todo parado'] : off ? ['!', '#b45309', 'Juanita: sin conexión'] : paused ? ['II', '#475569', 'Juanita: este navegador está en pausa'] : asks ? [String(asks), '#7c3aed', `Juanita: ${asks} ${asks === 1 ? 'cosa te espera' : 'cosas te esperan'}`] : ['', '#7c3aed', 'Abrir Juanita'];
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setTitle({ title });
}
