import { z } from 'zod';
import { MAX_PHOTOS } from '@marla/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { audit, recordActivity } from './audit.ts';
import { MAX_DAYS, ON_WHATSAPP, usedWith, wideRule, type Conditions } from './authorizations.ts';
import { WHATSAPP_SEND } from './approvals.ts';
import { groupsNamed, plain, wordsOf } from './groupNames.ts';
import { publishEvent } from './events.ts';
import { revokeSite, sitePermission, WHATSAPP } from './sites.ts';

/* The person's WhatsApp Web, in their own browser. It is a permission apart, off until they turn it on, with an end
 * date and in two parts: to read, and to write what they order without asking each time, up to a number a day.
 *
 * There is no official way that serves: WhatsApp Business is for companies, and it is not offered in every country.
 * WhatsApp forbids sending in bulk and automatic messages, and what it does about it is to block the number. So she
 * writes only to who the person names, to a few in each order, never answers by herself, and there is a limit for
 * each day that no permission raises. */

const DAY = 86400_000;
/** People or groups that one order can write to. More than this is sending in bulk. */
export const MAX_RECIPIENTS = 5;

export const whatsappInput = z.object({
  /** Also write what they order, and put chats in order, without asking each time. */
  write: z.boolean(),
  perDay: z.number().int().min(1).max(200).default(10),
  days: z.number().int().min(1).max(MAX_DAYS).default(30),
});

/** Messages that went out today, or are about to, with whatever yes. */
export const sentToday = (userId: string, now = new Date()) =>
  prisma.approval.count({ where: { userId, action: WHATSAPP_SEND, status: { in: ['approved', 'executing', 'executed'] }, decidedAt: { gt: new Date(now.getTime() - DAY) } } });

export async function whatsappState(userId: string) {
  const [site, rule, used] = await Promise.all([sitePermission(userId, WHATSAPP), wideRule(userId, ON_WHATSAPP), usedWith(userId, ON_WHATSAPP)]);
  return {
    /** Until when she may enter, or null. */
    until: site?.expiresAt ?? null,
    writes: Boolean(site && rule),
    perDay: rule?.perDay ?? Math.min(10, config.WHATSAPP_MESSAGES_PER_DAY),
    usedToday: used,
    maxPerDay: config.WHATSAPP_MESSAGES_PER_DAY,
  };
}

export async function allowWhatsapp(userId: string, input: z.infer<typeof whatsappInput>, ip?: string) {
  const writes = input.write && config.WHATSAPP_MESSAGES_PER_DAY > 0;
  const perDay = Math.min(input.perDay, config.WHATSAPP_MESSAGES_PER_DAY);
  const expiresAt = new Date(Date.now() + input.days * DAY);
  const site = { level: writes ? 'execute' : 'read', account: null, expiresAt };
  await prisma.sitePermission.upsert({ where: { userId_site: { userId, site: WHATSAPP } }, create: { userId, site: WHATSAPP, ...site }, update: site });
  const before = await wideRule(userId, ON_WHATSAPP);
  if (writes) {
    const limits = { perDay, conditions: { maxPhotos: MAX_PHOTOS } satisfies Conditions, expiresAt, maxCount: (before?.usedCount ?? 0) + perDay * input.days };
    if (before) await prisma.authorization.update({ where: { id: before.id }, data: limits });
    else await prisma.authorization.create({ data: { userId, ...ON_WHATSAPP, account: '*', title: 'Escribir en WhatsApp', ...limits } });
  } else await prisma.authorization.updateMany({ where: { userId, service: ON_WHATSAPP.service, revokedAt: null }, data: { revokedAt: new Date() } });
  await audit({ userId, actor: 'user', action: 'whatsapp.allowed', result: 'success', details: { writes, perDay: writes ? perDay : 0, days: input.days }, ip });
  await recordActivity({ userId, type: 'browser.permission', summary: `Me dejaste ${writes ? `leer tu WhatsApp y escribir lo que me ordenes (hasta ${perDay} mensajes al día)` : 'leer tu WhatsApp'} durante ${input.days} días` });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
  return whatsappState(userId);
}

export async function forgetWhatsapp(userId: string, ip?: string) {
  const p = await prisma.sitePermission.findUnique({ where: { userId_site: { userId, site: WHATSAPP } } });
  if (p) await revokeSite(userId, p.id, ip); // and with it, writing
  return whatsappState(userId);
}

/** One line for the assistant. */
export async function whatsappLine(userId: string): Promise<string> {
  const w = await whatsappState(userId);
  if (!w.until) return 'WhatsApp: sin permiso todavía; si lo ordena, el encargo lo pide con un botón.';
  return w.writes ? `WhatsApp: permitido leer y escribir a quien ella nombre; hoy van ${w.usedToday} de ${w.perDay} mensajes.` : 'WhatsApp: permitido leer. Cada mensaje que escribas espera su visto bueno.';
}

/* ------------------------------ Who they mean ------------------------------ */

/** "+53 5 123 4567" → "5351234567". Without the code of the country nobody knows whose it is. */
export function phoneOf(said: string): string | null {
  if (!/^[+\d][\d\s().-]+$/.test(said.trim())) return null;
  const digits = said.replace(/\D/g, '');
  const whole = /^\s*\+/.test(said) ? digits : digits.startsWith('00') ? digits.slice(2) : digits;
  return whole.length >= 11 && whole.length <= 15 ? whole : /^\s*(\+|00)/.test(said) && whole.length >= 8 && whole.length <= 15 ? whole : null;
}
export const looksLikePhone = (said: string) => /^[+\d][\d\s().-]{5,}$/.test(said.trim());

/**
 * The chats that go by what the person said. `sure`: it is written like that. A slip, or a name that says less than
 * they did, may be somebody else: before writing there, she asks.
 */
export function chatFor(said: string, chats: string[]): { fit: string[]; sure: boolean } {
  const all = [...new Set(chats)];
  const same = all.filter((c) => plain(c) === plain(said));
  if (same.length) return { fit: same, sure: true };
  const words = wordsOf(said);
  if (!words.length) return { fit: [], sure: false };
  const with_ = all.filter((c) => words.every((w) => wordsOf(c).includes(w)));
  // "María Pérez" is she, although there is also a "María Pérez Trabajo".
  const whole = with_.filter((c) => wordsOf(c).length === words.length);
  if (with_.length) return { fit: whole.length ? whole : with_, sure: true };
  return { fit: groupsNamed(said, all.map((name) => ({ name }))).map((c) => c.name), sure: false };
}
