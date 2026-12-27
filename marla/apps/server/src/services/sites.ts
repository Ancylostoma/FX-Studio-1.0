import type { SiteLevel } from '@marla/shared';
import { SITE_LEVELS } from '@marla/shared';
import type { SitePermission } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { AppError, badRequest } from '../lib/errors.ts';
import { audit, recordActivity } from './audit.ts';
import { publishEvent } from './events.ts';
import { mentionsWhatsapp } from './intent.ts';

/* Where Juanita may work with the browser, and how far.
 *
 * Two keys are needed on every site: the person's permission in Juanita (kept here, with a level) and
 * Chrome's own permission for the extension. Neither covers any other site. */

/** Sites where Juanita never works by itself, whatever the person authorizes. With `upTo`, only up to that level. */
const NO_AUTOMATION: { sites: string[]; upTo?: SiteLevel; reason: string; byHand: string }[] = [
  {
    // Reading, a few pages for each request. Posts go out through "Publicaciones" and never by pressing things here.
    sites: ['facebook.com'],
    upTo: 'read',
    reason: 'En Facebook puedo leer y publicar con tu permiso, pero no unirme a grupos, comentar ni escribir mensajes por ti.',
    byHand: 'Para que entre sola a leer y a publicar, activa «Facebook automático». Unirte y comentar lo haces tú.',
  },
  {
    // Not as any other website: with its own permission, its own steps and its own limits (whatsapp.ts).
    sites: ['whatsapp.com'],
    reason: 'En WhatsApp trabajo con un permiso aparte.',
    byHand: 'Actívalo en Permisos → «WhatsApp» y pídemelo: «mira mis WhatsApp».',
  },
  {
    sites: ['fb.com', 'messenger.com', 'instagram.com', 'threads.com', 'threads.net', 'meta.com'],
    reason: 'Meta no permite que un programa trabaje aquí por ti.',
    byHand: 'Ábrelo tú; Juanita te ayuda a escribir lo que necesites.',
  },
  {
    sites: ['revolico.com'],
    reason: 'Las normas de Revolico prohíben publicar, renovar y recopilar anuncios de forma automática.',
    byHand: 'Juanita escribe el anuncio y rellena el formulario que abras; tú revisas y pulsas publicar.',
  },
  {
    sites: ['accounts.google.com', 'login.microsoftonline.com', 'appleid.apple.com', 'paypal.com', 'stripe.com', 'binance.com', 'coinbase.com'],
    reason: 'Es un sitio de identidad o de dinero.',
    byHand: 'Hazlo tú directamente en su página.',
  },
];

const isLocal = (host: string) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);

/** "https://www.tienda.com/x" → "tienda.com". Null when it is not a page where Juanita can work. */
export function siteOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.username || u.password) return null;
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal(u.host) && config.BROWSER_ALLOW_LOCALHOST)) return null;
    if (isLocal(u.host) ? !config.BROWSER_ALLOW_LOCALHOST : !u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname)) return null;
    return u.host.toLowerCase().replace(/^www\./, '').replace(/^(web|m)\.(?=facebook\.com$)/, '');
  } catch {
    return null;
  }
}

/** Why Juanita does not automate a site as far as `level`, or null if the person can authorize it. */
export function noAutomation(site: string, level: SiteLevel = 'execute') {
  const no = NO_AUTOMATION.find((g) => g.sites.some((s) => site === s || site.endsWith(`.${s}`)));
  return !no || (no.upTo && levelAllows(no.upTo, level)) ? null : no;
}

export const FACEBOOK = 'facebook.com';
/** Private or delicate parts of Facebook: they are not opened even with permission to read. */
export const privateInFacebook = (url: string) => /^\/(messages|t|settings|privacy|checkpoint|login|recover|security|payments?|facebook_pay|ads|adsmanager|billing|accountquality|hacked|dating|friends\/requests)(\/|$)/i.test(new URL(url).pathname);

/** The person's chats in Messenger. They are in facebook.com, but reading them is a permission of its own. */
export const MESSENGER = 'facebook.com/messages';
/** The list of chats without opening any: in the plain address Facebook opens the last one, and then its other person sees it as read. */
export const CHATS_URL = 'https://www.facebook.com/messages/new';
/** The list with the plain address, for when the other one does not show it. */
export const CHATS_ANYWAY = 'https://www.facebook.com/messages/';
export const inMessenger = (url: string) => URL.canParse(url) && (/(^|\.)messenger\.com$/i.test(new URL(url).hostname) || (siteOf(url) === FACEBOOK && /^\/messages(\/|$)/i.test(new URL(url).pathname)));
/** One chat of the list. */
export const isChat = (url: string) => URL.canParse(url) && siteOf(url) === FACEBOOK && /^\/messages\/(e2ee\/)?t\/[\w.-]+\/?$/i.test(new URL(url).pathname);
/** Asked to look there. "Escríbanme al Messenger", in an ad, is only how to reach the person. */
export const asksForMessages = (order: string) =>
  !(mentionsWhatsapp(order) && !/mess?enger|\bface/i.test(order)) &&
  /(?<!\p{L})(rev[ií]s|l[eé][eéa]|m[ií]r|ver(?!\p{L})|[aá]br|entr|cheq|check|read|open|dime|resum|hay|tengo|contest|respond|busc)\p{L}*(?:(?!escr[ií]b|contact|interesad|public)[^.;\n]){0,70}?(mess?enger|\binbox|mensajes?\s+(privad|direct|(de|del|en)\s+(el\s+|mi\s+)?face))/iu.test(order);
/** Less clear words that may mean it: «¿qué me han escrito?». */
export const mayMeanMessages = (order: string) => asksForMessages(order) || (!mentionsWhatsapp(order) && /mensaj|\bchats?\b|escrito|escribi[oó]|conversaci|\binbox\b/i.test(order));
/** Whether the order also speaks of something that can be read or done outside those conversations. */
export const asksForMore = (order: string) => /\b(comentari|coment[oó]|avisos?\b|notificaci|grupos?\b|public|anunci|busca|investig)/i.test(order);

/** The person's WhatsApp Web. */
export const WHATSAPP = 'web.whatsapp.com';
export const WHATSAPP_URL = 'https://web.whatsapp.com/';

export const levelAllows = (given: string, needed: SiteLevel) => SITE_LEVELS.indexOf(given as SiteLevel) >= SITE_LEVELS.indexOf(needed);

/** The origins that Chrome has to grant for a site. */
export const originsOf = (site: string) => (isLocal(site) ? [`http://${site}/*`] : site === WHATSAPP ? [`https://${site}/*`] : [`https://${site}/*`, `https://www.${site}/*`]);

export async function sitePermission(userId: string, site: string): Promise<SitePermission | null> {
  const p = await prisma.sitePermission.findUnique({ where: { userId_site: { userId, site } } });
  return p && (!p.expiresAt || p.expiresAt > new Date()) ? p : null;
}

/** Accepts "tienda.com" or a full address. */
export async function allowSite(userId: string, input: { site: string; level: SiteLevel; account?: string; days?: number }, ip?: string) {
  const typed = input.site.trim();
  const site = siteOf(/^https?:\/\//i.test(typed) ? typed : `${isLocal(typed) ? 'http' : 'https'}://${typed}`);
  if (!site) throw badRequest('Escribe la dirección de una página web segura, por ejemplo tienda.com.');
  const no = noAutomation(site, input.level);
  if (no) throw new AppError(403, 'site_not_automatable', `En ${site} Juanita no puede trabajar sola. ${no.reason} ${no.byHand}`);
  const data = { level: input.level, account: input.account?.trim() || null, expiresAt: input.days ? new Date(Date.now() + input.days * 86400_000) : null };
  const row = await prisma.sitePermission.upsert({ where: { userId_site: { userId, site } }, create: { userId, site, ...data }, update: data });
  await audit({ userId, actor: 'user', action: 'site.allowed', result: 'success', details: { site, level: input.level }, ip });
  await recordActivity({ userId, type: 'browser.permission', summary: `Diste permiso en ${site}: ${LEVEL_NAMES[input.level]}` });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
  return row;
}

/** Lets Juanita read the person's chats, until a date. Only to read, and only when they order it. */
export async function allowMessages(userId: string, days: number, ip?: string) {
  const data = { level: 'read', account: null, expiresAt: new Date(Date.now() + days * 86400_000) };
  await prisma.sitePermission.upsert({ where: { userId_site: { userId, site: MESSENGER } }, create: { userId, site: MESSENGER, ...data }, update: data });
  await audit({ userId, actor: 'user', action: 'messenger.allowed', result: 'success', details: { days }, ip });
  await recordActivity({ userId, type: 'browser.permission', summary: `Me dejaste leer tus mensajes de Messenger durante ${days} días` });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
}
export async function forgetMessages(userId: string, ip?: string) {
  const p = await prisma.sitePermission.findUnique({ where: { userId_site: { userId, site: MESSENGER } } });
  if (p) await revokeSite(userId, p.id, ip);
}

export const LEVEL_NAMES: Record<SiteLevel, string> = {
  read: 'solo leer',
  prepare: 'leer y rellenar formularios, sin enviarlos',
  execute: 'leer, rellenar y pulsar botones con tu aprobación',
};

export async function revokeSite(userId: string, id: string, ip?: string) {
  const row = await prisma.sitePermission.findFirst({ where: { id, userId } });
  if (!row) return null;
  await prisma.sitePermission.delete({ where: { id } });
  // What was already agreed for this site goes with it.
  await prisma.authorization.updateMany({ where: { userId, service: row.site, revokedAt: null }, data: { revokedAt: new Date() } });
  const jobs = row.site === MESSENGER ? { site: FACEBOOK, payload: { path: ['messages'], equals: true } } : { site: row.site };
  await prisma.browserJob.updateMany({ where: { userId, ...jobs, status: 'queued' }, data: { status: 'cancelled', error: 'Quitaste el permiso', finishedAt: new Date() } });
  await audit({ userId, actor: 'user', action: 'site.revoked', result: 'success', details: { site: row.site }, ip });
  await recordActivity({ userId, type: 'browser.permission', summary: row.site === MESSENGER ? 'Quitaste el permiso para leer tus mensajes de Messenger' : `Quitaste el permiso en ${row.site}` });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
  return row;
}
