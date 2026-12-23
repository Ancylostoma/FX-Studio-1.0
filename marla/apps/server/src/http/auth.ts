import type { FastifyReply, FastifyRequest } from 'fastify';
import type { BrowserDevice, Session, User } from '../generated/prisma/client.ts';
import { config, isProd } from '../config.ts';
import { prisma } from '../db.ts';
import { randomToken, safeEqual, sha256 } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { extensionOrigin, useNonce } from '../services/devices.ts';

declare module 'fastify' {
  interface FastifyRequest {
    user?: User;
    authSession?: Session;
    device?: BrowserDevice;
  }
}

export const SESSION_COOKIE = 'marla_session';
export const CSRF_COOKIE = 'marla_csrf';
export const CSRF_HEADER = 'x-marla-csrf';

export async function createSession(reply: FastifyReply | null, userId: string, kind: 'cookie' | 'bearer', userAgent?: string) {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_DAYS * 86400_000);
  const session = await prisma.session.create({
    data: { userId, tokenHash: sha256(token), kind, userAgent: userAgent?.slice(0, 200), expiresAt },
  });
  if (kind === 'cookie' && reply) {
    const csrf = randomToken(24);
    const common = { path: '/', secure: isProd, sameSite: 'lax' as const, expires: expiresAt };
    reply.setCookie(SESSION_COOKIE, token, { ...common, httpOnly: true });
    reply.setCookie(CSRF_COOKIE, csrf, { ...common, httpOnly: false });
  }
  return { token, session };
}

export function clearSessionCookies(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
  reply.clearCookie(CSRF_COOKIE, { path: '/' });
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Resolves the session from a Bearer token (mobile or extension) or the session cookie (web). */
export async function authenticate(req: FastifyRequest, bearer: 'bearer' | 'extension' = 'bearer'): Promise<{ user: User; session: Session } | null> {
  const header = req.headers.authorization;
  let token: string | undefined;
  let viaCookie = false;
  if (header?.startsWith('Bearer ')) token = header.slice(7).trim();
  else if (req.cookies[SESSION_COOKIE]) {
    token = req.cookies[SESSION_COOKIE];
    viaCookie = true;
  }
  if (!token) return null;
  const session = await prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!session || session.expiresAt < new Date()) return null;
  if (viaCookie && session.kind !== 'cookie') return null;
  if (!viaCookie && session.kind !== bearer) return null;

  // CSRF: cookie-authenticated state-changing requests need the double-submit header.
  if (viaCookie && !SAFE_METHODS.has(req.method)) {
    const sent = req.headers[CSRF_HEADER];
    const cookie = req.cookies[CSRF_COOKIE];
    if (typeof sent !== 'string' || !cookie || !safeEqual(sent, cookie)) {
      throw new AppError(403, 'csrf', 'Token CSRF inválido o ausente');
    }
  }
  if (Date.now() - session.lastUsedAt.getTime() > 5 * 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  const { user, ...rest } = session;
  return { user, session: rest as Session };
}

export async function requireAuth(req: FastifyRequest) {
  const auth = await authenticate(req);
  if (!auth) throw new AppError(401, 'unauthorized', 'Inicia sesión para continuar');
  req.user = auth.user;
  req.authSession = auth.session;
}

export const REQUEST_ID_HEADER = 'x-juanita-request';

/**
 * For the Chrome extension: its access key lasts 15 minutes and opens these routes and no others. It has to
 * belong to a browser that is still connected and come from the extension that paired, and whatever changes
 * something carries a number that is valid once.
 */
export async function requireExtension(req: FastifyRequest) {
  const auth = req.headers.authorization ? await authenticate(req, 'extension') : null;
  const device = auth?.session.deviceId ? await prisma.browserDevice.findUnique({ where: { id: auth.session.deviceId } }) : null;
  if (!auth || !device || device.revokedAt) throw new AppError(401, 'unauthorized', 'La extensión no está conectada con Juanita');
  const origin = extensionOrigin(req);
  if (origin && device.origin && origin !== device.origin) throw new AppError(403, 'bad_origin', 'Esta clave es de otra extensión');
  if (!SAFE_METHODS.has(req.method)) await useNonce(device.id, req.headers[REQUEST_ID_HEADER]);
  req.user = auth.user;
  req.authSession = auth.session;
  req.device = device;
}

export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    locale: u.locale,
    timezone: u.timezone,
    aiConsent: u.aiConsent,
    aiConsentAt: u.aiConsentAt,
    agentMemoryWrites: u.agentMemoryWrites,
    automationStopped: u.automationStopped,
    retentionDays: u.retentionDays,
    notifyEmail: u.notifyEmail,
    notifyPush: u.notifyPush,
    createdAt: u.createdAt,
  };
}
