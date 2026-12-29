import { z } from 'zod';
import { CONTENT_CATEGORIES, MAX_PHOTOS, type AutoPlace } from '@marla/shared';
import type { Approval, Authorization } from '../generated/prisma/client.ts';
import { asObject, prisma } from '../db.ts';
import { AppError, notFound } from '../lib/errors.ts';
import { audit, recordActivity } from './audit.ts';
import { groupUrl } from './communities.ts';
import { publishEvent } from './events.ts';
import { scopeOf } from './risk.ts';

/* Approval given in advance, with limits. It covers one action, on one account, in one place, a number of
 * times in total and per day, until a date. Anything that differs in one of those asks again.
 * Deleting, paying, sharing or changing permissions can never be authorized in advance.
 *
 * «Facebook automático» (facebookAuto.ts) is one of these rules, for every place of the person in Facebook, and
 * writing in WhatsApp (whatsapp.ts) is another, for the chats that they name, and so are their statuses there and the
 * channels of their Telegram bot (telegram.ts). These are only looked at when the person ordered that publication, that
 * message or that status with their own words. */

export const ON_FACEBOOK = { service: 'facebook', action: 'facebook.publish', target: '*' } as const;
export const ON_WHATSAPP = { service: 'web.whatsapp.com', action: 'whatsapp.send', target: '*' } as const;
export const ON_STATUS = { service: 'web.whatsapp.com', action: 'whatsapp.status', target: '*' } as const;
export const ON_TELEGRAM = { service: 'telegram', action: 'telegram.publish', target: '*' } as const;
type Wide = typeof ON_FACEBOOK | typeof ON_WHATSAPP | typeof ON_STATUS | typeof ON_TELEGRAM;

export const MAX_DAYS = 90;
export const MAX_COUNT = 200;

export const conditionsInput = z.object({
  /** The content must include this text. */
  contains: z.string().trim().max(200).optional(),
  maxLength: z.number().int().min(1).max(20000).optional(),
  /** Only between these hours of the person's day (from included, to excluded). */
  fromHour: z.number().int().min(0).max(23).optional(),
  toHour: z.number().int().min(1).max(24).optional(),
  /** Only publications of this kind. */
  category: z.enum(CONTENT_CATEGORIES).optional(),
  /** Photos that it can take. Unless it is said, none: a rule about texts does not send pictures. */
  maxPhotos: z.number().int().min(0).max(MAX_PHOTOS).optional(),
});
export type Conditions = z.infer<typeof conditionsInput> & { places?: AutoPlace[] };

export const authorizationInput = z.object({
  maxCount: z.number().int().min(1).max(MAX_COUNT),
  perDay: z.number().int().min(1).max(MAX_COUNT),
  days: z.number().int().min(1).max(MAX_DAYS),
  conditions: conditionsInput.default({}),
});

/** Every text that would leave Juanita with this action, to check the conditions against it. */
function contentOf(payload: unknown): string {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') out.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(payload);
  return out.join('\n');
}

export const placeOf = (payload: Record<string, unknown>): AutoPlace => (payload.pageId ? 'pages' : groupUrl(String(payload.url ?? '')) ? 'groups' : 'profile');

export function meets(c: Conditions, payload: Record<string, unknown>, timezone: string, now = new Date()): boolean {
  const content = payload.form ? contentOf((payload.form as { value?: string }[]).map((f) => f.value)) : contentOf(payload.message ?? payload.body ?? payload.arguments ?? payload);
  if (c.contains && !content.toLowerCase().includes(c.contains.toLowerCase())) return false;
  if (c.maxLength && content.length > c.maxLength) return false;
  if (c.category && payload.category !== c.category) return false;
  if (c.places && !c.places.includes(placeOf(payload))) return false;
  if (Array.isArray(payload.media) && payload.media.length > (c.maxPhotos ?? 0)) return false;
  if (c.fromHour !== undefined || c.toHour !== undefined) {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: timezone }).format(now));
    if (hour < (c.fromHour ?? 0) || hour >= (c.toHour ?? 24)) return false;
  }
  return true;
}

/** Turns one approval card into a rule for the same action in the same place. */
export async function authorizeLike(userId: string, approval: Approval, input: z.infer<typeof authorizationInput>, ip?: string): Promise<Authorization> {
  if (approval.action === 'campaign.publish') throw new AppError(403, 'always_individual', 'Una campaña va a varios sitios, y cada uno tiene su permiso: «Facebook automático», WhatsApp y Telegram.');
  if (approval.risk === 'sensitive') throw new AppError(403, 'always_individual', 'Borrar, pagar, compartir o cambiar permisos se aprueba siempre de una en una.');
  const scope = scopeOf(approval);
  const row = await prisma.authorization.create({
    data: { userId, ...scope, account: approval.targetAccount, title: approval.title, maxCount: input.maxCount, perDay: Math.min(input.perDay, input.maxCount), conditions: input.conditions, expiresAt: new Date(Date.now() + input.days * 86400_000) },
  });
  await audit({ userId, actor: 'user', action: 'authorization.created', approvalId: approval.id, result: 'success', details: { ...scope, account: row.account, maxCount: row.maxCount, perDay: row.perDay, expiresAt: row.expiresAt }, ip });
  await recordActivity({ userId, type: 'authorization.created', summary: `Autorización con límites: ${row.title} (hasta ${row.maxCount} veces, ${row.perDay} al día, ${input.days} días)` });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
  return row;
}

const WIDE: Record<string, Wide> = { 'facebook_page.publish': ON_FACEBOOK, 'facebook_browser.publish': ON_FACEBOOK, 'whatsapp.send': ON_WHATSAPP, 'whatsapp.status': ON_STATUS, 'telegram.publish': ON_TELEGRAM };

/** One of the wide rules of the person, if it is on. */
export const wideRule = (userId: string, wide: Wide, now = new Date()) =>
  prisma.authorization.findFirst({ where: { userId, ...wide, revokedAt: null, expiresAt: { gt: now } }, orderBy: { createdAt: 'desc' } });
/** The person's «Facebook automático», if it is on. */
export const facebookRule = (userId: string, now = new Date()) => wideRule(userId, ON_FACEBOOK, now);

/** What came out with it in the last day. Turning it off and on again does not start a new count. */
export const usedWith = async (userId: string, wide: Wide, now = new Date(), db: Pick<typeof prisma, 'authorization' | 'approval'> = prisma) => {
  const rules = await db.authorization.findMany({ where: { userId, ...wide }, select: { id: true } });
  return db.approval.count({ where: { userId, authorizationId: { in: rules.map((r) => r.id) }, decidedAt: { gt: new Date(now.getTime() - 86400_000) } } });
};
export const usedOnFacebook = (userId: string, now = new Date()) => usedWith(userId, ON_FACEBOOK, now);

/**
 * Uses one turn of a rule that covers this action, or returns null. Two at once cannot pass the limit.
 * `ordered`: the person asked for this with their own words, so the wide rule of that place counts.
 */
export async function useAuthorization(approval: Approval, now = new Date(), ordered = false): Promise<Authorization | null> {
  if (approval.risk === 'sensitive') return null;
  const scope = scopeOf(approval);
  const wide = ordered ? WIDE[approval.action] : undefined;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: approval.userId } });
  if (user.automationStopped) return null;
  return prisma.$transaction(async (tx) => {
    const ids = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "Authorization"
      WHERE "userId" = ${approval.userId}
        AND (("service" = ${scope.service} AND "action" = ${scope.action} AND "target" = ${scope.target} AND "account" = ${approval.targetAccount})
          OR (${Boolean(wide)} AND "service" = ${wide?.service ?? ''} AND "action" = ${wide?.action ?? ''} AND "target" = '*'))
        AND "revokedAt" IS NULL AND "expiresAt" > ${now} AND "usedCount" < "maxCount"
      ORDER BY "createdAt" FOR UPDATE`;
    for (const { id } of ids) {
      const rule = await tx.authorization.findUniqueOrThrow({ where: { id } });
      if (!meets(asObject<Conditions>(rule.conditions), asObject<Record<string, unknown>>(approval.payload), user.timezone, now)) continue;
      const today = wide && rule.target === '*' ? await usedWith(approval.userId, wide, now, tx) : await tx.approval.count({ where: { authorizationId: id, decidedAt: { gt: new Date(now.getTime() - 86400_000) } } });
      if (today >= rule.perDay) continue;
      const claimed = await tx.approval.updateMany({ where: { id: approval.id, status: 'pending' }, data: { authorizationId: id, decidedAt: now } });
      if (!claimed.count) return null;
      return tx.authorization.update({ where: { id }, data: { usedCount: { increment: 1 }, lastUsedAt: now } });
    }
    return null;
  });
}

export async function revokeAuthorization(userId: string, id: string, ip?: string) {
  const r = await prisma.authorization.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!r.count) throw notFound('Autorización');
  await audit({ userId, actor: 'user', action: 'authorization.revoked', result: 'success', details: { id }, ip });
  await recordActivity({ userId, type: 'authorization.revoked', summary: 'Quitaste una autorización' });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
}
