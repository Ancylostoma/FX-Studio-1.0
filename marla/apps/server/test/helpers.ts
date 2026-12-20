import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { hashPassword } from '../src/lib/crypto.ts';
import { createSession } from '../src/http/auth.ts';
import { seedDefaultsForUser } from '../src/services/defaults.ts';

/** Empties every application table (keeps the migrations table). */
export async function resetDb() {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (!rows.length) return;
  await prisma.$executeRawUnsafe(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export async function makeApp(): Promise<FastifyInstance> {
  const app = await buildApp({ logger: false });
  await app.ready();
  return app;
}

/** Creates a user directly in the database and returns a bearer token (mobile-style session). */
export async function createUser(opts: { email?: string; aiConsent?: boolean; seed?: boolean } = {}) {
  const user = await prisma.user.create({
    data: {
      email: opts.email ?? `user${Math.random().toString(36).slice(2, 8)}@example.com`,
      name: 'Prueba',
      passwordHash: await hashPassword('contraseña-segura-1'),
      timezone: 'America/New_York',
      aiConsent: opts.aiConsent ?? false,
    },
  });
  if (opts.seed) await seedDefaultsForUser(user.id);
  const { token } = await createSession(null, user.id, 'bearer');
  return { user, token, auth: { authorization: `Bearer ${token}` } };
}

/** Extracts cookies from a light-my-request response into a Cookie header + the CSRF value. */
export function cookieJar(res: LightMyRequestResponse) {
  const cookies = res.cookies as Array<{ name: string; value: string }>;
  const header = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  const csrf = cookies.find((c) => c.name === 'marla_csrf')?.value ?? '';
  return { cookie: header, csrf };
}

export interface MockRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
  json<T = any>(): T;
}
export type MockHandler = (req: MockRequest, res: http.ServerResponse) => void | Promise<void>;

/** Starts a local HTTP server that records every request. Used to test adapters against real HTTP. */
export async function mockServer(handler: MockHandler) {
  const requests: MockRequest[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const r: MockRequest = { method: req.method ?? 'GET', url: req.url ?? '/', headers: req.headers, body, json: () => JSON.parse(body) };
      requests.push(r);
      try {
        await handler(r, res);
      } catch (err) {
        res.statusCode = 500;
        res.end(String(err));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export function sendJson(res: http.ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
}
