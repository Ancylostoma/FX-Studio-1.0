import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { hashPassword, safeEqual, verifyPassword } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { audit } from '../services/audit.ts';
import { isValidTimezone } from '../services/scheduleMath.ts';
import { clearSessionCookies, createSession, publicUser, requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';
import { seedDefaultsForUser } from '../services/defaults.ts';

const password = z.string().min(10, 'La contraseña debe tener al menos 10 caracteres').max(200);

export async function authRoutes(app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } };

  app.get('/api/auth/status', async () => {
    const users = await prisma.user.count();
    return { hasUsers: users > 0, registrationOpen: users === 0 || config.ALLOW_REGISTRATION, needsSetupCode: users === 0 && Boolean(config.SETUP_CODE) };
  });

  app.post('/api/auth/register', strict, async (req, reply) => {
    const body = parseWith(
      z.object({
        email: z.string().email().max(200),
        name: z.string().min(1).max(100),
        password,
        timezone: z.string().optional(),
        locale: z.enum(['es', 'en']).optional(),
        client: z.enum(['web', 'mobile']).default('web'),
        setupCode: z.string().max(200).optional(),
      }),
      req.body,
    );
    const count = await prisma.user.count();
    if (count > 0 && !config.ALLOW_REGISTRATION) {
      throw new AppError(403, 'registration_closed', 'El registro está cerrado en este servidor');
    }
    if (count === 0 && config.SETUP_CODE && !safeEqual(body.setupCode?.trim() ?? '', config.SETUP_CODE)) {
      throw new AppError(403, 'setup_code_required', 'El código de instalación no es correcto');
    }
    const email = body.email.toLowerCase().trim();
    if (await prisma.user.findUnique({ where: { email } })) {
      throw new AppError(409, 'email_taken', 'Ya existe una cuenta con ese correo');
    }
    const user = await prisma.user.create({
      data: {
        email,
        name: body.name.trim(),
        passwordHash: await hashPassword(body.password),
        timezone: body.timezone && isValidTimezone(body.timezone) ? body.timezone : 'America/New_York',
        locale: body.locale ?? 'es',
      },
    });
    await seedDefaultsForUser(user.id);
    await audit({ userId: user.id, actor: 'user', action: 'auth.register', result: 'success', ip: req.ip });
    const { token } = await createSession(reply, user.id, body.client === 'mobile' ? 'bearer' : 'cookie', req.headers['user-agent']);
    return { user: publicUser(user), ...(body.client === 'mobile' ? { token } : {}) };
  });

  app.post('/api/auth/login', strict, async (req, reply) => {
    const body = parseWith(
      z.object({ email: z.string().email(), password: z.string().min(1).max(200), client: z.enum(['web', 'mobile']).default('web') }),
      req.body,
    );
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase().trim() } });
    // Always run a hash verification to keep timing similar for unknown emails.
    const ok = user
      ? await verifyPassword(body.password, user.passwordHash)
      : await verifyPassword(body.password, 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
    if (!user || !ok) {
      await audit({ userId: user?.id ?? null, actor: 'user', action: 'auth.login', result: 'failure', ip: req.ip });
      throw new AppError(401, 'invalid_credentials', 'Correo o contraseña incorrectos');
    }
    await audit({ userId: user.id, actor: 'user', action: 'auth.login', result: 'success', ip: req.ip });
    const { token } = await createSession(reply, user.id, body.client === 'mobile' ? 'bearer' : 'cookie', req.headers['user-agent']);
    return { user: publicUser(user), ...(body.client === 'mobile' ? { token } : {}) };
  });

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (req, reply) => {
    await prisma.session.delete({ where: { id: req.authSession!.id } }).catch(() => undefined);
    clearSessionCookies(reply);
    await audit({ userId: req.user!.id, actor: 'user', action: 'auth.logout', result: 'success', ip: req.ip });
    return { ok: true };
  });

  app.get('/api/auth/me', { preHandler: requireAuth }, async (req) => ({ user: publicUser(req.user!) }));

  app.get('/api/auth/sessions', { preHandler: requireAuth }, async (req) => {
    const sessions = await prisma.session.findMany({ where: { userId: req.user!.id }, orderBy: { lastUsedAt: 'desc' } });
    return sessions.map((s) => ({ id: s.id, kind: s.kind, userAgent: s.userAgent, lastUsedAt: s.lastUsedAt, current: s.id === req.authSession!.id }));
  });

  app.delete<{ Params: { id: string } }>('/api/auth/sessions/:id', { preHandler: requireAuth }, async (req) => {
    await prisma.session.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  app.post('/api/auth/password', { preHandler: requireAuth, ...strict }, async (req) => {
    const body = parseWith(z.object({ current: z.string(), next: password }), req.body);
    if (!(await verifyPassword(body.current, req.user!.passwordHash))) {
      throw new AppError(401, 'invalid_credentials', 'La contraseña actual no es correcta');
    }
    await prisma.user.update({ where: { id: req.user!.id }, data: { passwordHash: await hashPassword(body.next) } });
    // Revoke every other session.
    await prisma.session.deleteMany({ where: { userId: req.user!.id, NOT: { id: req.authSession!.id } } });
    await audit({ userId: req.user!.id, actor: 'user', action: 'auth.password_changed', result: 'success', ip: req.ip });
    return { ok: true };
  });

}
