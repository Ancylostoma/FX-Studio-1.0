import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { SCHEDULE_KINDS } from '@marla/shared';
import { prisma, isUniqueViolation } from '../db.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { schedulesQueue } from '../queue.ts';
import { describeSchedule, isValidTimezone, validateCron } from '../services/scheduleMath.ts';
import { initialNextRun } from '../services/scheduler.ts';
import { audit } from '../services/audit.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

export async function scheduleRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/schedules', async (req) => {
    const rows = await prisma.schedule.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
    const connectors = await prisma.connectorAccount.findMany({ where: { userId: req.user!.id }, select: { id: true, label: true, status: true } });
    return rows.map((s) => ({
      ...s,
      description: describeSchedule(s),
      connector: connectors.find((c) => c.id === s.connectorId) ?? null,
    }));
  });

  const base = z.object({
    name: z.string().min(1).max(120),
    kind: z.enum([...SCHEDULE_KINDS, 'reminder'] as [string, ...string[]]),
    cron: z.string().max(100).nullable().optional(),
    intervalMinutes: z.number().int().min(15).max(10080).nullable().optional(),
    timezone: z.string().optional(),
    connectorId: z.string().nullable().optional(),
    projectId: z.string().nullable().optional(),
    config: z.record(z.string(), z.unknown()).optional(),
    enabled: z.boolean().optional(),
  });

  async function validate(userId: string, b: Partial<z.infer<typeof base>>, tz: string) {
    if (b.cron) {
      const err = validateCron(b.cron, tz);
      if (err) throw badRequest(`Expresión cron inválida: ${err}`);
    }
    if (b.kind === 'connector_check' && b.connectorId) {
      const c = await prisma.connectorAccount.findFirst({ where: { id: b.connectorId, userId } });
      if (!c) throw badRequest('Conector no encontrado');
    }
    if (b.kind === 'connector_check' && b.connectorId === null) throw badRequest('Elige un conector para esta revisión');
    if (b.kind === 'agent_prompt' && b.config && !String(b.config.prompt ?? '').trim()) throw badRequest('Escribe las instrucciones para el agente');
  }

  app.post('/api/schedules', async (req) => {
    const b = parseWith(base, req.body);
    const userId = req.user!.id;
    const tz = b.timezone && isValidTimezone(b.timezone) ? b.timezone : req.user!.timezone;
    if (!b.cron && !b.intervalMinutes) throw badRequest('Indica un horario (cron) o un intervalo');
    if (b.kind === 'connector_check' && !b.connectorId) throw badRequest('Elige un conector para esta revisión');
    await validate(userId, b, tz);
    const s = await prisma.schedule.create({
      data: {
        userId,
        name: b.name,
        kind: b.kind,
        cron: b.cron ?? null,
        intervalMinutes: b.cron ? null : (b.intervalMinutes ?? null),
        timezone: tz,
        connectorId: b.connectorId ?? null,
        projectId: b.projectId ?? null,
        config: (b.config ?? {}) as object,
        enabled: b.enabled ?? true,
        nextRunAt: initialNextRun({ cron: b.cron, intervalMinutes: b.intervalMinutes, timezone: tz }),
      },
    });
    await audit({ userId, actor: 'user', action: 'schedule.created', result: 'success', details: { kind: s.kind, name: s.name } });
    return { ...s, description: describeSchedule(s) };
  });

  app.patch<{ Params: { id: string } }>('/api/schedules/:id', async (req) => {
    const b = parseWith(base.partial(), req.body);
    const userId = req.user!.id;
    const s = await prisma.schedule.findFirst({ where: { id: req.params.id, userId } });
    if (!s) throw notFound('Revisión');
    const tz = b.timezone && isValidTimezone(b.timezone) ? b.timezone : s.timezone;
    await validate(userId, { ...b, kind: b.kind ?? s.kind }, tz);
    const cron = b.cron !== undefined ? b.cron : s.cron;
    const intervalMinutes = b.intervalMinutes !== undefined ? b.intervalMinutes : s.intervalMinutes;
    const timingChanged = b.cron !== undefined || b.intervalMinutes !== undefined || b.timezone !== undefined;
    const updated = await prisma.schedule.update({
      where: { id: s.id },
      data: {
        ...b,
        config: (b.config ?? s.config) as object,
        cron: cron ?? null,
        intervalMinutes: cron ? null : (intervalMinutes ?? null),
        timezone: tz,
        ...(timingChanged ? { nextRunAt: initialNextRun({ cron, intervalMinutes, timezone: tz }) } : {}),
      },
    });
    return { ...updated, description: describeSchedule(updated) };
  });

  app.post<{ Params: { id: string } }>('/api/schedules/:id/pause', async (req) => {
    const r = await prisma.schedule.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { paused: true } });
    if (!r.count) throw notFound('Revisión');
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/schedules/:id/resume', async (req) => {
    const s = await prisma.schedule.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!s) throw notFound('Revisión');
    await prisma.schedule.update({
      where: { id: s.id },
      data: { paused: false, enabled: true, nextRunAt: s.nextRunAt && s.nextRunAt > new Date() ? s.nextRunAt : initialNextRun(s) },
    });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/schedules/:id/disable', async (req) => {
    const r = await prisma.schedule.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { enabled: false } });
    if (!r.count) throw notFound('Revisión');
    return { ok: true };
  });

  /** Runs a schedule now (manual trigger), without changing its regular timing. */
  app.post<{ Params: { id: string } }>('/api/schedules/:id/run', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const s = await prisma.schedule.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!s) throw notFound('Revisión');
    if (req.user!.automationStopped) throw badRequest('La parada de emergencia está activa');
    const planned = new Date();
    planned.setSeconds(0, 0);
    try {
      const jr = await prisma.jobRun.create({
        data: { scheduleId: s.id, userId: s.userId, kind: s.kind, idempotencyKey: `${s.id}:manual:${planned.toISOString()}`, scheduledFor: planned },
      });
      await schedulesQueue().add('run-schedule', { jobRunId: jr.id }, { jobId: jr.id });
      return { jobRunId: jr.id };
    } catch (err) {
      if (isUniqueViolation(err)) throw badRequest('Ya se lanzó esta revisión hace un momento');
      throw err;
    }
  });

  app.delete<{ Params: { id: string } }>('/api/schedules/:id', async (req) => {
    await prisma.schedule.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  app.get<{ Querystring: { scheduleId?: string } }>('/api/job-runs', async (req) =>
    prisma.jobRun.findMany({
      where: { userId: req.user!.id, ...(req.query.scheduleId ? { scheduleId: req.query.scheduleId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
  );
}
