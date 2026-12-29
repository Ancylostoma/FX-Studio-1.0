import { z } from 'zod';
import { AUTO_PLACES, MAX_PHOTOS } from '@marla/shared';
import { config } from '../config.ts';
import { asObject, prisma } from '../db.ts';
import { AppError } from '../lib/errors.ts';
import { audit, recordActivity } from './audit.ts';
import { facebookRule, MAX_DAYS, ON_FACEBOOK, usedOnFacebook, type Conditions } from './authorizations.ts';
import { publishEvent } from './events.ts';
import { readMyGroups } from './missions/index.ts';
import { letGo } from './publications.ts';
import { telegramLine } from './telegram.ts';
import { whatsappLine } from './whatsapp.ts';
import { allowSite, FACEBOOK, forgetMessages, MESSENGER, revokeSite, sitePermission } from './sites.ts';

/* «Facebook automático»: a permission that the person gives once, with an end date and a limit for each day.
 * With it, when they order something on Facebook, Juanita opens it, reads and publishes without asking again.
 *
 * It is made of two things that already existed: permission to read facebook.com, and an authorization to
 * publish in their places. It does nothing by itself: there has to be an order of the person, with their own
 * words (publications.ts, onOrder). Joining groups and commenting are never part of it. Reading the chats of Messenger
 * is not either: it is a permission apart, that is turned on and off next to this one. */

export const autoInput = z.object({
  perDay: z.number().int().min(1).max(200),
  days: z.number().int().min(1).max(MAX_DAYS),
  places: z.array(z.enum(AUTO_PLACES)).min(1, 'Elige al menos un sitio'),
});

const DAY = 86400_000;
export const pagesRead = (userId: string, now = new Date()) =>
  prisma.browserJob.count({ where: { userId, site: FACEBOOK, kind: 'open', status: { not: 'cancelled' }, createdAt: { gt: new Date(now.getTime() - DAY) } } });

export async function facebookAuto(userId: string) {
  const [rule, usedToday, site, messages, pagesToday, groups] = await Promise.all([
    facebookRule(userId),
    usedOnFacebook(userId),
    sitePermission(userId, FACEBOOK),
    sitePermission(userId, MESSENGER),
    pagesRead(userId),
    prisma.facebookGroup.count({ where: { userId, membership: 'member' } }),
  ]);
  return {
    on: Boolean(rule),
    perDay: rule?.perDay ?? Math.min(5, config.BROWSER_POSTS_PER_DAY),
    places: rule ? (asObject<Conditions>(rule.conditions).places ?? [...AUTO_PLACES]) : [...AUTO_PLACES],
    expiresAt: rule?.expiresAt ?? null,
    usedToday,
    maxPerDay: config.BROWSER_POSTS_PER_DAY,
    reads: Boolean(site),
    /** Until when she may read their chats in Messenger, or null. */
    messagesUntil: messages?.expiresAt ?? null,
    pagesToday,
    pagesPerDay: config.FACEBOOK_PAGES_PER_DAY,
    groups,
  };
}

/** Turns it on, or changes its limits. */
export async function turnOn(userId: string, input: z.infer<typeof autoInput>, ip?: string) {
  if (!config.BROWSER_POSTS_PER_DAY) throw new AppError(403, 'browser_posts_off', 'En este servidor está apagado publicar desde el navegador.');
  const perDay = Math.min(input.perDay, config.BROWSER_POSTS_PER_DAY);
  const before = await facebookRule(userId);
  const conditions = { places: input.places, maxPhotos: MAX_PHOTOS } satisfies Conditions;
  const limits = { perDay, conditions, expiresAt: new Date(Date.now() + input.days * DAY), maxCount: (before?.usedCount ?? 0) + perDay * input.days };
  if (before) await prisma.authorization.update({ where: { id: before.id }, data: limits });
  else await prisma.authorization.create({ data: { userId, ...ON_FACEBOOK, account: '*', title: 'Facebook automático', ...limits } });
  await allowSite(userId, { site: FACEBOOK, level: 'read', days: input.days }, ip);
  await audit({ userId, actor: 'user', action: 'facebook_auto.on', result: 'success', details: { perDay, days: input.days, places: input.places }, ip });
  await recordActivity({ userId, type: 'authorization.created', summary: `Activaste «Facebook automático»: hasta ${perDay} publicaciones al día durante ${input.days} días` });
  // To publish where they say, she needs to know their groups: when it is turned on, she looks at the list by herself.
  if (!before && input.places.includes('groups') && (await prisma.browserDevice.count({ where: { userId, revokedAt: null } }))) await readMyGroups(userId);
  return facebookAuto(userId);
}

export async function turnOff(userId: string, ip?: string) {
  const rules = await prisma.authorization.updateManyAndReturn({ where: { userId, ...ON_FACEBOOK, revokedAt: null }, data: { revokedAt: new Date() }, select: { id: true } });
  const site = await prisma.sitePermission.findFirst({ where: { userId, site: FACEBOOK } });
  if (site) await revokeSite(userId, site.id, ip);
  await forgetMessages(userId, ip);
  // What was going to come out with it and has not started does not come out.
  const approvals = await prisma.approval.findMany({ where: { userId, status: 'approved', authorizationId: { in: rules.map((r) => r.id) } }, select: { id: true } });
  if (approvals.length) await letGo({ userId, approvalId: { in: approvals.map((a) => a.id) } }, 'Apagaste «Facebook automático» antes de publicar.');
  if (rules.length) {
    await audit({ userId, actor: 'user', action: 'facebook_auto.off', result: 'success', ip });
    await recordActivity({ userId, type: 'authorization.revoked', summary: 'Apagaste «Facebook automático»' });
  }
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
  return facebookAuto(userId);
}

/** One line for the assistant, so that she knows what she can do by herself. */
export async function autoLine(userId: string): Promise<string> {
  const a = await facebookAuto(userId);
  const chats = `Leer Messenger: ${a.messagesUntil ? 'permitido' : 'sin permiso todavía; si lo ordena, el encargo lo pide con un botón'}. ${await whatsappLine(userId)} ${await telegramLine(userId)}`;
  if (!a.on) return `${chats} Facebook automático: apagado. Cada publicación espera el visto bueno de la persona. Se activa una vez en Publicaciones → «Facebook automático».`;
  const where = { groups: 'grupos', profile: 'perfil', pages: 'Páginas' };
  return `${chats} Facebook automático: activado hasta el ${a.expiresAt!.toISOString().slice(0, 10)} en ${a.places.map((p) => where[p]).join(', ')}; hoy van ${a.usedToday} de ${a.perDay} publicaciones. Si la persona te ordena publicar, sale sola.`;
}
