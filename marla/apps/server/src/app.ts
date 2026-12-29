import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { config, corsOrigins, isProd } from './config.ts';
import { prisma } from './db.ts';
import { AppError } from './lib/errors.ts';
import { PINO_REDACT_PATHS, redactString } from './lib/redact.ts';
import { authRoutes } from './routes/auth.ts';
import { settingsRoutes } from './routes/settings.ts';
import { providerRoutes } from './routes/providers.ts';
import { chatRoutes } from './routes/chat.ts';
import { workRoutes } from './routes/work.ts';
import { oversightRoutes } from './routes/oversight.ts';
import { scheduleRoutes } from './routes/schedules.ts';
import { connectorRoutes } from './routes/connectors.ts';
import { facebookRoutes } from './routes/facebook.ts';
import { contentRoutes } from './routes/content.ts';
import { adRoutes } from './routes/ads.ts';
import { aiRoutes } from './routes/ai.ts';
import { extensionRoutes } from './routes/extension.ts';
import { controlRoutes } from './routes/control.ts';
import { mediaFiles, publicationRoutes } from './routes/publications.ts';
import { requireAuth, requireExtension } from './http/auth.ts';
import { dashboardRoutes } from './routes/dashboard.ts';

export async function buildApp(opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : { level: config.LOG_LEVEL, redact: { paths: PINO_REDACT_PATHS, censor: '[REDACTED]' } },
    trustProxy: true,
    bodyLimit: 12 * 1024 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        manifestSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  });
  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'x-marla-csrf'],
  });
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    // The web, the phone and the extension can share one address (Docker and Tailscale show a single one).
    max: 600,
    timeWindow: '1 minute',
    // The files of the page do not count: opening it takes fifty, and running out left it blank.
    allowList: (req) => req.url === '/api/health' || !req.url.startsWith('/api/'),
  });
  await app.register(multipart, { limits: { fileSize: config.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: err.code, message: err.message, details: err.details });
    }
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode === 429) {
      const wait = Number(reply.getHeader('retry-after')) || 60;
      return reply.status(429).send({ error: 'too_many', message: `Demasiados intentos seguidos. Vuelve a probar en ${wait < 60 ? `${wait} segundos` : wait < 120 ? '1 minuto' : `${Math.ceil(wait / 60)} minutos`}.` });
    }
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: e.code ?? 'request_error', message: e.message });
    }
    req.log.error({ err: redactString(String(e.message)) }, 'unhandled error');
    return reply.status(500).send({ error: 'internal', message: isProd ? 'Error interno del servidor' : redactString(String(e.message)) });
  });

  app.get('/api/health', async () => {
    const checks: Record<string, string> = {};
    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.database = 'ok';
    } catch {
      checks.database = 'error';
    }
    const ok = Object.values(checks).every((v) => v === 'ok');
    return { ok, version: '0.1.0', checks };
  });

  await app.register(authRoutes);
  await app.register(settingsRoutes);
  await app.register(providerRoutes);
  await app.register(chatRoutes);
  await app.register(workRoutes);
  await app.register(oversightRoutes);
  await app.register(scheduleRoutes);
  await app.register(connectorRoutes);
  await app.register(facebookRoutes);
  await app.register(contentRoutes);
  await app.register(adRoutes);
  await app.register(aiRoutes);
  await app.register(extensionRoutes);
  await app.register(controlRoutes('/api/control', requireAuth, 'web'));
  await app.register(controlRoutes('/api/extension/control', requireExtension, 'extension'));
  await app.register(publicationRoutes('/api', requireAuth));
  await app.register(publicationRoutes('/api/extension', requireExtension));
  await app.register(mediaFiles);
  await app.register(dashboardRoutes);

  // Optional: serve the built web app from the API (single-container deployment).
  const webDist = config.SERVE_WEB_DIST ? path.resolve(config.SERVE_WEB_DIST) : null;
  if (webDist && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'not_found', message: 'Ruta no encontrada' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
