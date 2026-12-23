import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.ts';
import { notFound } from '../lib/errors.ts';
import { approveAndExecute, rejectApproval } from '../services/approvals.ts';
import { streamEvents } from '../http/sse.ts';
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
    approveAndExecute(req.user!.id, req.params.id, req.ip, (req.body as { version?: number } | null)?.version),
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
  app.get('/api/events', streamEvents);
}
