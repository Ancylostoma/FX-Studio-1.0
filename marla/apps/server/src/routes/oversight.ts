import type { FastifyInstance } from 'fastify';
import { corsOrigins } from '../config.ts';
import { prisma } from '../db.ts';
import { notFound } from '../lib/errors.ts';
import { approveAndExecute, rejectApproval } from '../services/approvals.ts';
import { onUserEvent } from '../services/events.ts';
import { requireAuth } from '../http/auth.ts';

/** Approvals, activity timeline, audit log, notifications and the realtime SSE stream. */
export async function oversightRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  /* ---------------------------- Approvals ---------------------------- */
  app.get<{ Querystring: { status?: string } }>('/api/approvals', async (req) =>
    prisma.approval.findMany({
      where: { userId: req.user!.id, ...(req.query.status ? { status: req.query.status } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  );

  app.get<{ Params: { id: string } }>('/api/approvals/:id', async (req) => {
    const a = await prisma.approval.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!a) throw notFound('Solicitud');
    return a;
  });

  app.post<{ Params: { id: string } }>('/api/approvals/:id/approve', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) =>
    approveAndExecute(req.user!.id, req.params.id, req.ip),
  );

  app.post<{ Params: { id: string } }>('/api/approvals/:id/reject', async (req) => rejectApproval(req.user!.id, req.params.id, req.ip));

  /* ---------------------------- Activity ----------------------------- */
  app.get<{ Querystring: { runId?: string; before?: string; type?: string } }>('/api/activity', async (req) =>
    prisma.activityEvent.findMany({
      where: {
        userId: req.user!.id,
        ...(req.query.runId ? { runId: req.query.runId } : {}),
        ...(req.query.type ? { type: { startsWith: req.query.type } } : {}),
        ...(req.query.before ? { createdAt: { lt: new Date(req.query.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  );

  app.get<{ Querystring: { before?: string } }>('/api/audit', async (req) =>
    prisma.auditLog.findMany({
      where: { userId: req.user!.id, ...(req.query.before ? { createdAt: { lt: new Date(req.query.before) } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  );

  /* -------------------------- Notifications -------------------------- */
  app.get<{ Querystring: { unread?: string } }>('/api/notifications', async (req) => {
    const where = { userId: req.user!.id, ...(req.query.unread === 'true' ? { readAt: null } : {}) };
    const [items, unread] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
      prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }),
    ]);
    return { items, unread };
  });

  app.post<{ Params: { id: string } }>('/api/notifications/:id/read', async (req) => {
    await prisma.notification.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { readAt: new Date() } });
    return { ok: true };
  });

  app.post('/api/notifications/read-all', async (req) => {
    const r = await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
    return { updated: r.count };
  });

  /* ------------------------ Server-Sent Events ------------------------ */
  app.get('/api/events', async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      // Hijacked responses bypass @fastify/cors: only echo allow-listed origins (never arbitrary ones).
      ...(req.headers.origin && corsOrigins.includes(req.headers.origin)
        ? { 'access-control-allow-origin': req.headers.origin, 'access-control-allow-credentials': 'true', vary: 'Origin' }
        : {}),
    });
    res.write(`event: ready\ndata: {}\n\n`);
    const off = onUserEvent(req.user!.id, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
    const ping = setInterval(() => res.write(`: ping\n\n`), 25_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      off();
    });
  });
}
