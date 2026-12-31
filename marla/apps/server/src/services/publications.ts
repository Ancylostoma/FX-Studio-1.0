import { z } from 'zod';
import { CONTENT_CATEGORIES, DESTINATION_TYPES, MAX_PHOTOS, PUBLICATION_LOCKED, type PublicationStatus } from '@marla/shared';
import type { Approval, BrowserDevice, ConnectorAccount, MediaAsset, Prisma, Publication, PublicationMedia } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { asObject, prisma } from '../db.ts';
import { graphClient, GraphError, type FbPage, type GraphClient } from '../connectors/facebook.ts';
import { CAPTION_LENGTH, chatsOf, chatUrl, messageUrl, telegramClient, TelegramError, TEXT_LENGTH } from '../connectors/telegram.ts';
import { AppError, badRequest, conflict, errorMessage, notFound } from '../lib/errors.ts';
import { NetworkError, wasSent } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { approveAndExecute, BROWSER_PUBLISH, finishApproval, followAction, proposeAction, registerActionExecutor, requireConnector } from './approvals.ts';
import { audit, recordActivity } from './audit.ts';
import { facebookRule, ON_TELEGRAM, placeOf, usedOnFacebook, usedWith, wideRule, type Conditions } from './authorizations.ts';
import { groupUrl, noteMember } from './communities.ts';
import { checkDestination, COMPOSER_VERSION, pagesOf, PROFILE_URL, TELEGRAM_LIMITS, versionAtLeast, type Destination, type DestinationCheck } from './destinations.ts';
import { publishEvent } from './events.ts';
import { givenByPerson, notFromPerson } from './given.ts';
import { askedFor, onlyStatus, ordersTelegram } from './intent.ts';
import { mediaUrl, ownMedia, publicMedia, publishable, warningsFor } from './media.ts';
import { wakeMission } from './missions/wake.ts';
import { notify } from './notifications.ts';
import { telegramChats } from './telegram.ts';
import { tellConversation } from './telling.ts';

/* Publications: a text, its photos and one place, from the draft to seeing it out there.
 *
 *  - A Facebook Page goes through Meta's official API. The photos go up first, unpublished, and what is
 *    already up is not sent again if something fails later.
 *  - A Telegram channel goes through the person's bot. Telegram does not let a bot read a channel: if its answer gets
 *    lost, nobody knows whether it came out, and the person is asked.
 *  - A group or the person's profile goes through their own browser (extension/composer.js), one at a time:
 *    with their approval of that text with those photos or, if they ordered it and turned on «Facebook
 *    automático», with that permission and its limits.
 *  - "published" is only written when Meta, Telegram or the page confirms it, or when the person says so. If nobody
 *    knows whether it came out, it says exactly that, and it is never tried again by itself. */

const PAGE_PUBLISH = 'facebook_page.publish';
const TELEGRAM_PUBLISH = 'telegram.publish';
const DAY = 86400_000;
/** How long the browser has to do it before Juanita asks what happened. */
const LEASE_MS = 6 * 60_000;
/** Something approved from the phone does not come out by surprise a day later. */
const QUEUE_MS = 12 * 3600_000;

const facebookUrl = z.string().url().max(500).refine((u) => /^https:\/\/(www\.|m\.|web\.)?facebook\.com\//i.test(u), 'Debe ser un enlace de facebook.com');
const placeUrl = z.string().url().max(500).refine((u) => facebookUrl.safeParse(u).success || /^https:\/\/t\.me\//i.test(u), 'Debe ser un enlace de facebook.com o de t.me');
export const destinationInput = z.object({
  type: z.enum(DESTINATION_TYPES),
  id: z.string().max(100).nullish(),
  name: z.string().trim().max(150).nullish(),
  url: placeUrl.nullish(),
  connectorId: z.string().max(60).nullish(),
});
const mediaInput = z.array(z.object({ id: z.string().max(60), caption: z.string().trim().max(1000).nullish(), altText: z.string().trim().max(500).nullish() })).max(MAX_PHOTOS, `Como mucho ${MAX_PHOTOS} fotos`);
export const publicationInput = z.object({
  text: z.string().max(20_000),
  destination: destinationInput.nullish(),
  media: mediaInput.default([]),
  category: z.enum(CONTENT_CATEGORIES).nullish(),
  conversationId: z.string().max(60).nullish(),
});
export const publicationChange = publicationInput.omit({ conversationId: true }).partial().extend({ media: mediaInput.optional(), version: z.number().int().optional() });

type Full = Publication & { media: (PublicationMedia & { asset: MediaAsset })[] };
const withMedia = { media: { orderBy: { position: 'asc' }, include: { asset: true } } } satisfies Prisma.PublicationInclude;

export const destinationOf = (p: Publication): Destination | null =>
  p.destinationType ? { type: p.destinationType as Destination['type'], id: p.destinationId, name: p.destinationName, url: p.destinationUrl, connectorId: p.connectorId } : null;

export function publicPublication(p: Full, check?: DestinationCheck | null) {
  const { userId: _u, leaseUntil: _l, deviceId: _d, ...rest } = p;
  return {
    ...rest,
    destination: destinationOf(p),
    media: p.media.map((m) => ({ ...publicMedia(m.asset), caption: m.caption, altText: m.altText, uploaded: Boolean(m.remoteId), error: m.error, warnings: check ? warningsFor(m.asset, check.limits) : [] })),
    check: check ? { capabilities: check.capabilities, way: check.way, ready: check.ready, reason: check.reason, fix: check.fix, needsComputer: check.needsComputer, media: check.media } : null,
  };
}

async function find(userId: string, id: string): Promise<Full> {
  const p = await prisma.publication.findFirst({ where: { id, userId }, include: withMedia });
  if (!p) throw notFound('Publicación');
  return p;
}

async function move(p: Pick<Publication, 'id' | 'userId'>, data: Prisma.PublicationUncheckedUpdateInput & { status: PublicationStatus }): Promise<Full> {
  const row = await prisma.publication.update({ where: { id: p.id }, data, include: withMedia });
  await publishEvent(p.userId, { type: 'publication', publicationId: p.id, status: data.status });
  if (row.missionId) await wakeMission(row.missionId);
  return row;
}

/** The place, with what Juanita already knows about it. Never somebody else's group. */
async function resolve(userId: string, d: z.infer<typeof destinationInput>): Promise<Destination> {
  const base = { type: d.type, id: null, name: d.name ?? null, url: d.url ?? null, connectorId: null };
  switch (d.type) {
    case 'facebook_page':
      if (!d.id && !d.url) throw badRequest('Elige una de tus Páginas');
      if (d.connectorId && !(await prisma.connectorAccount.count({ where: { id: d.connectorId, userId, type: 'facebook_pages' } }))) throw notFound('Conector');
      return { ...base, id: d.id ?? null, connectorId: d.connectorId ?? null };
    case 'facebook_group': {
      const saved = d.id ? await prisma.facebookGroup.findFirst({ where: { id: d.id, userId } }) : null;
      if (d.id && !saved) throw notFound('Grupo');
      const url = groupUrl(saved?.url ?? d.url ?? '');
      if (!url) throw badRequest('Falta el enlace del grupo (https://www.facebook.com/groups/…)');
      const known = saved ?? (await prisma.facebookGroup.findMany({ where: { userId } })).find((g) => groupUrl(g.url) === url);
      return { ...base, id: known?.id ?? null, name: known?.name ?? d.name ?? url.split('/').at(-1)!, url };
    }
    case 'facebook_profile':
      return { ...base, name: 'Mi perfil', url: PROFILE_URL };
    case 'telegram_channel': {
      const chat = (await telegramChats(userId)).find((c) => c.id === d.id);
      if (!chat) throw badRequest('Elige uno de tus canales de Telegram');
      return { ...base, id: chat.id, name: chat.title, url: chatUrl(chat), connectorId: chat.connectorId };
    }
    default:
      return base;
  }
}
const inTelegram = (p: Pick<Publication, 'destinationType'>) => p.destinationType === 'telegram_channel';
/** Where the person has to look. */
const siteOf = (p: Pick<Publication, 'destinationType'>) => (inTelegram(p) ? 'Telegram' : 'Facebook');

const fields = (d: Destination | null) => ({ destinationType: d?.type ?? null, destinationId: d?.id ?? null, destinationName: d?.name ?? null, destinationUrl: d?.url ?? null, connectorId: d?.connectorId ?? null });
const restingStatus = (photos: number): PublicationStatus => (photos ? 'media_ready' : 'draft_created');

export async function createPublication(userId: string, input: z.infer<typeof publicationInput>, by: 'user' | 'agent' = 'user', step?: { missionId: string; stepId: string }): Promise<Full> {
  const assets = await ownMedia(userId, input.media.map((m) => m.id));
  if (!input.text.trim() && !assets.length) throw badRequest('Escribe algo o adjunta una foto');
  if (input.conversationId && !(await prisma.conversation.count({ where: { id: input.conversationId, userId } }))) throw notFound('Conversación');
  const destination = input.destination ? await resolve(userId, input.destination) : null;
  const status = restingStatus(assets.length);
  const p = await prisma.publication.create({
    data: {
      userId,
      conversationId: input.conversationId ?? null,
      ...fields(destination),
      text: input.text.trim(),
      category: input.category ?? null,
      status,
      createdBy: by,
      ...step,
      media: { create: assets.map((a, position) => ({ assetId: a.id, position, caption: input.media.find((m) => m.id === a.id)!.caption || null, altText: input.media.find((m) => m.id === a.id)!.altText || null })) },
    },
    include: withMedia,
  });
  await recordActivity({ userId, type: 'publication.created', summary: `Publicación preparada${destination?.name ? ` para ${destination.name}` : ''}${assets.length ? ` con ${assets.length} foto(s)` : ''}`, details: { publicationId: p.id } });
  await publishEvent(userId, { type: 'publication', publicationId: p.id, status });
  return p;
}

/** Any change makes a new version, and what was waiting for approval has to be approved again. */
export async function updatePublication(userId: string, id: string, input: z.infer<typeof publicationChange>): Promise<Full> {
  const p = await find(userId, id);
  if (PUBLICATION_LOCKED.includes(p.status as PublicationStatus)) throw conflict(p.status === 'published' ? 'Ya está publicada. Haz una copia para cambiarla.' : 'Se está publicando ahora mismo. Espera a que termine.');
  if (maybeOut(p)) throw conflict('Dime primero si llegó a salir: «Sí, salió» o «No salió».');
  if (input.version !== undefined && input.version !== p.version) throw conflict('Esta publicación cambió mientras la mirabas. Ábrela otra vez.');
  const assets = input.media && (await ownMedia(userId, input.media.map((m) => m.id)));
  const text = input.text?.trim() ?? p.text;
  const photos = assets?.length ?? p.media.length;
  if (!text && !photos) throw badRequest('Escribe algo o deja una foto');
  const destination = input.destination === undefined ? undefined : input.destination ? await resolve(userId, input.destination) : null;
  // What Meta already has belongs to one Page: it is no use in another.
  const moved = destination !== undefined && (destination?.type !== p.destinationType || destination?.id !== p.destinationId);
  if (p.approvalId) await prisma.approval.updateMany({ where: { id: p.approvalId, status: 'pending' }, data: { status: 'expired', error: 'La publicación cambió' } });
  await prisma.$transaction(async (tx) => {
    const status = restingStatus(photos);
    const claimed = await tx.publication.updateMany({
      where: { id, version: p.version, status: { notIn: [...PUBLICATION_LOCKED] } },
      data: { ...(destination === undefined ? {} : fields(destination)), text, ...(input.category === undefined ? {} : { category: input.category }), status, approvalId: null, error: null, note: null, way: null, mode: null, version: { increment: 1 } },
    });
    if (!claimed.count) throw conflict('Esta publicación cambió mientras la mirabas. Ábrela otra vez.');
    if (assets) {
      const kept = new Map(p.media.map((m) => [m.assetId, m.remoteId]));
      await tx.publicationMedia.deleteMany({ where: { publicationId: id } });
      await tx.publicationMedia.createMany({
        data: assets.map((a, position) => {
          const m = input.media!.find((x) => x.id === a.id)!;
          return { publicationId: id, assetId: a.id, position, caption: m.caption || null, altText: m.altText || null, remoteId: moved ? null : (kept.get(a.id) ?? null) };
        }),
      });
    } else if (moved) await tx.publicationMedia.updateMany({ where: { publicationId: id }, data: { remoteId: null } });
  });
  const row = await find(userId, id);
  await publishEvent(userId, { type: 'publication', publicationId: id, status: row.status as PublicationStatus });
  return row;
}

export async function deletePublication(userId: string, id: string) {
  const p = await find(userId, id);
  if (['ready_to_publish', 'publishing'].includes(p.status)) throw conflict('Se está publicando ahora mismo. Páralo o espera a que termine.');
  if (p.approvalId) await prisma.approval.updateMany({ where: { id: p.approvalId, status: 'pending' }, data: { status: 'expired', error: 'Borraste la publicación' } });
  await prisma.publication.delete({ where: { id } });
  await recordActivity({ userId, type: 'publication.deleted', summary: `Borraste de Juanita una publicación${p.destinationName ? ` para ${p.destinationName}` : ''}` });
}

export const getPublication = find;
export const listPublications = (userId: string, where: Prisma.PublicationWhereInput = {}) => prisma.publication.findMany({ where: { ...where, userId }, orderBy: { updatedAt: 'desc' }, take: 100, include: withMedia });

export async function checkPublication(userId: string, id: string) {
  const p = await find(userId, id);
  const d = destinationOf(p);
  return { publication: p, check: d ? await checkDestination(userId, d) : null };
}

/* ------------------------------ Before publishing ------------------------------ */

const sameWords = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/** The same text in the same place, already out or on its way. */
async function twin(p: Full): Promise<Publication | null> {
  const others = await prisma.publication.findMany({
    where: {
      userId: p.userId,
      id: { not: p.id },
      destinationType: p.destinationType,
      ...(p.destinationType === 'facebook_page' || inTelegram(p) ? { destinationId: p.destinationId } : { destinationUrl: p.destinationUrl }),
      updatedAt: { gt: new Date(Date.now() - 7 * DAY) },
      OR: [{ status: { in: ['ready_to_publish', 'publishing', 'published'] } }, { status: { in: ['user_assistance_required', 'partially_completed'] }, attemptedAt: { not: null } }],
    },
    include: { media: true },
  });
  const photos = (m: { assetId: string }[]) => m.map((x) => x.assetId).sort().join();
  return others.find((o) => sameWords(o.text) === sameWords(p.text) && (p.text || photos(o.media) === photos(p.media))) ?? null;
}

const mediaPayload = (p: Full) => p.media.map((m) => ({ id: m.assetId, sha256: m.asset.sha256, name: m.asset.name, caption: m.caption, altText: m.altText }));

/** The request for approval, with exactly what will go out. */
async function ask(p: Full, check: DestinationCheck, opts: { runId?: string | null; byPerson?: boolean; why?: string; ordered?: boolean; hold?: boolean } = {}): Promise<Approval> {
  const official = check.way === 'api';
  const telegram = official && inTelegram(p);
  const connector = p.connectorId ? await prisma.connectorAccount.findFirst({ where: { id: p.connectorId, userId: p.userId } }) : null;
  const where = p.destinationName ?? p.destinationUrl ?? p.destinationId ?? 'Facebook';
  const photos = p.media.length ? ` con ${p.media.length} foto${p.media.length > 1 ? 's' : ''}` : '';
  return proposeAction({
    userId: p.userId,
    runId: opts.runId,
    byPerson: opts.byPerson,
    ordered: opts.ordered,
    hold: opts.hold,
    why: opts.why,
    missionId: p.missionId ?? undefined,
    stepId: p.stepId ?? undefined,
    connectorId: official ? p.connectorId : null,
    action: telegram ? TELEGRAM_PUBLISH : official ? PAGE_PUBLISH : BROWSER_PUBLISH,
    title: `Publicar en ${where}${photos}`,
    targetAccount: connector?.label ?? 'Tu cuenta de Facebook, en tu navegador',
    destination: telegram ? `Telegram: ${where}` : official ? `Página de Facebook: ${where}` : (p.destinationUrl ?? where),
    payload: {
      publicationId: p.id,
      publicationVersion: p.version,
      message: p.text,
      ...(telegram ? { chatId: p.destinationId } : official ? { pageId: p.destinationId } : { url: p.destinationUrl }),
      media: mediaPayload(p),
      ...(p.category ? { category: p.category } : {}),
    },
    consequences: telegram
      ? 'Tu bot lo publica una vez, con el texto y las fotos que ves aquí. Lo ve quien esté en el canal; después se puede borrar desde Telegram.'
      : official
      ? 'Se publica una vez en la Página, con el texto y las fotos que ves aquí. Lo ve todo el mundo; después se puede borrar desde Facebook.'
      : 'Juanita abre el cuadro en tu navegador, escribe el texto, pone las fotos y pulsa «Publicar» una sola vez. No es una vía oficial de Meta: publicar mucho o muy seguido puede limitar tu cuenta.',
    supported: official,
    expiresInHours: 72,
  });
}

/** Fills in the Page's connector when only the Page is known, so that what is approved is exact. */
async function withConnector(p: Full, check: DestinationCheck): Promise<Full> {
  if (check.way !== 'api' || p.connectorId || inTelegram(p)) return p;
  const mine = (await pagesOf(p.userId)).found.find((f) => f.page.id === p.destinationId);
  return prisma.publication.update({ where: { id: p.id }, data: { connectorId: mine?.connector.id ?? null, destinationName: p.destinationName ?? mine?.page.name ?? null }, include: withMedia });
}

/** Sent, or maybe sent: nobody touches it until the person says what they see there. */
const maybeOut = (p: Publication) => (p.way === 'browser' || inTelegram(p)) && p.mode === 'publish' && Boolean(p.attemptedAt) && ['user_assistance_required', 'partially_completed'].includes(p.status);
const CHECKING_MS = 2 * 60_000;

/**
 * Checks everything that has to be true before publishing and hands it over to `then`. Meanwhile the
 * publication is taken: pressing the button twice, or in two places, does it once.
 */
async function checking<T>(userId: string, id: string, opts: { version?: number; again?: boolean; mode: 'prepare' | 'publish' }, then: (p: Full, check: DestinationCheck) => Promise<T>): Promise<T> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.automationStopped) throw new AppError(423, 'automation_stopped', 'La parada de emergencia está activa. Reanuda las automatizaciones para publicar.');
  const p = await find(userId, id);
  if (opts.version !== undefined && opts.version !== p.version) throw conflict('Esta publicación cambió mientras la mirabas. Mírala otra vez antes de publicar.');
  if (p.status === 'published') throw conflict('Ya está publicada.');
  if (PUBLICATION_LOCKED.includes(p.status as PublicationStatus) || (p.status === 'destination_checking' && p.updatedAt.getTime() > Date.now() - CHECKING_MS)) throw conflict('Ya se está publicando.');
  if (p.status === 'waiting_approval' && p.approvalId) {
    const leaving = await prisma.approval.count({ where: { id: p.approvalId, status: { in: ['approved', 'executing'] }, decidedAt: { gt: new Date(Date.now() - CHECKING_MS) } } });
    if (leaving) throw conflict('Ya se está publicando.');
  }
  if (maybeOut(p)) throw new AppError(409, 'unknown_outcome', p.status === 'partially_completed' ? 'Ya está enviada y espera a un administrador del grupo. Si la rechazaron, dime «No salió» y la repito.' : `No sé si la última vez llegó a salir. Míralo en ${siteOf(p)} y dime «Sí, salió» o «No salió» antes de repetir.`);
  const d = destinationOf(p);
  if (!d) throw badRequest('Elige dónde publicarla');
  if (!p.text && !p.media.length) throw badRequest('Escribe algo o adjunta una foto');
  if (inTelegram(p)) {
    const most = p.media.length ? CAPTION_LENGTH : TEXT_LENGTH;
    if (p.text.length > most) throw badRequest(`En Telegram caben ${most} letras${p.media.length ? ' con fotos' : ''}, y esta tiene ${p.text.length}. Acórtala.`);
  }

  const taken = await prisma.publication.updateMany({ where: { id, version: p.version, status: p.status, updatedAt: p.updatedAt }, data: { status: 'destination_checking' } });
  if (!taken.count) throw conflict('Ya se está publicando.');
  await publishEvent(userId, { type: 'publication', publicationId: id, status: 'destination_checking' });
  try {
    const check = await checkDestination(userId, d);
    if (opts.mode === 'publish' && !opts.again) {
      const other = await twin(p);
      if (other) throw new AppError(409, 'duplicate', `Esto mismo ya ${other.status === 'published' ? 'se publicó' : 'está en marcha'} en ${p.destinationName ?? 'ese sitio'} hace poco. ¿Quieres publicarlo otra vez?`, { publicationId: other.id });
    }
    if (opts.mode === 'publish' && check.way === 'browser') {
      if (!config.BROWSER_POSTS_PER_DAY) throw new AppError(403, 'browser_posts_off', 'En este servidor está apagado publicar desde el navegador. Puedes usar «Preparar en Facebook» y pulsar tú.');
      const today = await prisma.publication.count({ where: { userId, way: 'browser', mode: 'publish', attemptedAt: { gt: new Date(Date.now() - DAY) } } });
      if (today >= config.BROWSER_POSTS_PER_DAY) throw new AppError(429, 'enough_today', `Hoy ya publiqué ${today} veces desde tu navegador. Paro aquí para que Facebook no te limite la cuenta.`);
    }
    if (opts.mode === 'publish' && inTelegram(p)) {
      const today = await prisma.publication.count({ where: { userId, destinationType: p.destinationType, attemptedAt: { gt: new Date(Date.now() - DAY) } } });
      if (today >= config.TELEGRAM_POSTS_PER_DAY) throw new AppError(429, 'enough_today', `Hoy ya publiqué ${today} veces en Telegram, que es el tope de este servidor.`);
    }
    return await then(await withConnector(p, check), check);
  } catch (err) {
    const back = (['failed', 'user_assistance_required', 'partially_completed'].includes(p.status) ? p.status : restingStatus(p.media.length)) as PublicationStatus;
    const r = await prisma.publication.updateMany({ where: { id, status: 'destination_checking' }, data: { status: back } });
    if (r.count) await publishEvent(userId, { type: 'publication', publicationId: id, status: back });
    throw err;
  }
}

const cannot = (check: DestinationCheck) => new AppError(409, `needs_${check.fix ?? 'person'}`, check.reason, { fix: check.fix, capabilities: check.capabilities });
const possible = (check: DestinationCheck) => check.way !== 'by_hand' && (check.way === 'browser' || check.ready);

/**
 * The person pressed "Publish now" looking at this version: that is the approval, of this text with these
 * photos in this place, once.
 */
export async function publishNow(userId: string, id: string, opts: { version?: number; again?: boolean } = {}, ip?: string): Promise<Full> {
  await checking(userId, id, { ...opts, mode: 'publish' }, async (p, check) => {
    if (!possible(check)) throw cannot(check);
    // A card that was waiting for the same: it is answered here.
    const pending = p.approvalId ? await prisma.approval.findFirst({ where: { id: p.approvalId, userId, status: 'pending', expiresAt: { gt: new Date() } } }) : null;
    const a = pending ?? (await ask(p, check, { byPerson: true }));
    // It is seen waiting only once it is approved: another press in between would take it from this one.
    await approveAndExecute(userId, a.id, ip, a.version, () => move(p, { status: 'waiting_approval', approvalId: a.id }));
  });
  return find(userId, id);
}

/**
 * Whether «Facebook automático», or their permission for Telegram, can let this one out: the person ordered it with their own words, it goes to
 * one of their places, and it has no phone, price or link that did not come from them.
 */
async function onOrder(p: Full, words: string): Promise<{ ordered: boolean; hold?: boolean; why?: string }> {
  if (onlyStatus(words, p.destinationName ?? '')) return { ordered: false, hold: true, why: `Me hablaste de tu estado de WhatsApp, y esto va a ${siteOf(p)}. Míralo antes de que salga.` };
  const given = await givenByPerson(p.userId, { conversationId: p.conversationId, words });
  const odd = notFromPerson(p.text, given);
  // In a group or in their profile, not even an authorization for that very place lets these out.
  if (odd.length) return { ordered: false, hold: p.destinationType !== 'facebook_page', why: `Lleva ${odd.map((o) => `«${o}»`).join(', ')} y eso no me lo diste tú. Míralo antes de que salga.` };
  if (inTelegram(p)) {
    const rule = ordersTelegram(words) ? await wideRule(p.userId, ON_TELEGRAM) : null;
    if (!rule) return { ordered: false };
    const today = await usedWith(p.userId, ON_TELEGRAM);
    return today >= rule.perDay ? { ordered: false, why: `Hoy ya salieron ${today} solas en Telegram, que es el tope que pusiste.` } : { ordered: true };
  }
  const rule = askedFor(words) === 'publish' ? await facebookRule(p.userId) : null;
  if (!rule) return { ordered: false };
  const place = placeOf({ url: p.destinationUrl, pageId: p.destinationType === 'facebook_page' && p.destinationId });
  if (!asObject<Conditions>(rule.conditions).places?.includes(place)) return { ordered: false, why: `En «Facebook automático» no diste permiso para ${{ groups: 'grupos', profile: 'tu perfil', pages: 'Páginas' }[place]}.` };
  const today = await usedOnFacebook(p.userId);
  if (today >= rule.perDay) return { ordered: false, why: `Hoy ya salieron ${today} solas, que es el tope que pusiste en «Facebook automático».` };
  // Their groups are in what they gave, and also the one whose link they wrote.
  if (p.destinationType === 'facebook_group' && !given.toLowerCase().includes(p.destinationUrl!.replace(/^https:\/\/www\./, '').toLowerCase())) return { ordered: false, why: 'No tengo apuntado que ya estés en ese grupo.' };
  return { ordered: true };
}

/**
 * The assistant asks for it. It only goes out alone if a bounded authorization of the person covers it.
 * `words`: what the person wrote themselves when they ordered it.
 */
export async function proposePublication(userId: string, id: string, opts: { runId?: string | null; why?: string; words?: string | null } = {}): Promise<{ publication: Full; check: DestinationCheck; approval: Approval | null }> {
  return checking(userId, id, { mode: 'publish' }, async (p, check) => {
    if (!possible(check)) return { publication: await move(p, { status: restingStatus(p.media.length), note: check.reason }), check, approval: null };
    await move(p, { status: 'waiting_approval' });
    const order = await onOrder(p, opts.words ?? '');
    const approval = await ask(p, check, { runId: opts.runId, ordered: order.ordered, hold: order.hold, why: order.why ?? opts.why });
    await prisma.publication.update({ where: { id }, data: { approvalId: approval.id } });
    return { publication: await find(userId, id), check, approval };
  });
}

/** Leaves it written in Facebook, with its photos, without publishing it. */
export async function prepareInBrowser(userId: string, id: string, opts: { version?: number } = {}): Promise<Full> {
  return checking(userId, id, { ...opts, mode: 'prepare' }, async (p, check) => {
    // A connected Page is not prepared in the browser: what there is to see is already in Juanita.
    if (check.way === 'api') throw check.ready ? badRequest('Esto se publica directamente. Revísalo aquí y pulsa «Publicar ahora».') : cannot(check);
    if (check.way === 'by_hand') throw cannot(check);
    if (p.approvalId) await prisma.approval.updateMany({ where: { id: p.approvalId, status: 'pending' }, data: { status: 'expired', error: 'Elegiste prepararla tú en Facebook' } });
    return toBrowser(p, 'prepare');
  });
}

async function toBrowser(p: Pick<Publication, 'id' | 'userId'>, mode: 'prepare' | 'publish') {
  const row = await move(p, { status: 'ready_to_publish', way: 'browser', mode, deviceId: null, leaseUntil: new Date(Date.now() + QUEUE_MS), error: null, note: null });
  await publishEvent(p.userId, { type: 'browser', change: 'job' });
  return row;
}

/* ------------------------------ What the person decides on the approval card ------------------------------ */

const idIn = (a: Approval) => (a.payload as { publicationId?: string }).publicationId;
const follower = {
  async rejected(a: Approval) {
    const p = idIn(a) && (await prisma.publication.findFirst({ where: { id: idIn(a), userId: a.userId, status: 'waiting_approval' }, include: { media: true } }));
    if (p) await move(p, { status: restingStatus(p.media.length), approvalId: null });
  },
  /** Corrected on the card: the publication says the same, and whoever was looking at the old text looks again. */
  async edited(a: Approval) {
    const payload = a.payload as { message?: string };
    if (!idIn(a) || payload.message === undefined) return;
    const [p] = await prisma.publication.updateManyAndReturn({ where: { id: idIn(a), userId: a.userId, status: 'waiting_approval' }, data: { text: payload.message, version: { increment: 1 } } });
    if (p) await prisma.approval.update({ where: { id: a.id }, data: { payload: { ...payload, publicationVersion: p.version } } });
  },
};
followAction(PAGE_PUBLISH, follower);
followAction(TELEGRAM_PUBLISH, follower);
followAction(BROWSER_PUBLISH, {
  ...follower,
  async approved(a) {
    const { publicationVersion } = a.payload as { publicationVersion?: number };
    const p = idIn(a) && (await prisma.publication.findFirst({ where: { id: idIn(a), userId: a.userId, version: publicationVersion, status: 'waiting_approval' } }));
    if (!p) {
      await finishApproval(a.id, { status: 'failed', error: 'La publicación cambió después de pedirte permiso' });
      throw conflict('La publicación cambió después de pedirte permiso. Mírala otra vez.');
    }
    await prisma.publication.update({ where: { id: p.id }, data: { approvalId: a.id } });
    await toBrowser(p, 'publish');
  },
});

/** Tells the conversation where it was asked for how it ended. A mission tells it all together when it ends. */
const tell = (p: Publication, content: string) => (p.missionId ? undefined : tellConversation(p.userId, p.conversationId, content));

async function published(p: Publication, how: { postId?: string | null; postUrl?: string | null; verifiedBy: 'api' | 'screen' | 'person' | null; note?: string | null }): Promise<Full> {
  const row = await move(p, { status: 'published', publishedAt: new Date(), error: null, note: how.note ?? null, postId: how.postId ?? p.postId, postUrl: how.postUrl ?? p.postUrl, verifiedBy: how.verifiedBy, leaseUntil: null });
  await recordActivity({ userId: p.userId, type: 'publication.published', summary: `Publicado en ${p.destinationName ?? siteOf(p)}`, connector: p.way === 'browser' ? 'browser' : inTelegram(p) ? 'telegram' : 'facebook_pages', details: { publicationId: p.id, postId: row.postId, url: row.postUrl, verifiedBy: how.verifiedBy } });
  if (p.destinationType === 'facebook_group' && p.destinationUrl && how.verifiedBy) await noteMember(p.userId, [{ title: p.destinationName ?? 'Grupo', url: p.destinationUrl }]);
  const seen = { api: inTelegram(p) ? '[Verificado] Telegram la aceptó y le dio su número.' : '[Verificado] Meta la muestra publicada.', screen: '[Verificado] La vi publicada en tu navegador.', person: '[Dado por ti] Me dijiste que salió.' };
  await tell(p, `✅ Publicado en ${p.destinationName ?? siteOf(p)}.${how.verifiedBy ? ` ${seen[how.verifiedBy]}` : ''}${how.note ? ` ${how.note}` : ''}${row.postUrl ? `\n\n${row.postUrl}` : ''}`);
  return row;
}

/* ------------------------------ Facebook Pages: the official API ------------------------------ */

/** Looks in the Page for a post that may have come out although the answer got lost. */
async function lostPost(g: GraphClient, page: FbPage, text: string, since: Date) {
  const posts = await g.pagePosts(page, 25);
  return posts.find((x) => sameWords(x.message ?? '') === sameWords(text) && new Date(x.created_time).getTime() > since.getTime() - 60_000) ?? null;
}

async function confirmPagePost(g: GraphClient, page: FbPage, p: Full, postId: string, photos: number) {
  let note: string | null = null;
  let url: string | null = null;
  let seen = false;
  try {
    const post = await g.post(page, postId);
    url = post.permalink_url ?? null;
    seen = sameWords(post.message ?? '') === sameWords(p.text);
    if (!seen) note = 'El texto que muestra Meta no es igual al que enviamos: míralo.';
    else if (post.photos !== undefined && post.photos < photos) note = `Meta muestra ${post.photos} de ${photos} fotos: míralo.`;
  } catch (err) {
    note = `Meta la aceptó y dio su número (${postId}), pero no he podido volver a leerla: ${errorMessage(err)}`;
  }
  await published(p, { postId, postUrl: url ?? `https://www.facebook.com/${postId}`, verifiedBy: seen ? 'api' : null, note });
  return { id: postId, url, verified: seen, photos };
}

registerActionExecutor(PAGE_PUBLISH, async (payload, c: ConnectorAccount | null) => {
  const g = graphClient(requireConnector(c, 'facebook_pages'));
  const { pageId, message, publicationId, publicationVersion } = payload as { pageId: string; message: string; publicationId?: string; publicationVersion?: number };
  const page = (await g.pages()).find((x) => x.id === pageId);
  if (!page) throw new Error('La página ya no está disponible para esta cuenta');
  if (!publicationId) return g.publishPagePost(page, String(message)); // a text of a mission or a draft, on its own

  // Only one attempt at a time, and only of the version that was approved.
  const claimed = await prisma.publication.updateMany({ where: { id: publicationId, userId: c!.userId, version: publicationVersion, status: 'waiting_approval' }, data: { status: 'publishing', way: 'api', mode: 'publish', text: String(message), attempts: { increment: 1 }, error: null, note: null } });
  if (!claimed.count) throw conflict('La publicación cambió o ya se está publicando');
  let p = await find(c!.userId, publicationId);
  await publishEvent(p.userId, { type: 'publication', publicationId, status: 'publishing' });
  try {
    if (p.attemptedAt) {
      const lost = await lostPost(g, page, p.text, p.attemptedAt);
      if (lost) return await confirmPagePost(g, page, p, lost.id, p.media.length);
    }
    const { limits } = await checkDestination(p.userId, destinationOf(p)!);
    let failures = 0;
    for (const m of p.media) {
      if (m.remoteId) continue;
      try {
        const file = await publishable(m.assetId, limits);
        const remoteId = await g.uploadPagePhoto(page, { name: m.asset.name, ...file }, m);
        await prisma.publicationMedia.update({ where: { id: m.id }, data: { remoteId, error: null } });
      } catch (err) {
        failures++;
        await prisma.publicationMedia.update({ where: { id: m.id }, data: { error: redactString(errorMessage(err)).slice(0, 300) } });
      }
    }
    p = await find(p.userId, p.id);
    if (failures) {
      const up = p.media.length - failures;
      const why = p.media.find((m) => m.error)?.error;
      if (up) await move(p, { status: 'partially_completed' });
      throw new Error(`${up ? `Subí ${up} de ${p.media.length} fotos` : 'No pude subir las fotos'} y no la publiqué incompleta. ${why ?? ''} Vuelve a intentarlo: las que ya subieron no se repiten.`);
    }
    await prisma.publication.update({ where: { id: p.id }, data: { attemptedAt: new Date() } });
    let id: string;
    try {
      id = (await g.publishPagePost(page, p.text, p.media.map((m) => m.remoteId!))).id;
    } catch (err) {
      if (err instanceof GraphError && err.status < 500) {
        // Meta said no: nothing came out. A photo that it no longer has goes up again next time.
        await prisma.publication.update({ where: { id: p.id }, data: { attemptedAt: null } });
        if (err.code === 100) await prisma.publicationMedia.updateMany({ where: { publicationId: p.id }, data: { remoteId: null } });
        throw err;
      }
      await new Promise((r) => setTimeout(r, 2000));
      const lost = await lostPost(g, page, p.text, new Date(Date.now() - 120_000)).catch(() => null);
      if (!lost) throw new Error('Meta no contestó y no veo la publicación en la Página. Si lo intentas otra vez, primero miraré si salió, para no repetirla.');
      id = lost.id;
    }
    return await confirmPagePost(g, page, p, id, p.media.length);
  } catch (err) {
    const error = redactString(errorMessage(err)).slice(0, 500);
    const now = await find(p.userId, p.id);
    if (now.status !== 'published') await move(p, { status: now.status === 'partially_completed' ? 'partially_completed' : 'failed', error });
    await tell(p, `❌ No se publicó en ${p.destinationName ?? 'la Página'}. ${error}`);
    throw err;
  }
});

/* ------------------------------ Telegram: the person's bot ------------------------------ */

registerActionExecutor(TELEGRAM_PUBLISH, async (payload, c: ConnectorAccount | null) => {
  const connector = requireConnector(c, 'telegram');
  const { chatId, message, publicationId, publicationVersion } = payload as { chatId: string; message: string; publicationId: string; publicationVersion: number };
  const chat = chatsOf(connector).find((x) => x.id === chatId);
  const claimed = await prisma.publication.updateMany({ where: { id: publicationId, userId: connector.userId, version: publicationVersion, status: 'waiting_approval' }, data: { status: 'publishing', way: 'api', mode: 'publish', text: String(message), attempts: { increment: 1 }, attemptedAt: null, error: null, note: null } });
  if (!claimed.count) throw conflict('La publicación cambió o ya se está publicando');
  const p = await find(connector.userId, publicationId);
  await publishEvent(p.userId, { type: 'publication', publicationId, status: 'publishing' });
  try {
    if (!chat) throw new Error('Ese canal ya no está en Conexiones → Telegram.');
    const photos = await Promise.all(p.media.map(async (m) => ({ name: m.asset.name, ...(await publishable(m.assetId, TELEGRAM_LIMITS)) })));
    await prisma.publication.update({ where: { id: p.id }, data: { attemptedAt: new Date() } });
    const id = await telegramClient(connector).publish(chatId, p.text, photos);
    const url = messageUrl(chat, id);
    await published(p, { postId: String(id), postUrl: url, verifiedBy: 'api' });
    return { id, url, verified: true, photos: photos.length };
  } catch (err) {
    const now = await find(p.userId, p.id);
    if (now.status === 'published') throw err;
    // Telegram said no, or it was never reached: nothing came out. With anything else, nobody knows.
    const out = Boolean(now.attemptedAt) && !(err instanceof TelegramError && err.status < 500) && !(err instanceof NetworkError && !wasSent(err));
    if (out) {
      const note = 'Telegram no contestó y no sé si llegó a salir. Míralo en tu canal y dímelo.';
      await move(p, { status: 'user_assistance_required', error: null, note });
      await tell(p, `❓ ${p.destinationName ?? 'Telegram'}: ${note}`);
      throw new Error(note);
    }
    const error = redactString(errorMessage(err)).slice(0, 500);
    await move(p, { status: 'failed', attemptedAt: null, error });
    await tell(p, `❌ No se publicó en ${p.destinationName ?? 'Telegram'}. ${error}`);
    throw err;
  }
});

/* ------------------------------ Groups and profile: the person's browser ------------------------------ */

/** Whether this browser could take one now: there is one waiting, and none under way. */
export async function publicationReady(device: BrowserDevice): Promise<boolean> {
  if (!versionAtLeast(device.version, COMPOSER_VERSION)) return false;
  const all = await prisma.publication.findMany({ where: { userId: device.userId, way: 'browser', status: { in: ['ready_to_publish', 'publishing'] } }, select: { status: true } });
  return all.length > 0 && all.every((p) => p.status === 'ready_to_publish');
}

/** The next publication for this browser. `last` is the last one that reached it: any other got lost on the way. */
export async function claimForBrowser(device: BrowserDevice, last?: string) {
  if (!versionAtLeast(device.version, COMPOSER_VERSION)) return null;
  await prisma.publication.updateMany({ where: { deviceId: device.id, status: 'publishing', way: 'browser', ...(last ? { id: { not: last } } : {}) }, data: { status: 'ready_to_publish', deviceId: null, attemptedAt: null, attempts: { decrement: 1 }, leaseUntil: new Date(Date.now() + QUEUE_MS) } });
  const busy = await prisma.publication.count({ where: { userId: device.userId, status: 'publishing', way: 'browser' } });
  if (busy) return null; // one at a time
  const next = await prisma.publication.findFirst({ where: { userId: device.userId, status: 'ready_to_publish', way: 'browser' }, orderBy: { updatedAt: 'asc' }, include: withMedia });
  if (!next) return null;
  const now = new Date();
  const r = await prisma.publication.updateMany({ where: { id: next.id, status: 'ready_to_publish' }, data: { status: 'publishing', deviceId: device.id, attempts: { increment: 1 }, leaseUntil: new Date(now.getTime() + LEASE_MS), ...(next.mode === 'publish' ? { attemptedAt: now } : {}) } });
  if (!r.count) return null;
  await publishEvent(device.userId, { type: 'publication', publicationId: next.id, status: 'publishing' });
  return {
    id: next.id,
    /** Its mission works in a tab of its own. */
    missionId: next.missionId,
    mode: next.mode as 'prepare' | 'publish',
    text: next.text,
    destination: { type: next.destinationType, name: next.destinationName, url: next.destinationUrl },
    photos: next.media.map((m) => ({ name: m.asset.name.replace(/\.\w+$/, ''), url: mediaUrl(m.assetId, 'publish'), altText: m.altText })),
  };
}

export const browserOutcome = z.object({
  /** published: seen in the page. sent: accepted, waiting for the group's admins. prepared: written, not sent.
   *  not_done: it did not get to press. uncertain: it pressed, or was about to, and did not see the result. */
  outcome: z.enum(['published', 'sent', 'prepared', 'not_done', 'uncertain']),
  code: z.string().max(40).nullish(),
  detail: z.string().max(500).nullish(),
  postUrl: facebookUrl.nullish().catch(null),
});

export async function finishInBrowser(device: BrowserDevice, id: string, r: z.infer<typeof browserOutcome>) {
  const p = await prisma.publication.findFirst({ where: { id, userId: device.userId, deviceId: device.id }, include: withMedia });
  if (!p) throw notFound('Publicación');
  // After leaving it ready, the extension also says if it sees the person publish it.
  const waiting = p.status === 'publishing' || (p.status === 'user_assistance_required' && ['published', 'sent'].includes(r.outcome));
  if (!waiting) return { ok: true, repeated: true };
  const approval = p.mode === 'publish' ? p.approvalId : null;
  const detail = r.detail ? redactString(r.detail) : null;
  switch (r.outcome) {
    case 'published':
      await published(p, { postUrl: r.postUrl, verifiedBy: 'screen' });
      break;
    case 'sent':
      await move(p, { status: 'partially_completed', leaseUntil: null, error: null, note: 'Enviada. El grupo revisa las publicaciones: saldrá cuando la apruebe un administrador.' });
      await tell(p, `📨 Enviada a ${p.destinationName ?? 'Facebook'}, pero todavía no se ve: la tiene que aprobar un administrador del grupo.`);
      break;
    case 'prepared':
      await move(p, { status: 'user_assistance_required', leaseUntil: null, attemptedAt: null, error: null, note: detail ?? 'Está escrita en Facebook. Falta que pulses «Publicar» allí.' });
      break;
    case 'not_done':
      await move(p, { status: 'failed', leaseUntil: null, attemptedAt: null, error: detail ?? 'No se pudo preparar en Facebook. No se publicó nada.' });
      await tell(p, `❌ No se publicó en ${p.destinationName ?? 'Facebook'}. ${detail ?? ''}`);
      break;
    case 'uncertain':
      await unknown(p, detail);
      break;
  }
  if (approval) {
    const done = r.outcome === 'published' || r.outcome === 'sent';
    await finishApproval(approval, done ? { status: 'executed', result: { url: r.postUrl, outcome: r.outcome } } : { status: 'failed', error: detail ?? 'No se confirmó' });
  }
  return { ok: true };
}

async function unknown(p: Publication, detail?: string | null) {
  await move(p, { status: 'user_assistance_required', leaseUntil: null, error: null, note: `${detail ?? 'Se cortó justo al publicar.'} No sé si llegó a salir: míralo en ${siteOf(p)} y dímelo.` });
  await notify({ userId: p.userId, kind: 'alert', title: 'Mira si salió tu publicación', body: `${p.destinationName ?? siteOf(p)}: no he podido comprobarlo.`, link: '/publications', important: true, dedupeKey: `publication-unknown:${p.id}:${p.attempts}` });
}

/** The person says whether it came out. It is their word, and it is written as such. */
export async function confirmByPerson(userId: string, id: string, b: { published: boolean; url?: string | null }, ip?: string): Promise<Full> {
  const p = await find(userId, id);
  if (['published', 'publishing', 'ready_to_publish'].includes(p.status)) throw conflict('Esta publicación no espera ninguna respuesta');
  await audit({ userId, actor: 'user', action: 'publication.confirmed_by_person', result: 'success', details: { publicationId: id, ...b }, ip });
  if (b.published) return published(p, { postUrl: b.url, verifiedBy: 'person' });
  return move(p, { status: 'failed', attemptedAt: null, note: null, error: 'Me dijiste que no salió. Puedes intentarlo otra vez.' });
}

/** Stops what has not started yet. What a browser has in its hands stops there by itself. */
export async function stopPublications(userId: string): Promise<number> {
  const rows = await prisma.publication.findMany({ where: { userId, status: 'ready_to_publish' }, include: { media: true } });
  for (const p of rows) {
    if (p.approvalId && p.mode === 'publish') await finishApproval(p.approvalId, { status: 'failed', error: 'Lo paraste antes de publicar' });
    await move(p, { status: restingStatus(p.media.length), approvalId: null, way: null, mode: null, leaseUntil: null, note: 'Parada antes de publicar.' });
  }
  return rows.length;
}

/** What a mission had asked for and has not started goes back to being a draft: the mission does not want it now. */
export async function letGo(where: Prisma.PublicationWhereInput, why: string) {
  const rows = await prisma.publication.findMany({ where: { ...where, status: { in: ['waiting_approval', 'ready_to_publish'] } }, include: { media: true } });
  for (const p of rows) {
    const r = await prisma.publication.updateMany({ where: { id: p.id, status: p.status }, data: { status: restingStatus(p.media.length), approvalId: null, way: null, mode: null, leaseUntil: null, note: why } });
    if (!r.count) continue;
    if (p.approvalId) await finishApproval(p.approvalId, { status: 'expired', error: why });
    await publishEvent(p.userId, { type: 'publication', publicationId: p.id, status: restingStatus(p.media.length) });
    if (p.missionId) await wakeMission(p.missionId);
  }
  return rows.length;
}

export async function cancelPublication(userId: string, id: string): Promise<Full> {
  const p = await find(userId, id);
  if (p.status !== 'ready_to_publish') throw conflict(p.status === 'publishing' ? 'Ya está en ello. Usa «Parar todo» si quieres cortarlo.' : 'Esta publicación no está esperando');
  const r = await prisma.publication.updateMany({ where: { id, status: 'ready_to_publish' }, data: { status: restingStatus(p.media.length), approvalId: null, way: null, mode: null, leaseUntil: null } });
  if (!r.count) throw conflict('Ya ha empezado');
  if (p.approvalId && p.mode === 'publish') await finishApproval(p.approvalId, { status: 'failed', error: 'Lo cancelaste antes de publicar' });
  return move(p, { status: restingStatus(p.media.length) });
}

/** A browser that went silent, or a computer that never came: nothing is repeated, the person is told. */
export async function recoverPublications(now = new Date()): Promise<number> {
  const late = await prisma.publication.findMany({ where: { way: 'browser', status: { in: ['publishing', 'ready_to_publish'] }, leaseUntil: { lt: now } } });
  for (const p of late) {
    const fail = (error: string) => (p.approvalId && p.mode === 'publish' ? finishApproval(p.approvalId, { status: 'failed', error }) : undefined);
    if (p.status === 'ready_to_publish') {
      await move(p, { status: 'failed', leaseUntil: null, error: 'Tu ordenador no se conectó a tiempo y no publiqué nada. Púlsalo otra vez cuando lo tengas encendido.' });
      await fail('El ordenador no se conectó a tiempo');
    } else if (p.mode === 'publish') {
      await unknown(p);
      await fail('El navegador dejó de responder');
    } else await move(p, { status: 'failed', leaseUntil: null, error: 'El navegador dejó de responder mientras la preparaba. No se publicó nada.' });
  }
  // The server went off in the middle. In a Page, the next attempt looks first at whether it came out.
  const stuck = await prisma.publication.findMany({ where: { way: 'api', status: 'publishing', updatedAt: { lt: new Date(now.getTime() - 10 * 60_000) } } });
  for (const p of stuck) {
    // What a channel has cannot be looked at. Before sending it, `attemptedAt` was empty.
    if (inTelegram(p) && p.attemptedAt) await unknown(p, 'Juanita se apagó justo al publicar.');
    else await move(p, { status: 'failed', error: inTelegram(p) ? 'Juanita se apagó antes de publicar. No salió nada.' : 'Juanita se apagó a la mitad. Si lo intentas otra vez, primero miraré si llegó a salir.' });
  }
  const half = await prisma.publication.findMany({ where: { status: 'destination_checking', updatedAt: { lt: new Date(now.getTime() - CHECKING_MS) } }, include: { media: true } });
  for (const p of half) await move(p, { status: restingStatus(p.media.length) });
  return late.length + stuck.length;
}
