/** The page that the person has in front: which one it is, what can be done in it and, if nothing, exactly why. */
import { chromeAllows, handsOff, HOME, read, siteOf } from './api.js';

export const FACEBOOK = 'https://www.facebook.com';
const isFacebook = (url) => url.startsWith(`${FACEBOOK}/`) || url.startsWith('https://web.facebook.com/');

export const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
export const facebookAllowed = () => chrome.permissions.contains({ origins: [`${FACEBOOK}/*`] });

/** Makes sure that Juanita's helper is in a page of Facebook. A tab that was open before the extension does not have it. */
export async function helper(tabId) {
  const there = () => chrome.tabs.sendMessage(tabId, { type: 'context' }).catch(() => null);
  const now = await there();
  if (now) return now;
  await chrome.scripting.executeScript({ target: { tabId }, files: ['facebook.js', 'composer.js'] });
  const later = await there();
  if (!later) throw new Error('Facebook no deja entrar a Juanita en esta página. Recárgala (F5).');
  return later;
}

const PLACE = { facebook_group: (n) => `grupo «${n}»`, facebook_profile: () => 'tu perfil' };
export const placeName = (c) => (c?.type ? PLACE[c.type](c.name) : null);

/**
 * What is in front, with the reason when it cannot be used. `code`: ok, tab_unavailable, loading,
 * no_permission, sign_in, check, limited, restricted, unsupported.
 */
export async function diagnose() {
  const tab = await activeTab().catch(() => null);
  if (!tab) return { code: 'tab_unavailable', words: 'No hay ninguna pestaña abierta en esta ventana.' };
  if (!tab.url) {
    // Chrome hides the address of the pages without permission, and also of its own.
    if (!(await facebookAllowed())) return { code: 'no_permission', fix: 'facebook', words: 'No tengo permiso para esta web. Si es Facebook, dámelo aquí:' };
    return { code: 'no_permission', fix: 'site', words: 'No tengo permiso para esta web, así que Chrome no me dice ni cuál es. Dámelo si quieres que trabaje en ella.' };
  }
  const site = siteOf(tab.url);
  const server = (await read('server')).server ?? HOME;
  if (tab.url.startsWith(server)) return { code: 'ok', site, words: 'Tienes delante tu Juanita. Abre la web donde quieras trabajar.' };
  if (!site) return { code: 'unsupported', words: 'Esta página no es una web segura (https) y no puedo trabajar en ella.' };
  if (tab.status === 'loading') return { code: 'loading', site, words: `${site}: cargando…` };
  if (isFacebook(tab.url)) {
    let place;
    try {
      place = await helper(tab.id);
    } catch (err) {
      return { code: 'restricted', site, words: err.message };
    }
    if (place.code !== 'ok') return { code: place.code, site, words: place.reason };
    return { code: 'ok', site, place, words: place.type ? `Facebook: ${placeName(place)}. Puedo leer lo que ves y publicar aquí con tu visto bueno.` : 'Facebook. Para publicar, elige el sitio en la publicación: yo abro la página.' };
  }
  const no = handsOff(site);
  if (no) return { code: 'ok', site, words: `${site}: ${no}` };
  if (!(await chromeAllows(site))) return { code: 'no_permission', fix: 'site', site, words: `No tengo permiso para ${site}.` };
  return { code: 'ok', site, words: `Web abierta: ${site}` };
}

export const activePage = {
  /** Facebook has a helper of its own, that reads and writes only when asked from here. */
  async facebook(msg) {
    const tab = await activeTab();
    const d = await diagnose();
    if (!tab?.url || !isFacebook(tab.url)) throw new Error(d.code === 'ok' ? 'La pestaña de al lado no es Facebook. Ábrelo ahí y vuelve a pulsar.' : d.words);
    if (d.code === 'restricted' || d.code === 'loading') throw new Error(d.words);
    return chrome.tabs.sendMessage(tab.id, msg);
  },
  async read() {
    const tab = await activeTab();
    if (tab?.url && isFacebook(tab.url)) return activePage.facebook({ type: 'read' });
    const page = await look(tab);
    if (!page) {
      const d = await diagnose();
      throw new Error(d.code === 'ok' ? `No puedo leer esta página. ${d.words}` : d.words);
    }
    return { title: page.title, posts: page.text ? page.text.match(/[\s\S]{1,2900}/g).slice(0, 5) : [], selection: '', box: null };
  },
};

/** Reads the open page if it is of an authorized site. */
async function look(tab) {
  const site = tab?.url && siteOf(tab.url);
  if (!site || handsOff(site) || !(await chromeAllows(site))) return null;
  const target = { tabId: tab.id };
  await chrome.scripting.executeScript({ target, files: ['page.js'] });
  const [r] = await chrome.scripting.executeScript({ target, func: () => globalThis.juanita.look() });
  return r.result;
}

/** What is on the screen, for a step that the person does by hand. */
export async function readForStep() {
  const tab = await activeTab();
  if (tab?.url && isFacebook(tab.url)) {
    const [groups, page] = [await activePage.facebook({ type: 'groups' }), await activePage.facebook({ type: 'read' })];
    return { items: groups.items, text: page.selection || page.posts.join('\n\n') };
  }
  const page = await look(tab);
  if (!page) throw new Error(`${(await diagnose()).words} También puedes copiar lo que necesites y pegarlo en el cuadro.`);
  return { items: [], text: page.text };
}
