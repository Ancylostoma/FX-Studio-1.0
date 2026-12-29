/**
 * Where Juanita works: a window of her own, that opens behind the person's. She does not take their tab, their page of
 * Facebook nor the keyboard from them, so they can go on with something else, also in Chrome. One order after another,
 * Facebook is done in the same tab of hers; a site where forms are filled in gets another one for each mission.
 *
 * WhatsApp works in one tab only, so there it is always the person's, if they have it open. If they are not looking at
 * it, it goes to a window of hers while she is at it, as it is, and then back to its place. Two windows, because
 * Facebook and WhatsApp may be under way at the same time.
 *
 * Chrome stops drawing a page when its window is covered whole; if only a part is seen, it draws all of it. So hers
 * shows at the edge of the screen, and if the person's covers everything that one is made a little narrower, until
 * she ends. She never says that a page is seen when it is not.
 *
 * While she is at it, the tab is in a group of Chrome with her name, next to its title. It goes away when she ends.
 */
import { FACEBOOK_SITE, read, siteOf, WHATSAPP_SITE } from './api.js';

const NAME = 'Juanita';
const LOAD_MS = 25_000;
/** What is seen of her window next to the person's, in pixels. */
const STRIP = 110;
/** Who has the tab when a publication does not belong to any mission. */
export const ALONE = 'publication';

const session = async (key, empty) => (await chrome.storage.session.get(key))[key] ?? empty;
/** Two things at once must not open two windows, nor forget what the other wrote down. */
const inTurn = (fn) => navigator.locks.request('tabs', fn);
/** Mission → tab. It outlives the worker, but not the browser. */
export const tabs = () => session('tabs', {});
/** The ones that she opened. The others are the person's, and are never closed. */
const hers = () => session('hers', []);
const there = (id) => (id === undefined ? null : chrome.tabs.get(id).catch(() => null));

async function give(missionId, tabId) {
  const others = Object.entries(await tabs()).filter(([, id]) => id !== tabId);
  await chrome.storage.session.set({ tabs: { ...Object.fromEntries(others), [missionId]: tabId } });
  await label(tabId);
  return tabId;
}

/** Whether going to another page would lose something: a text half written, a post that waits for the person, or
 * their sign-in. */
async function busy(tab) {
  if ((await read('publishing')).publishing?.tabId === tab.id) return true;
  if (tab.status === 'unloaded' || tab.discarded) return false;
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => [...document.querySelectorAll('[contenteditable="true"], textarea, input[type="password"]')].some((b) => b.getClientRects().length && (b.value ?? b.innerText).trim()),
    });
    return r.result;
  } catch (err) {
    // A page that did not open has nothing to lose. In the rest it cannot be known.
    return !/error page|showing error/i.test(err.message);
  }
}

const inWhatsapp = (tab) => Boolean(tab.url) && siteOf(tab.url) === WHATSAPP_SITE;

/** A tab of the same site that can be used: hers, and on WhatsApp the one that is open, whoever opened it. */
async function free(site) {
  const [mine, open, taken] = await Promise.all([hers(), chrome.tabs.query({}), tabs()]);
  if (site === WHATSAPP_SITE) {
    const chats = open.filter((t) => inWhatsapp(t) && !t.incognito);
    return (chats.find((t) => !mine.includes(t.id)) ?? chats[0])?.id ?? null;
  }
  const inUse = Object.values(taken);
  for (const t of open) if (t.url && siteOf(t.url) === site && mine.includes(t.id) && (site === FACEBOOK_SITE || !inUse.includes(t.id)) && !(await busy(t))) return t.id;
  return null;
}

/**
 * The tab of a mission. On Facebook the missions share one, because each page is opened and read at once. Where forms
 * are filled in, it is only for that mission until it ends. `open`: one that has to be this one.
 */
export const tabOf = (missionId, site, mustExist = false, open) =>
  inTurn(async () => {
    if (open !== undefined) return give(missionId, open);
    let known = await there((await tabs())[missionId]);
    // The tab of WhatsApp is not taken to other places, nor the one of another place to WhatsApp.
    if (known && known.url !== 'about:blank' && inWhatsapp(known) !== (site === WHATSAPP_SITE)) {
      await leave(known);
      known = null;
    }
    if (known && (mustExist || site !== FACEBOOK_SITE || !(await busy(known)))) return give(missionId, known.id);
    if (mustExist) throw Object.assign(new Error('Se cerró la pestaña donde estaba trabajando'), { problem: 'stale' });
    const other = await free(site);
    if (other !== null) return give(missionId, other);
    const id = await inHerWindow(kindOf(site));
    await settled(id); // or the end of this empty page would be taken for the end of the next one
    await chrome.storage.session.set({ hers: [...(await hers()), id] });
    return give(missionId, id);
  });

/* ------------------------------ Her windows ------------------------------ */

const kindOf = (site) => (site === WHATSAPP_SITE ? 'chats' : 'main');
const herWindows = () => session('windows', {});
const isHers = async (windowId) => Object.values(await herWindows()).includes(windowId);

/** The part of the screen that can be used, where the person's window is. */
async function screen() {
  const [all, front] = await Promise.all([chrome.system.display.getInfo(), chrome.windows.getLastFocused().catch(() => null)]);
  const [x, y] = [(front?.left ?? 0) + (front?.width ?? 0) / 2, (front?.top ?? 0) + (front?.height ?? 0) / 2];
  const on = ({ bounds: b }) => x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height;
  return (all.find(on) ?? all.find((d) => d.isPrimary) ?? all[0]).workArea;
}
/** Against the right edge. Whichever of the two is on top, a part of the other one is seen above or below. */
function placeOf(kind, { left, top, width, height }) {
  const wide = Math.min(1100, width);
  const down = kind === 'chats' ? Math.round(height * 0.3) : 0;
  return { left: left + width - wide, top: top + down, width: wide, height: kind === 'chats' ? height - down : height - 64 };
}

/** A new tab in her window, or this one, that goes there without loading again. The window opens if it is not there, and
 * never takes the keyboard. */
async function inHerWindow(kind, tabId) {
  const known = (await herWindows())[kind];
  if (known !== undefined && (await chrome.windows.get(known).catch(() => null))) {
    if (tabId === undefined) return (await chrome.tabs.create({ windowId: known, url: 'about:blank', active: false })).id;
    await chrome.tabs.move(tabId, { windowId: known, index: -1 });
    return tabId;
  }
  const what = { ...(tabId === undefined ? { url: 'about:blank' } : { tabId }), focused: false };
  const w = await chrome.windows.create({ ...what, ...placeOf(kind, await screen()) }).catch(() => chrome.windows.create(what));
  await chrome.storage.session.set({ windows: { ...(await herWindows()), [kind]: w.id } });
  return tabId ?? w.tabs[0].id;
}

/** Whether Chrome is drawing this page. Where it does not let ask, it is taken for seen. */
export async function seen(tabId, ms = 0) {
  for (const end = Date.now() + ms; ; ) {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, injectImmediately: true, func: () => document.visibilityState === 'visible' }).catch(() => []);
    if (r?.result !== false) return true;
    if (Date.now() >= end) return false;
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

/** The one that is shown in her window. The person's WhatsApp stays where it is if they are looking at it. */
async function raise(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (await isHers(tab.windowId)) return tab.active ? undefined : void (await chrome.tabs.update(tabId, { active: true }));
  if (tab.active && (await seen(tabId))) return;
  const from = await chrome.windows.get(tab.windowId, { populate: true });
  // Its window would close without it, or it does not let it go.
  if (from.type !== 'normal' || from.tabs.length < 2) return void (await chrome.tabs.update(tabId, { active: true }));
  await unlabel(tab);
  const { windowId, index, pinned, groupId } = await chrome.tabs.get(tabId);
  if (!(await hers()).includes(tabId)) await chrome.storage.session.set({ homes: { ...(await session('homes', {})), [tabId]: { windowId, index, pinned, groupId } } });
  await inHerWindow(kindOf(siteOf(tab.url ?? '')), tabId);
  await chrome.tabs.update(tabId, { active: true });
  await label(tabId);
}
export const onTop = (tabId) => inTurn(() => raise(tabId));

/** A tab of the person's goes back to its place. If that window is gone, it stays where it is. */
async function goHome(tabId) {
  const { [tabId]: home, ...rest } = await session('homes', {});
  if (!home) return;
  await chrome.storage.session.set({ homes: rest });
  const [tab, window] = [await there(tabId), await chrome.windows.get(home.windowId).catch(() => null)];
  if (!tab || !window || !(await isHers(tab.windowId))) return;
  const looking = (await chrome.windows.get(tab.windowId)).focused;
  await chrome.tabs.move(tabId, { windowId: home.windowId, index: home.index });
  if (home.pinned) await chrome.tabs.update(tabId, { pinned: true });
  if (home.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) await chrome.tabs.group({ tabIds: [tabId], groupId: home.groupId }).catch(() => undefined);
  if (!looking) return;
  await chrome.tabs.update(tabId, { active: true }); // the person was reading it: they go with it
  await chrome.windows.update(home.windowId, { focused: true });
}

/**
 * The person's window covers hers whole: it is made a little narrower, once for each order. If they make it big again
 * meanwhile, it stays like that. `asked`: they pressed the button for it.
 */
async function makeRoom(asked) {
  if (!asked && ((await session('room', null)) || (await read('noRoom')).noRoom)) return false;
  const front = await chrome.windows.getLastFocused().catch(() => null);
  if (!front?.focused || front.type !== 'normal' || !['normal', 'maximized'].includes(front.state) || (await isHers(front.id))) return false;
  const { left, top, width, height } = await screen();
  const was = { left: front.left, top: front.top, width: front.width, height: front.height };
  const room = front.state === 'maximized' ? { left, top, width: width - STRIP, height } : { ...was, width: Math.min(was.width, left + width - STRIP - was.left) };
  if (room.width < 500) return false;
  const before = await session('room', null);
  await chrome.storage.session.set({ room: { id: front.id, was: before?.id === front.id ? before.was : { state: front.state, ...was }, room } });
  await chrome.windows.update(front.id, { state: 'normal', ...room });
  return true;
}
export const askedForRoom = () => inTurn(() => makeRoom(true));

/** Nothing of hers is under way (`over`): the person's window goes back to its size. If they are somewhere else, when they
 * come back to it, because that would put it in front. If they have moved it, it is as they want it. */
export const giveRoomBack = (over) =>
  inTurn(async () => {
    const all = await session('room', null);
    if (!all) return;
    if (over !== undefined && over !== all.over) await chrome.storage.session.set({ room: { ...all, over } });
    if (!(over ?? all.over)) return;
    const w = await chrome.windows.get(all.id).catch(() => null);
    const same = w?.state === 'normal' && ['left', 'top', 'width', 'height'].every((k) => Math.abs(w[k] - all.room[k]) < 16);
    if (same && !w.focused) return;
    await chrome.storage.session.remove('room');
    const { state, ...was } = all.was;
    if (same) await chrome.windows.update(all.id, state === 'maximized' ? { state } : was);
  });

/** Puts it where Chrome draws it, without getting in the person's way. With nobody at the computer, in front. False when
 * it stays covered: by another program, or because the person has put it away. */
export const inSight = (tabId) =>
  inTurn(async () => {
    await raise(tabId);
    if (await seen(tabId, 1500)) return true;
    if ((await makeRoom(false)) && (await seen(tabId, 3000))) return true;
    // They may be watching a film.
    const film = (await chrome.windows.getLastFocused().catch(() => null))?.state === 'fullscreen';
    if (film || (await chrome.idle.queryState(120)) !== 'idle') return false;
    await chrome.windows.update((await chrome.tabs.get(tabId)).windowId, { focused: true }).catch(() => undefined);
    return seen(tabId, 3000);
  });
/** Her window blinks in the bar of Windows, and does not come in front. */
export const callAttention = async (tabId) => void (await chrome.windows.update((await chrome.tabs.get(tabId)).windowId, { drawAttention: true }).catch(() => undefined));
/** The person wants to see where she is waiting. */
export async function showHerWindow() {
  const waits = Object.entries(await chrome.storage.session.get(null)).filter(([k]) => k.startsWith('covered:'));
  for (const [, { tabId }] of waits) await chrome.windows.update((await chrome.tabs.get(tabId)).windowId, { focused: true }).catch(() => undefined);
}

/** WhatsApp works in one tab only. If the person opens it and hers is only there for the next order, hers goes away. */
export const yieldChats = (opened) =>
  inTurn(async () => {
    const mine = await hers();
    if (mine.includes(opened)) return;
    const used = Object.values(await tabs());
    for (const id of mine) {
      const tab = used.includes(id) ? null : await there(id);
      if (tab && inWhatsapp(tab)) await chrome.tabs.remove(id).catch(() => undefined);
    }
  });

/** Waits until a tab has its page. If it takes too long it goes on with what there is. */
export async function settled(tabId) {
  const end = Date.now() + LOAD_MS;
  for (;;) {
    const tab = await there(tabId);
    if (!tab) return false;
    if ((tab.status === 'complete' && !tab.pendingUrl) || Date.now() > end) return true;
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

/** The person wants to see it: to sign in, or to do by hand what Juanita does not do. */
export async function showPage(missionId, url) {
  const tab = await there((await tabs())[missionId]);
  if (!tab) return void (await chrome.tabs.create({ url }));
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

/**
 * Lets go of the ones of missions that are over. Of hers, one of Facebook and one of WhatsApp stay for the next order,
 * and also the one that the person is looking at. The rest are closed. The person's go back to their place.
 */
export async function release({ missions }) {
  await inTurn(async () => {
    const all = await tabs();
    const { publishing } = await read('publishing');
    const over = Object.entries(all).filter(([mission, id]) => !missions.includes(mission) && publishing?.tabId !== id);
    if (!over.length) return;
    const still = Object.fromEntries(Object.entries(all).filter(([mission]) => !over.some(([m]) => m === mission)));
    await chrome.storage.session.set({ tabs: still });
    const mine = await hers();
    for (const [, id] of over) {
      const tab = await there(id);
      if (!tab || Object.values(still).includes(id)) continue;
      await unlabel(tab);
      await goHome(id);
      const site = tab.url && siteOf(tab.url);
      const looking = tab.active && (await chrome.windows.get(tab.windowId)).focused;
      if (mine.includes(id) && !looking && !([FACEBOOK_SITE, WHATSAPP_SITE].includes(site) && (await onlyOne(tab, mine))) && !(await busy(tab).catch(() => true))) await chrome.tabs.remove(id).catch(() => undefined);
    }
    const left = [];
    for (const id of mine) if (await there(id)) left.push(id);
    await chrome.storage.session.set({ hers: left });
  });
}
/** There is no other one of that site for the next order. On WhatsApp the person's also counts: two at once do not work. */
const onlyOne = async (tab, mine) => !(await chrome.tabs.query({})).some((t) => t.id !== tab.id && (mine.includes(t.id) || inWhatsapp(tab)) && t.url && siteOf(t.url) === siteOf(tab.url));

/* ------------------------------ Her name, next to the tab ------------------------------ */

/** The work does not depend on it: if Chrome does not let, there is no label. A group of the person's is not touched. */
async function label(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.pinned || tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) return;
    const [open] = await chrome.tabGroups.query({ windowId: tab.windowId, title: NAME });
    const groupId = await chrome.tabs.group({ tabIds: [tabId], ...(open ? { groupId: open.id } : { createProperties: { windowId: tab.windowId } }) });
    await chrome.tabGroups.update(groupId, { title: NAME, color: 'purple', collapsed: false });
  } catch {
    // nothing to do
  }
}
/** The mission goes on somewhere else: this one stays as it was. */
async function leave(tab) {
  await unlabel(tab);
  await goHome(tab.id);
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => globalThis.juanitaSign?.({ state: 'over', words: 'Sigo en otra pestaña.' }) }).catch(() => undefined);
}
async function unlabel(tab) {
  try {
    if (tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE || (await chrome.tabGroups.get(tab.groupId)).title !== NAME) return;
    await chrome.tabs.ungroup([tab.id]);
  } catch {
    // nothing to do
  }
}
