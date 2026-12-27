/**
 * The tabs where Juanita works. One order after another, Facebook is done in the same tab: hers if there is one, or
 * the one that the person has open, as long as nothing would be lost in it. Another site gets another tab.
 *
 * WhatsApp works in one tab only, so there it is always the person's, if they have it open, and nothing else is done
 * in it. What is half written in a chat stays in that chat.
 *
 * While she is at it, the tab is in a group of Chrome with her name, next to its title. It goes away when she ends.
 */
import { FACEBOOK_SITE, privateInFacebook, read, siteOf, WHATSAPP_SITE } from './api.js';

const NAME = 'Juanita';
const LOAD_MS = 25_000;
/** Who has the tab when a publication does not belong to any mission. */
export const ALONE = 'publication';

const session = async (key, empty) => (await chrome.storage.session.get(key))[key] ?? empty;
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
  } catch {
    return true; // it cannot be known
  }
}

const inWhatsapp = (tab) => Boolean(tab.url) && siteOf(tab.url) === WHATSAPP_SITE;

/** A tab of the same site that can be used: first hers, and on Facebook also the person's, the last that they saw. */
async function free(site) {
  const [mine, open, taken] = await Promise.all([hers(), chrome.tabs.query({}), tabs()]);
  if (site === WHATSAPP_SITE) return open.find((t) => inWhatsapp(t) && !t.incognito)?.id ?? null;
  const inUse = Object.values(taken);
  const known = open.filter((t) => t.url && siteOf(t.url) === site && !t.pinned && !t.incognito);
  const her = known.filter((t) => mine.includes(t.id) && (site === FACEBOOK_SITE || !inUse.includes(t.id)));
  const theirs = site === FACEBOOK_SITE ? known.filter((t) => !mine.includes(t.id) && !t.audible && !privateInFacebook(new URL(t.url).pathname)) : [];
  const recent = (a, b) => Number(b.active) - Number(a.active) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0);
  for (const t of [...her, ...theirs.sort(recent)]) if (!(await busy(t))) return t.id;
  return null;
}

/**
 * The tab of a mission. On Facebook the missions share one, because each page is opened and read at once. Where forms
 * are filled in, it is only for that mission until it ends. `open`: one that has to be this one.
 */
export async function tabOf(missionId, site, mustExist = false, open) {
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
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  await settled(tab.id); // or the end of this empty page would be taken for the end of the next one
  await chrome.storage.session.set({ hers: [...(await hers()), tab.id] });
  return give(missionId, tab.id);
}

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

/** Puts it where it is seen: Facebook does not draw everything in a hidden tab. If it is already seen, nothing moves. */
export async function inFront(tabId) {
  const tab = await chrome.tabs.update(tabId, { active: true });
  const [seen] = await chrome.scripting.executeScript({ target: { tabId }, func: () => document.visibilityState }).catch(() => []);
  if (seen?.result !== 'visible') await chrome.windows.update(tab.windowId, { focused: true }).catch(() => undefined);
}

/** The person wants to see it: to sign in, or to do by hand what Juanita does not do. */
export async function showPage(missionId, url) {
  const tab = await there((await tabs())[missionId]);
  if (!tab) return void (await chrome.tabs.create({ url }));
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

/**
 * Lets go of the ones of missions that are over. Of hers, one of Facebook and one of WhatsApp stay for the next order, and also the one
 * that the person is looking at. The rest of hers are closed.
 */
export async function release({ missions }) {
  const all = await tabs();
  const { publishing } = await read('publishing');
  const over = Object.entries(all).filter(([mission, id]) => !missions.includes(mission) && publishing?.tabId !== id);
  if (!over.length) return;
  await chrome.storage.session.set({ tabs: Object.fromEntries(Object.entries(all).filter(([mission]) => !over.some(([m]) => m === mission))) });
  const mine = await hers();
  for (const [, id] of over) {
    const tab = await there(id);
    if (!tab) continue;
    await unlabel(tab);
    const site = tab.url && siteOf(tab.url);
    if (mine.includes(id) && !tab.active && !([FACEBOOK_SITE, WHATSAPP_SITE].includes(site) && (await onlyOne(id, mine, site))) && !(await busy(tab).catch(() => true))) await chrome.tabs.remove(id).catch(() => undefined);
  }
  const left = [];
  for (const id of mine) if (await there(id)) left.push(id);
  await chrome.storage.session.set({ hers: left });
}
const onlyOne = async (id, mine, site) => !(await chrome.tabs.query({})).some((t) => t.id !== id && mine.includes(t.id) && t.url && siteOf(t.url) === site);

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
