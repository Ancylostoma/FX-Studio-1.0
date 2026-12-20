import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.ts';
import { generateBriefing } from '../services/briefing.ts';
import { describeSchedule } from '../services/scheduleMath.ts';
import { requireAuth } from '../http/auth.ts';
import { permissionsOf } from '../connectors/base.ts';

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/dashboard', async (req) => {
    const userId = req.user!.id;
    const now = new Date();
    const in7 = new Date(now.getTime() + 7 * 86400_000);
    const [priorities, upcoming, approvals, alerts, activity, nextSchedule, briefing, connectors, unread, providers, failingSchedules] = await Promise.all([
      prisma.task.findMany({
        where: { userId, status: { notIn: ['completed'] }, OR: [{ priority: { in: ['urgent', 'high'] } }, { dueAt: { lte: new Date(now.getTime() + 86400_000) } }] },
        orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }],
        take: 8,
      }),
      prisma.task.findMany({ where: { userId, status: { notIn: ['completed'] }, dueAt: { gte: now, lte: in7 } }, orderBy: { dueAt: 'asc' }, take: 10 }),
      prisma.approval.findMany({ where: { userId, status: 'pending' }, orderBy: { createdAt: 'desc' }, take: 5 }),
      prisma.notification.findMany({ where: { userId, readAt: null, important: true }, orderBy: { createdAt: 'desc' }, take: 5 }),
      prisma.activityEvent.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 8 }),
      prisma.schedule.findFirst({ where: { userId, enabled: true, paused: false, nextRunAt: { not: null } }, orderBy: { nextRunAt: 'asc' } }),
      prisma.briefing.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' } }),
      prisma.connectorAccount.findMany({ where: { userId } }),
      prisma.notification.count({ where: { userId, readAt: null } }),
      prisma.aiProviderConfig.count({ where: { userId } }),
      prisma.schedule.count({ where: { userId, enabled: true, lastStatus: 'failed' } }),
    ]);
    return {
      user: { name: req.user!.name, timezone: req.user!.timezone, automationStopped: req.user!.automationStopped, aiConsent: req.user!.aiConsent },
      priorities,
      upcoming,
      approvals,
      alerts,
      activity,
      nextSchedule: nextSchedule ? { id: nextSchedule.id, name: nextSchedule.name, nextRunAt: nextSchedule.nextRunAt, description: describeSchedule(nextSchedule) } : null,
      briefing,
      connectors: connectors.map((c) => ({ id: c.id, type: c.type, label: c.label, status: c.status, lastError: c.lastError, aiAllowed: permissionsOf(c).ai })),
      unreadNotifications: unread,
      setup: { hasProvider: providers > 0, hasConnector: connectors.length > 0, failingSchedules },
    };
  });

  app.get('/api/briefings', async (req) => prisma.briefing.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' }, take: 20 }));

  app.post<{ Body: { kind?: 'daily' | 'weekly' } }>('/api/briefings/generate', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req) => {
    const kind = req.body?.kind === 'weekly' ? 'weekly' : 'daily';
    return generateBriefing(req.user!.id, kind, { notifyUser: false });
  });
}
