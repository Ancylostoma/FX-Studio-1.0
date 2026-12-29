import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { config } from '../../src/config.ts';
import { prisma } from '../../src/db.ts';
import { cookieJar, makeApp, resetDb } from '../helpers.ts';

let app: FastifyInstance;

beforeAll(async () => {
  await resetDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});

describe('authentication', () => {
  let web: { cookie: string; csrf: string };

  it('reports that the first account can be created', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(res.json()).toEqual({ hasUsers: false, registrationOpen: true, needsSetupCode: false });
  });

  it('asks for the installation code when the server has one, so nobody else becomes the owner', async () => {
    config.SETUP_CODE = 'abc123';
    try {
      expect((await app.inject({ url: '/api/auth/status' })).json()).toMatchObject({ needsSetupCode: true });
      const register = (setupCode?: string) => app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'x@y.co', name: 'X', password: 'una-clave-larga', setupCode } });
      expect((await register()).json()).toMatchObject({ error: 'setup_code_required' });
      expect((await register('abc124')).statusCode).toBe(403);
      expect(await prisma.user.count()).toBe(0);
      expect((await register(' abc123 ')).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/auth/status' })).json()).toMatchObject({ needsSetupCode: false });
    } finally {
      config.SETUP_CODE = undefined;
      await prisma.user.deleteMany();
    }
  });

  it('rejects weak passwords', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'a@b.co', name: 'A', password: 'corta' } });
    expect(res.statusCode).toBe(400);
  });

  it('registers the owner with httpOnly session + CSRF cookies and seeds default schedules', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { email: 'Owner@Example.com', name: 'Dueña', password: 'una-contraseña-larga', timezone: 'Europe/Madrid' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.user.email).toBe('owner@example.com');
    expect(body.user.timezone).toBe('Europe/Madrid');
    expect(body.token).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    const session = res.cookies.find((c) => c.name === 'marla_session')!;
    expect(session.httpOnly).toBe(true);
    expect(res.cookies.find((c) => c.name === 'marla_csrf')!.httpOnly).toBeFalsy();
    web = cookieJar(res);
    const schedules = await prisma.schedule.findMany({ where: { userId: body.user.id } });
    expect(schedules.map((s) => s.kind).sort()).toEqual(['daily_briefing', 'deadline_monitor', 'weekly_report']);
    expect(schedules.every((s) => s.timezone === 'Europe/Madrid' && s.nextRunAt)).toBe(true);
    const stored = await prisma.user.findUniqueOrThrow({ where: { email: 'owner@example.com' } });
    expect(stored.passwordHash).toMatch(/^scrypt\$/);
  });

  it('closes registration after the first account', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'x@example.com', name: 'X', password: 'una-contraseña-larga' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('registration_closed');
  });

  it('requires authentication', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/auth/me' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/tasks' })).statusCode).toBe(401);
  });

  it('accepts the cookie session for reads but enforces CSRF on writes', async () => {
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: web.cookie } });
    expect(me.statusCode).toBe(200);
    const noCsrf = await app.inject({ method: 'POST', url: '/api/tasks', headers: { cookie: web.cookie }, payload: { title: 'X' } });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json().error).toBe('csrf');
    const badCsrf = await app.inject({ method: 'POST', url: '/api/tasks', headers: { cookie: web.cookie, 'x-marla-csrf': 'nope' }, payload: { title: 'X' } });
    expect(badCsrf.statusCode).toBe(403);
    const ok = await app.inject({ method: 'POST', url: '/api/tasks', headers: { cookie: web.cookie, 'x-marla-csrf': web.csrf }, payload: { title: 'Con CSRF' } });
    expect(ok.statusCode).toBe(200);
  });

  it('issues bearer tokens for the mobile app that cannot be replayed as cookies', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'owner@example.com', password: 'una-contraseña-larga', client: 'mobile' } });
    expect(res.statusCode).toBe(200);
    const { token } = res.json();
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(res.cookies).toHaveLength(0);
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    // Bearer requests do not need CSRF (no ambient credentials).
    const w = await app.inject({ method: 'POST', url: '/api/tasks', headers: { authorization: `Bearer ${token}` }, payload: { title: 'Desde el móvil' } });
    expect(w.statusCode).toBe(200);
    const asCookie = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: `marla_session=${token}` } });
    expect(asCookie.statusCode).toBe(401);
    // Only the hash is stored.
    const raw = await prisma.session.findMany();
    expect(raw.some((s) => s.tokenHash === token)).toBe(false);
  });

  it('rejects wrong passwords and records failures in the audit log', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'owner@example.com', password: 'incorrecta-123' } });
    expect(res.statusCode).toBe(401);
    const unknown = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'nadie@example.com', password: 'incorrecta-123' } });
    expect(unknown.statusCode).toBe(401);
    expect(unknown.json().message).toBe(res.json().message);
    const failures = await prisma.auditLog.count({ where: { action: 'auth.login', result: 'failure' } });
    expect(failures).toBe(2);
  });

  it('changing the password revokes the other sessions', async () => {
    const before = await prisma.session.count();
    expect(before).toBeGreaterThanOrEqual(2);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/password',
      headers: { cookie: web.cookie, 'x-marla-csrf': web.csrf },
      payload: { current: 'una-contraseña-larga', next: 'otra-contraseña-larga' },
    });
    expect(res.statusCode).toBe(200);
    expect(await prisma.session.count()).toBe(1);
  });

  it('logs out and invalidates the session', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: web.cookie, 'x-marla-csrf': web.csrf } });
    expect(res.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: web.cookie } })).statusCode).toBe(401);
  });

  it('rate-limits repeated login attempts', async () => {
    const codes: number[] = [];
    let said = '';
    for (let i = 0; i < 8; i++) {
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'owner@example.com', password: 'mal-intento-1' } });
      codes.push(r.statusCode);
      said = r.json().message;
    }
    expect(codes).toContain(429);
    expect(said).toMatch(/^Demasiados intentos seguidos\. Vuelve a probar en \d+ minutos\.$/);
  });
});
