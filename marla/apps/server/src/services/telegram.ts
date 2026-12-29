import { z } from 'zod';
import { MAX_PHOTOS } from '@marla/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { chatsOf, type TelegramChat } from '../connectors/telegram.ts';
import { permissionsOf } from '../connectors/base.ts';
import { audit, recordActivity } from './audit.ts';
import { MAX_DAYS, ON_TELEGRAM, usedWith, wideRule, type Conditions } from './authorizations.ts';
import { publishEvent } from './events.ts';

/* Publishing in the person's Telegram channels without asking each time: a permission with an end date and a limit for
 * each day, like «Facebook automático». Without it, each post waits for their yes. */

const DAY = 86400_000;

export const telegramInput = z.object({
  perDay: z.number().int().min(1).max(200).default(5),
  days: z.number().int().min(1).max(MAX_DAYS).default(30),
});

export type OwnChat = TelegramChat & { connectorId: string; bot: string; /** Whether the connector was allowed to publish. */ action: boolean; ai: boolean };

/** Every channel and group of the person's bots. */
export async function telegramChats(userId: string): Promise<OwnChat[]> {
  const rows = await prisma.connectorAccount.findMany({ where: { userId, type: 'telegram', encryptedCredentials: { not: null } }, orderBy: { createdAt: 'asc' } });
  const all = rows.flatMap((c) => chatsOf(c).map((chat) => ({ ...chat, connectorId: c.id, bot: c.label, action: permissionsOf(c).action, ai: permissionsOf(c).ai })));
  return all.filter((x, i) => all.findIndex((y) => y.id === x.id) === i);
}

export async function telegramState(userId: string) {
  const [rule, usedToday, chats] = await Promise.all([wideRule(userId, ON_TELEGRAM), usedWith(userId, ON_TELEGRAM), telegramChats(userId)]);
  return { on: Boolean(rule), perDay: rule?.perDay ?? Math.min(5, config.TELEGRAM_POSTS_PER_DAY), expiresAt: rule?.expiresAt ?? null, usedToday, maxPerDay: config.TELEGRAM_POSTS_PER_DAY, chats: chats.filter((c) => c.can && c.action).length };
}

export async function allowTelegram(userId: string, input: z.infer<typeof telegramInput>, ip?: string) {
  const perDay = Math.min(input.perDay, config.TELEGRAM_POSTS_PER_DAY);
  if (!perDay) return telegramState(userId);
  const before = await wideRule(userId, ON_TELEGRAM);
  const limits = { perDay, conditions: { maxPhotos: MAX_PHOTOS } satisfies Conditions, expiresAt: new Date(Date.now() + input.days * DAY), maxCount: (before?.usedCount ?? 0) + perDay * input.days };
  if (before) await prisma.authorization.update({ where: { id: before.id }, data: limits });
  else await prisma.authorization.create({ data: { userId, ...ON_TELEGRAM, account: '*', title: 'Publicar en Telegram', ...limits } });
  await audit({ userId, actor: 'user', action: 'telegram.allowed', result: 'success', details: { perDay, days: input.days }, ip });
  await recordActivity({ userId, type: 'authorization.created', summary: `Me dejaste publicar en tu Telegram lo que me ordenes: hasta ${perDay} al día durante ${input.days} días` });
  await publishEvent(userId, { type: 'browser', change: 'permissions' });
  return telegramState(userId);
}

export async function forgetTelegram(userId: string, ip?: string) {
  const r = await prisma.authorization.updateMany({ where: { userId, ...ON_TELEGRAM, revokedAt: null }, data: { revokedAt: new Date() } });
  if (r.count) {
    await audit({ userId, actor: 'user', action: 'telegram.revoked', result: 'success', ip });
    await recordActivity({ userId, type: 'authorization.revoked', summary: 'Vuelvo a pedirte el visto bueno para cada publicación en Telegram' });
    await publishEvent(userId, { type: 'browser', change: 'permissions' });
  }
  return telegramState(userId);
}

/** One line for the assistant. */
export async function telegramLine(userId: string): Promise<string> {
  const chats = (await telegramChats(userId)).filter((c) => c.can && c.action);
  if (!chats.length) return 'Telegram: sin conectar; se hace en Conexiones → Telegram con un bot de la persona.';
  const t = await telegramState(userId);
  return `Telegram: puede publicar en ${chats.map((c) => `«${c.ai ? c.title : 'su canal'}»`).join(', ')}. ${t.on ? `Si lo ordena, sale solo; hoy van ${t.usedToday} de ${t.perDay}.` : 'Cada publicación espera su visto bueno.'}`;
}
