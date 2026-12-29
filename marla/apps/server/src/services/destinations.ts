import type { Capability, DestinationType } from '@marla/shared';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { prisma } from '../db.ts';
import { errorMessage } from '../lib/errors.ts';
import { permissionsOf } from '../connectors/base.ts';
import { graphClient, type FbPage } from '../connectors/facebook.ts';
import { chatUrl } from '../connectors/telegram.ts';
import { isOnline } from './devices.ts';
import { BROWSER_LIMITS, type MediaLimits } from './media.ts';
import { telegramChats } from './telegram.ts';

/* Where something can be published and how, one adapter for each kind of place.
 *
 * Nothing here is taken for granted: before each publication the adapter asks Meta which Pages, tasks and
 * permissions this account really has, or looks at whether the person's browser is there. A new place is a
 * new adapter; nothing else in Juanita decides what a place can do. */

export interface Destination {
  type: DestinationType;
  id: string | null;
  name: string | null;
  url: string | null;
  connectorId: string | null;
}

export type Fix = 'connect_page' | 'connect_telegram' | 'page_actions' | 'connect_extension' | 'update_extension' | 'open_computer' | 'resume_browser';

export interface DestinationCheck {
  capabilities: Capability[];
  /** The best way there is for this place: the official API, the person's browser, or their own hands. */
  way: 'api' | 'browser' | 'by_hand';
  /** Whether it would go out right now that way. In the browser, "false" with a queue means that it waits. */
  ready: boolean;
  media: boolean;
  /** In plain words, for the person. */
  reason: string;
  fix: Fix | null;
  needsComputer: boolean;
  limits: MediaLimits;
}

interface Adapter {
  check(userId: string, d: Destination): Promise<DestinationCheck>;
}

/** https://developers.facebook.com/docs/graph-api/reference/page/photos/ — up to 10 MB, and PNG under 1 MB. */
const PAGE_LIMITS: MediaLimits = { types: ['image/jpeg', 'image/png', 'image/gif'], maxBytes: 10 * 1024 * 1024, maxSide: 2048, pngMaxBytes: 1024 * 1024 };
/** https://core.telegram.org/bots/api#sendphoto — up to 10 MB, and width and height together up to 10 000. */
export const TELEGRAM_LIMITS: MediaLimits = { types: ['image/jpeg', 'image/png'], maxBytes: 10 * 1024 * 1024, maxSide: 2560 };
export const PAGE_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
/** The first version of the extension that knows how to open the box, write and add photos. */
export const COMPOSER_VERSION = '1.3.0';
/** The first one that reads a group with all its comments. The ones before leave out most of them. */
export const READER_VERSION = '1.6.0';
/** From this one on, the extension can read the list of chats, if the person allows it. */
export const CHATS_VERSION = '1.7.0';
/** … and the first one that works in WhatsApp Web. */
export const WHATSAPP_VERSION = '1.8.0';
/** … and that posts their statuses. */
export const STATUS_VERSION = '1.9.0';

export function versionAtLeast(have: string | null, need: string): boolean {
  if (!have) return false;
  const [a, b] = [have, need].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((a![i] ?? 0) !== (b![i] ?? 0)) return (a![i] ?? 0) > (b![i] ?? 0);
  return true;
}

/** What the person's browser allows at this moment. */
async function throughBrowser(userId: string, what: string): Promise<DestinationCheck> {
  const base = { way: 'browser' as const, media: true, needsComputer: true, limits: BROWSER_LIMITS };
  const devices = await prisma.browserDevice.findMany({ where: { userId, revokedAt: null } });
  if (!devices.length) {
    return { ...base, way: 'by_hand', capabilities: ['user_assisted_only', 'permission_required'], ready: false, fix: 'connect_extension', reason: `${what} no tiene vía oficial para publicar. Lo puedo hacer en tu navegador, pero falta conectar la extensión de Chrome en tu ordenador.` };
  }
  const able = devices.filter((d) => versionAtLeast(d.version, COMPOSER_VERSION));
  const capabilities: Capability[] = ['authorized_browser_assistance'];
  if (!able.length) return { ...base, way: 'by_hand', capabilities: ['user_assisted_only', 'permission_required'], ready: false, fix: 'update_extension', reason: `La extensión de tu ordenador es antigua (${devices[0]!.version ?? 'sin número'}) y todavía no sabe abrir el cuadro ni poner fotos. Actualízala.` };
  const online = able.filter((d) => isOnline({ ...d, paused: false }));
  if (!online.length) return { ...base, capabilities, ready: false, fix: 'open_computer', reason: 'Hace falta tu ordenador: abre Chrome y se hará en cuanto se conecte.' };
  if (online.every((d) => d.paused)) return { ...base, capabilities, ready: false, fix: 'resume_browser', reason: 'Tienes el navegador en pausa en la extensión. Quita la pausa para que pueda publicar.' };
  return { ...base, capabilities, ready: true, fix: null, reason: 'Se publica en tu navegador, con tu sesión. No es una vía oficial de Meta.' };
}

export interface PageAccess {
  connector: ConnectorAccount;
  page: FbPage;
  missing: string[];
}

/** Asks Meta, now, for the Pages of the person and what they may do in each. */
export async function pagesOf(userId: string, connectorId?: string | null): Promise<{ found: PageAccess[]; errors: string[] }> {
  const connectors = await prisma.connectorAccount.findMany({ where: { userId, type: 'facebook_pages', ...(connectorId ? { id: connectorId } : {}), encryptedCredentials: { not: null } } });
  const found: PageAccess[] = [];
  const errors: string[] = [];
  for (const connector of connectors) {
    try {
      const g = graphClient(connector);
      const [pages, granted] = await Promise.all([g.pages(), g.permissions()]);
      const scopes = PAGE_SCOPES.filter((s) => !granted.includes(s));
      for (const page of pages) found.push({ connector, page, missing: [...scopes, ...(page.tasks?.includes('CREATE_CONTENT') ? [] : ['CREATE_CONTENT'])] });
    } catch (err) {
      errors.push(errorMessage(err));
    }
  }
  return { found, errors };
}

const page: Adapter = {
  async check(userId, d) {
    const base = { way: 'api' as const, media: true, needsComputer: false, limits: PAGE_LIMITS };
    const { found, errors } = await pagesOf(userId, d.connectorId);
    const mine = found.find((f) => f.page.id === d.id);
    if (!mine) {
      const reason = errors[0] ?? 'Para publicar en una Página por la vía oficial hay que conectarla en Conexiones → «Páginas de Facebook».';
      if (!d.url) return { ...base, way: 'by_hand', capabilities: ['permission_required', 'user_assisted_only'], ready: false, fix: 'connect_page', reason };
      // The page is known by its address: the browser can do it, if the person acts as the Page there.
      const b = await throughBrowser(userId, 'Esta Página, sin conectarla,');
      return { ...b, capabilities: ['permission_required', ...b.capabilities.filter((c) => c !== 'permission_required')], reason: `${reason} Mientras tanto: ${b.reason}` };
    }
    if (!permissionsOf(mine.connector).action) {
      return { ...base, capabilities: ['permission_required'], ready: false, fix: 'page_actions', reason: `«${mine.connector.label}» está conectada solo para leer. Activa su permiso de acciones en Conexiones.` };
    }
    if (mine.missing.length) {
      const task = mine.missing.includes('CREATE_CONTENT') ? 'tu cuenta no puede crear contenido en esa Página' : '';
      const scopes = mine.missing.filter((m) => m !== 'CREATE_CONTENT');
      return { ...base, capabilities: ['permission_required'], ready: false, fix: 'connect_page', reason: `Meta no deja publicar en «${mine.page.name}»: ${[scopes.length && `faltan permisos (${scopes.join(', ')})`, task].filter(Boolean).join(' y ')}.` };
    }
    return { ...base, capabilities: ['api_publish_supported', 'api_media_publish_supported'], ready: true, fix: null, reason: 'Se publica por la vía oficial de Meta. Funciona también desde el móvil.' };
  },
};

const telegram: Adapter = {
  async check(userId, d) {
    const base = { way: 'api' as const, media: true, needsComputer: false, limits: TELEGRAM_LIMITS };
    const no = (reason: string): DestinationCheck => ({ ...base, capabilities: ['permission_required'], ready: false, fix: 'connect_telegram', reason });
    const chat = (await telegramChats(userId)).find((c) => c.id === d.id);
    if (!chat) return no('Ese canal no está en Juanita. Conéctalo en Conexiones → Telegram.');
    if (!chat.action) return no(`«${chat.bot}» está conectado solo para mirar. Activa su permiso de acciones en Conexiones.`);
    if (!chat.can) return no(`Tu bot no puede escribir en «${chat.title}». Hazlo administrador, con permiso para publicar mensajes, y pulsa «Buscar mis canales» en Conexiones → Telegram.`);
    return { ...base, capabilities: ['api_publish_supported', 'api_media_publish_supported'], ready: true, fix: null, reason: 'Se publica con tu bot, por la vía oficial de Telegram. Funciona también desde el móvil.' };
  },
};

const adapters: Record<DestinationType, Adapter> = {
  facebook_page: page,
  telegram_channel: telegram,
  // Meta closed the Groups API in 2024: https://developers.facebook.com/docs/graph-api/changelog/version19.0/
  facebook_group: { check: (userId) => throughBrowser(userId, 'Un grupo') },
  facebook_profile: { check: (userId) => throughBrowser(userId, 'Tu perfil') },
  other: {
    async check() {
      return { way: 'by_hand', capabilities: ['user_assisted_only', 'unsupported'], ready: false, media: false, needsComputer: false, fix: null, limits: BROWSER_LIMITS, reason: 'Aquí no sé publicar. Te dejo el texto y las fotos listos para que los pongas tú.' };
    },
  },
};

export const checkDestination = (userId: string, d: Destination) => adapters[d.type].check(userId, d);

/** Everything the person can choose from, without asking Meta to check each one. */
export async function listDestinations(userId: string) {
  const [{ found, errors }, groups, chats] = await Promise.all([pagesOf(userId), prisma.facebookGroup.findMany({ where: { userId }, orderBy: { name: 'asc' } }), telegramChats(userId)]);
  return {
    pages: found.map(({ connector, page: p, missing }) => ({ type: 'facebook_page' as const, id: p.id, name: p.name, url: `https://www.facebook.com/${p.id}`, connectorId: connector.id, missing })),
    groups: groups.filter((g) => g.membership === 'member').map((g) => ({ type: 'facebook_group' as const, id: g.id, name: g.name, url: g.url, connectorId: null, missing: [] })),
    telegram: chats.map((c) => ({ type: 'telegram_channel' as const, id: c.id, name: c.title, url: chatUrl(c), connectorId: c.connectorId, missing: c.can && c.action ? [] : ['WRITE'] })),
    profile: { type: 'facebook_profile' as const, id: null, name: 'Mi perfil', url: PROFILE_URL, connectorId: null, missing: [] },
    errors,
  };
}

/** From the start page, the box publishes in the person's own profile. */
export const PROFILE_URL = 'https://www.facebook.com/';
