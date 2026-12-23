import { prisma, asObject, Prisma } from '../db.ts';
import { errorMessage } from '../lib/errors.ts';
import { repeatNow } from './missions/index.ts';
import { redactString } from '../lib/redact.ts';
import { markHealth, permissionsOf } from '../connectors/base.ts';
import { runConnectorCheck } from '../connectors/registry.ts';
import { runAgent } from '../agent/runner.ts';
import { generateBriefing } from './briefing.ts';
import { notify } from './notifications.ts';
import { recordActivity } from './audit.ts';
import { BudgetError } from './budget.ts';
import { describeSchedule } from './scheduleMath.ts';

export class RetryableJobError extends Error {}

/** Executes one JobRun. Idempotent: completed/skipped runs are never executed again. */
export async function executeJobRun(jobRunId: string, attempt = 1, maxAttempts = 3) {
  const jr = await prisma.jobRun.findUnique({ where: { id: jobRunId }, include: { schedule: true, user: true } });
  if (!jr) return { skipped: true, reason: 'missing' };
  if (jr.status === 'completed' || jr.status === 'skipped') return { skipped: true, reason: jr.status };
  if (jr.user.automationStopped) {
    await prisma.jobRun.update({ where: { id: jr.id }, data: { status: 'skipped', error: 'Parada de emergencia activa', finishedAt: new Date() } });
    return { skipped: true, reason: 'stopped' };
  }
  const s = jr.schedule;
  if (!s) {
    await prisma.jobRun.update({ where: { id: jr.id }, data: { status: 'skipped', error: 'La revisión fue eliminada', finishedAt: new Date() } });
    return { skipped: true, reason: 'schedule_deleted' };
  }

  await prisma.jobRun.update({ where: { id: jr.id }, data: { status: 'running', attempts: attempt, startedAt: new Date() } });
  await recordActivity({ userId: jr.userId, type: 'schedule.run', summary: `Revisión programada: ${s.name} (${describeSchedule(s)})`, details: { scheduleId: s.id, jobRunId: jr.id } });

  try {
    const output = await runKind(s, jr.userId, jr.id);
    await prisma.jobRun.update({ where: { id: jr.id }, data: { status: 'completed', finishedAt: new Date(), output: output as Prisma.InputJsonValue, error: null } });
    await prisma.schedule.update({
      where: { id: s.id },
      data: { lastRunAt: new Date(), lastSuccessAt: new Date(), lastStatus: 'completed', lastError: null, consecutiveFailures: 0 },
    });
    return { skipped: false, output };
  } catch (err) {
    const msg = redactString(errorMessage(err)).slice(0, 500);
    if (err instanceof BudgetError) {
      // Not a failure: it waits for money. Only the latest one of each schedule is worth doing later.
      await prisma.jobRun.updateMany({ where: { scheduleId: s.id, status: 'waiting_budget' }, data: { status: 'skipped', error: 'La sustituye una más reciente', finishedAt: new Date() } });
      await prisma.jobRun.update({ where: { id: jr.id }, data: { status: 'waiting_budget', error: msg } });
      await prisma.schedule.update({ where: { id: s.id }, data: { lastRunAt: new Date(), lastStatus: 'waiting_budget', lastError: msg } });
      return { skipped: true, reason: 'waiting_budget' };
    }
    const final = attempt >= maxAttempts;
    await prisma.jobRun.update({ where: { id: jr.id }, data: { status: final ? 'failed' : 'queued', error: msg, finishedAt: final ? new Date() : null } });
    if (final) {
      const updated = await prisma.schedule.update({
        where: { id: s.id },
        data: { lastRunAt: new Date(), lastStatus: 'failed', lastError: msg, consecutiveFailures: { increment: 1 } },
      });
      await recordActivity({ userId: jr.userId, type: 'error', summary: `La revisión "${s.name}" falló: ${msg.slice(0, 160)}` });
      await notify({
        userId: jr.userId,
        kind: 'error',
        title: `Falló la revisión "${s.name}"`,
        body: msg,
        link: '/schedules',
        important: updated.consecutiveFailures >= 3,
        dedupeKey: `schedule-fail:${s.id}:${new Date().toISOString().slice(0, 10)}`,
      });
    }
    throw err;
  }
}

async function runKind(
  s: NonNullable<Awaited<ReturnType<typeof prisma.schedule.findUnique>>>,
  userId: string,
  jobRunId: string,
): Promise<Record<string, unknown>> {
  const cfg = asObject<Record<string, unknown>>(s.config);
  switch (s.kind) {
    case 'daily_briefing': {
      const b = await generateBriefing(userId, 'daily');
      return { briefingId: b.id };
    }
    case 'weekly_report': {
      const b = await generateBriefing(userId, 'weekly');
      return { briefingId: b.id };
    }
    case 'connector_check': {
      if (!s.connectorId) throw new Error('La revisión no tiene conector asignado');
      const c = await prisma.connectorAccount.findFirst({ where: { id: s.connectorId, userId } });
      if (!c) throw new Error('El conector ya no existe');
      if (!permissionsOf(c).read) throw new Error('El conector no tiene permiso de lectura');
      if (c.status === 'not_configured' || c.status === 'disconnected') {
        await notify({ userId, kind: 'alert', title: `${c.label} está desconectado`, body: 'Vuelve a conectarlo para que Juanita pueda revisarlo.', link: '/connectors', important: true, dedupeKey: `disconnected:${c.id}:${new Date().toISOString().slice(0, 10)}` });
        throw new Error(`${c.label} no está conectado`);
      }
      try {
        const r = await runConnectorCheck(c);
        await markHealth(c.id, true);
        await recordActivity({ userId, type: 'connector.check', summary: `${c.label}: ${r.summary}`, connector: c.type, dataAccessed: c.label });
        for (const change of r.changes) {
          await notify({ userId, kind: 'info', title: `Cambio detectado en ${c.label}`, body: change, link: '/connectors', dedupeKey: `change:${c.id}:${change}`.slice(0, 190) });
        }
        const day = new Date().toISOString().slice(0, 10);
        for (const item of r.items.filter((i) => i.urgent).slice(0, 5)) {
          await notify({ userId, kind: 'deadline', title: `${c.label}: requiere atención`, body: `${item.title}${item.detail ? ` — ${item.detail}` : ''}`, link: item.url ?? '/connectors', important: true, dedupeKey: `urgent:${c.id}:${item.title}:${day}`.slice(0, 190) });
        }
        return { summary: r.summary, changes: r.changes.length, urgent: r.items.filter((i) => i.urgent).length, demo: r.demo ?? false };
      } catch (err) {
        await markHealth(c.id, false, redactString(errorMessage(err)));
        throw err;
      }
    }
    case 'deadline_monitor': {
      const hours = Number(cfg.hours ?? 48);
      const until = new Date(Date.now() + hours * 3600_000);
      const tasks = await prisma.task.findMany({ where: { userId, status: { notIn: ['completed'] }, dueAt: { lte: until } }, orderBy: { dueAt: 'asc' } });
      const day = new Date().toISOString().slice(0, 10);
      for (const t of tasks) {
        const overdue = t.dueAt! < new Date();
        await notify({
          userId,
          kind: 'deadline',
          title: overdue ? 'Tarea vencida' : 'Fecha límite próxima',
          body: `${t.title} — ${t.dueAt!.toLocaleString('es-ES')}`,
          link: '/tasks',
          important: overdue || t.priority === 'urgent',
          dedupeKey: `deadline:${t.id}:${day}`,
        });
      }
      return { notified: tasks.length };
    }
    case 'agent_prompt': {
      const prompt = String(cfg.prompt ?? '').trim();
      if (!prompt) throw new Error('La revisión no tiene instrucciones para el agente');
      const { run, output, outOfBudget } = await runAgent({ userId, input: prompt, trigger: 'schedule', scheduleId: s.id });
      if (outOfBudget) throw new BudgetError(output);
      if (run.status === 'failed') throw new Error(run.error ?? 'El agente falló');
      await notify({ userId, kind: 'info', title: `Resultado: ${s.name}`, body: output.slice(0, 1500) || 'Sin resultado de texto', link: `/activity?run=${run.id}`, dedupeKey: `agent-run:${run.id}` });
      return { runId: run.id, status: run.status };
    }
    case 'mission':
      return repeatNow(userId, s.id, String(cfg.missionId), jobRunId);
    case 'reminder': {
      await notify({ userId, kind: 'deadline', title: String(cfg.title ?? s.name), body: String(cfg.body ?? ''), important: true, dedupeKey: `reminder:${jobRunId}` }); // one per run (retries of the same run don't duplicate)
      return { reminded: true };
    }
    default:
      throw new Error(`Tipo de revisión desconocido: ${s.kind}`);
  }
}
