import type { FastifyRequest } from 'fastify';
import type { BrowserDevice } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { prisma, isUniqueViolation } from '../db.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { audit, recordActivity } from './audit.ts';
import { publishEvent } from './events.ts';

/* Browsers connected through the extension.
 *
 * 1. The person asks for a one-time code in Juanita (it lasts 5 minutes) and the extension exchanges it.
 * 2. The extension gets an access key for 15 minutes and a renewal key that changes on every use.
 * 3. If an old renewal key comes back, somebody copied it: the browser is disconnected.
 * Only hashes are stored. */

const CODE_MS = 5 * 60_000;
export const ACCESS_MS = 15 * 60_000;
/** The answer with the new keys can be lost on the way: the previous one still works for a moment. */
const GRACE_MS = 60_000;
/** The extension calls every 30 seconds. After three misses, the browser is not there. */
export const ONLINE_MS = 100_000;

/** Without the characters that people confuse when they copy by hand. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export async function createPairingCode(userId: string) {
  const bytes = Buffer.from(randomToken(16), 'base64url');
  const code = [...bytes.subarray(0, 10)].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  await prisma.pairingCode.deleteMany({ where: { OR: [{ userId }, { expiresAt: { lt: new Date() } }] } });
  await prisma.pairingCode.create({ data: { codeHash: sha256(code), userId, expiresAt: new Date(Date.now() + CODE_MS) } });
  return { code, expiresInSeconds: CODE_MS / 1000 };
}

/** Requests made by the extension come from its own origin; a web page cannot use its keys. */
export function extensionOrigin(req: FastifyRequest): string | null {
  const origin = req.headers.origin;
  if (!origin) return null;
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) throw new AppError(403, 'bad_origin', 'Esta petición no viene de la extensión de Juanita');
  return origin;
}

async function issue(device: BrowserDevice, refresh: string) {
  await prisma.session.deleteMany({ where: { deviceId: device.id, expiresAt: { lt: new Date() } } });
  const access = randomToken(32);
  await prisma.session.create({ data: { userId: device.userId, kind: 'extension', deviceId: device.id, tokenHash: sha256(access), userAgent: device.name, expiresAt: new Date(Date.now() + ACCESS_MS) } });
  return { deviceId: device.id, access, refresh, expiresInSeconds: ACCESS_MS / 1000 };
}

const refreshExpiry = () => new Date(Date.now() + config.SESSION_TTL_DAYS * 86400_000);

export async function pairDevice(input: { code: string; name: string; version: string }, origin: string | null, ip?: string) {
  const code = input.code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Deleting it is what makes it single use, even with two requests at once.
  const [found] = await prisma.$queryRaw<{ userId: string; expiresAt: Date }[]>`DELETE FROM "PairingCode" WHERE "codeHash" = ${sha256(code)} RETURNING "userId", "expiresAt"`;
  if (!found || found.expiresAt < new Date()) throw new AppError(401, 'bad_code', 'El código no vale o caducó. Pide otro en Juanita.');
  const refresh = randomToken(32);
  const device = await prisma.browserDevice.create({
    data: { userId: found.userId, name: input.name, version: input.version, origin, refreshHash: sha256(refresh), refreshExpiresAt: refreshExpiry(), lastSeenAt: new Date() },
  });
  await audit({ userId: device.userId, actor: 'user', action: 'extension.connected', result: 'success', details: { deviceId: device.id, name: device.name }, ip });
  await recordActivity({ userId: device.userId, type: 'browser.connected', summary: `Conectaste el navegador «${device.name}»` });
  await publishEvent(device.userId, { type: 'browser', change: 'status' });
  return issue(device, refresh);
}

const gone = () => new AppError(401, 'device_gone', 'Este navegador ya no está conectado con Juanita. Conéctalo otra vez.');

export async function refreshDevice(token: string, origin: string | null, ip?: string) {
  const hash = sha256(token);
  const device = await prisma.browserDevice.findFirst({ where: { OR: [{ refreshHash: hash }, { previousHash: hash }] } });
  if (!device || device.revokedAt || device.refreshExpiresAt < new Date()) throw gone();
  if (device.origin && origin && device.origin !== origin) throw gone();
  if (device.refreshHash !== hash && Date.now() - device.rotatedAt.getTime() > GRACE_MS) {
    await revokeDevice(device.userId, device.id, 'Se usó una clave antigua de este navegador', ip);
    throw gone();
  }
  const next = randomToken(32);
  // During the grace minute the oldest key goes on being "previous", so that a second retry also works.
  const rotated = await prisma.browserDevice.updateMany({
    where: { id: device.id, refreshHash: device.refreshHash },
    data: { refreshHash: sha256(next), previousHash: hash, rotatedAt: device.refreshHash === hash ? new Date() : device.rotatedAt, refreshExpiresAt: refreshExpiry() },
  });
  if (!rotated.count) throw new AppError(409, 'retry', 'Se renovó a la vez desde otro sitio. Vuelve a intentarlo.');
  return issue(device, next);
}

export async function revokeDevice(userId: string, id: string, reason: string | null, ip?: string) {
  const r = await prisma.browserDevice.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!r.count) return false;
  await prisma.session.deleteMany({ where: { deviceId: id } });
  await audit({ userId, actor: reason ? 'system' : 'user', action: 'extension.disconnected', result: 'success', details: { deviceId: id, reason }, ip });
  if (reason) await recordActivity({ userId, type: 'browser.disconnected', summary: `Desconecté un navegador: ${reason}` });
  await publishEvent(userId, { type: 'browser', change: 'status' });
  return true;
}

/** Each request that changes something carries a number of its own, valid once. */
export async function useNonce(deviceId: string, nonce: unknown) {
  if (typeof nonce !== 'string' || !/^[\w-]{16,64}$/.test(nonce)) throw new AppError(400, 'missing_request_id', 'Falta el número de la petición');
  try {
    // The access key dies in 15 minutes, so remembering the number for that long is enough.
    await prisma.requestNonce.create({ data: { id: `${deviceId}:${nonce}`, expiresAt: new Date(Date.now() + ACCESS_MS + 60_000) } });
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(409, 'replayed', 'Esta petición ya se hizo');
    throw err;
  }
}

export const isOnline = (d: Pick<BrowserDevice, 'lastSeenAt' | 'revokedAt' | 'paused'>, now = Date.now()) => !d.revokedAt && !d.paused && Boolean(d.lastSeenAt) && now - d.lastSeenAt!.getTime() < ONLINE_MS;

export const devicesOf = (userId: string) => prisma.browserDevice.findMany({ where: { userId, revokedAt: null }, orderBy: { lastSeenAt: { sort: 'desc', nulls: 'last' } } });

/** Data about a device that the person can see. Never the hashes. */
export function publicDevice(d: BrowserDevice) {
  return { id: d.id, name: d.name, version: d.version, online: isOnline(d), paused: d.paused, lastSeenAt: d.lastSeenAt, currentSite: isOnline(d) ? d.currentSite : null, grantedOrigins: d.grantedOrigins, createdAt: d.createdAt };
}
