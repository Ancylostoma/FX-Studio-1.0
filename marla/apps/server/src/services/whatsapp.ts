import { z } from 'zod';
import { MAX_PHOTOS } from '@marla/shared';
import { config } from '../config.ts';
import { asObject, prisma, type Prisma } from '../db.ts';
import { audit, recordActivity } from './audit.ts';
import { MAX_DAYS, ON_STATUS, ON_WHATSAPP, usedWith, wideRule, type Conditions } from './authorizations.ts';
import { WHATSAPP_SEND, WHATSAPP_STATUS } from './approvals.ts';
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
/** What fits in one, as WhatsApp has it. */
export const STATUS_LENGTH = 700;
/** People or groups that one order can write to. More than this is sending in bulk. */
export const MAX_RECIPIENTS = 5;

export const whatsappInput = z.object({
  /** Also write what they order, and put chats in order, without asking each time. */
  write: z.boolean(),
  /** … and post their statuses. Only what says so to the person sends it: an app from before does not. */
  statuses: z.boolean().default(false),
  perDay: z.number().int().min(1).max(200).default(10),
  days: z.number().int().min(1).max(MAX_DAYS).default(30),
});

/** What an approval says when nobody knows whether it went out: it was not seen, or it was stopped while at it. */
export const MAYBE_OUT = {
  message: { unsure: 'No pude ver si el mensaje salió.', stopped: 'Se paró antes de saber si el mensaje había salido.' },
  status: { unsure: 'No pude ver si el estado salió.', stopped: 'Se paró antes de saber si el estado había salido.' },
};
/** What went out in the last day, is on its way, or may have gone out. */
const outToday = (userId: string, action: string, now: Date) => ({
  userId,
  action,
  decidedAt: { gt: new Date(now.getTime() - DAY) },
  OR: [{ status: { in: ['approved', 'executing', 'executed'] } }, { status: 'failed', error: { in: Object.values(MAYBE_OUT).flatMap((m) => Object.values(m)) } }],
}) satisfies Prisma.ApprovalWhereInput;

/** Messages that went out today, or are about to, with whatever yes. */
export const sentToday = (userId: string, now = new Date()) => prisma.approval.count({ where: outToday(userId, WHATSAPP_SEND, now) });

/** The same for their statuses. WhatsApp makes one of each photo, and so they are counted. */
export async function statusesToday(userId: string, now = new Date()) {
  const rows = await prisma.approval.findMany({ where: outToday(userId, WHATSAPP_STATUS, now), select: { payload: true } });
  return rows.reduce((n, a) => n + Math.max(1, asObject<{ media?: unknown[] }>(a.payload).media?.length ?? 0), 0);
}

export async function whatsappState(userId: string) {
  const [site, rule, used, status, statuses] = await Promise.all([sitePermission(userId, WHATSAPP), wideRule(userId, ON_WHATSAPP), usedWith(userId, ON_WHATSAPP), wideRule(userId, ON_STATUS), statusesToday(userId)]);
  return {
    /** Until when she may enter, or null. */
    until: site?.expiresAt ?? null,
    writes: Boolean(site && rule),
    perDay: rule?.perDay ?? Math.min(10, config.WHATSAPP_MESSAGES_PER_DAY),
    usedToday: used,
    maxPerDay: config.WHATSAPP_MESSAGES_PER_DAY,
    /** Whether she may post their statuses without asking each time. Who allowed her to write before this existed did not allow it. */
    statuses: Boolean(site && status),
    statusesToday: statuses,
    maxStatuses: config.WHATSAPP_STATUSES_PER_DAY,
  };
}

export async function allowWhatsapp(userId: string, input: z.infer<typeof whatsappInput>, ip?: string) {
  const writes = input.write && config.WHATSAPP_MESSAGES_PER_DAY > 0;
  const perDay = Math.min(input.perDay, config.WHATSAPP_MESSAGES_PER_DAY);
  const expiresAt = new Date(Date.now() + input.days * DAY);
  const site = { level: writes ? 'execute' : 'read', account: null, expiresAt };
  await prisma.sitePermission.upsert({ where: { userId_site: { userId, site: WHATSAPP } }, create: { userId, site: WHATSAPP, ...site }, update: site });
  if (writes) {
    for (const [on, title, most] of [[ON_WHATSAPP, 'Escribir en WhatsApp', perDay], [ON_STATUS, 'Subir estados de WhatsApp', config.WHATSAPP_STATUSES_PER_DAY]] as const) {
      if (!most || (on === ON_STATUS && !input.statuses)) continue;
      const before = await wideRule(userId, on);
      const limits = { perDay: most, conditions: { maxPhotos: MAX_PHOTOS } satisfies Conditions, expiresAt, maxCount: (before?.usedCount ?? 0) + most * input.days };
      if (before) await prisma.authorization.update({ where: { id: before.id }, data: limits });
      else await prisma.authorization.create({ data: { userId, ...on, account: '*', title, ...limits } });
    }
  } else await prisma.authorization.updateMany({ where: { userId, service: ON_WHATSAPP.service, revokedAt: null }, data: { revokedAt: new Date() } });
  const statuses = writes && input.statuses && config.WHATSAPP_STATUSES_PER_DAY > 0;
  await audit({ userId, actor: 'user', action: 'whatsapp.allowed', result: 'success', details: { writes, statuses, perDay: writes ? perDay : 0, days: input.days }, ip });
  await recordActivity({ userId, type: 'browser.permission', summary: `Me dejaste ${writes ? `leer tu WhatsApp y escribir lo que me ordenes (hasta ${perDay} mensajes${statuses ? ` y ${config.WHATSAPP_STATUSES_PER_DAY} estados` : ''} al día)` : 'leer tu WhatsApp'} durante ${input.days} días` });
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
  return w.writes ? `WhatsApp: permitido leer y escribir a quien ella nombre; hoy van ${w.usedToday} de ${w.perDay} mensajes. ${w.statuses ? `También subir su estado si lo ordena; hoy van ${w.statusesToday} de ${w.maxStatuses}.` : 'Cada estado que subas espera su visto bueno.'}` : 'WhatsApp: permitido leer. Cada mensaje o estado espera su visto bueno.';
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
