import { prisma, isUniqueViolation } from '../db.ts';
import { schedulesQueue } from '../queue.ts';
import { computeNextRun } from './scheduleMath.ts';

/**
 * Database-driven scheduler.
 *  - Postgres is the source of truth (Schedule.nextRunAt), so restarts lose nothing.
 *  - Each tick claims due schedules with an optimistic update (WHERE nextRunAt = old value),
 *    so several workers never fire the same occurrence twice.
 *  - JobRun.idempotencyKey = scheduleId + planned time: a unique constraint is a second guard.
 *  - Missed occurrences (server down) collapse into ONE catch-up run.
 *  - Execution happens in BullMQ with retries and exponential backoff.
 */
export async function schedulerTick(now = new Date(), opts: { enqueue?: boolean } = {}) {
  const enqueue = opts.enqueue !== false;
  const due = await prisma.schedule.findMany({
    where: { enabled: true, paused: false, nextRunAt: { lte: now }, user: { automationStopped: false } },
    orderBy: { nextRunAt: 'asc' },
    take: 100,
  });
  const created: string[] = [];
  for (const s of due) {
    const planned = s.nextRunAt!;
    const next = computeNextRun(s, now > planned ? now : planned);
    const claimed = await prisma.schedule.updateMany({
      where: { id: s.id, nextRunAt: planned, enabled: true, paused: false },
      data: next ? { nextRunAt: next } : { nextRunAt: null, enabled: false }, // one-shot (reminders)
    });
    if (claimed.count === 0) continue; // another worker took it
    try {
      const jr = await prisma.jobRun.create({
        data: {
          scheduleId: s.id,
          userId: s.userId,
          kind: s.kind,
          idempotencyKey: `${s.id}:${planned.toISOString()}`,
          scheduledFor: planned,
        },
      });
      created.push(jr.id);
      if (enqueue) await schedulesQueue().add('run-schedule', { jobRunId: jr.id }, { jobId: jr.id });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
    }
  }
  return created;
}

/**
 * Recovery after restarts: re-enqueue JobRuns that were recorded but never reached the queue,
 * and fail runs stuck in "running" (worker crashed mid-execution; BullMQ retries stalled jobs).
 */
export async function recoverJobRuns(now = new Date()) {
  const orphanQueued = await prisma.jobRun.findMany({
    where: { status: 'queued', createdAt: { lt: new Date(now.getTime() - 60_000) } },
    take: 200,
  });
  for (const jr of orphanQueued) {
    await schedulesQueue().add('run-schedule', { jobRunId: jr.id }, { jobId: jr.id }); // jobId dedupes
  }
  const stuck = await prisma.jobRun.updateMany({
    where: { status: 'running', startedAt: { lt: new Date(now.getTime() - 30 * 60_000) } },
    data: { status: 'failed', error: 'Interrumpido (reinicio del servidor)', finishedAt: now },
  });
  const staleRuns = await prisma.agentRun.updateMany({
    where: { status: { in: ['running', 'pending'] }, updatedAt: { lt: new Date(now.getTime() - 30 * 60_000) } },
    data: { status: 'failed', error: 'Interrumpido (reinicio del servidor)', finishedAt: now },
  });
  return { requeued: orphanQueued.length, stuckFailed: stuck.count, staleRuns: staleRuns.count };
}

/** Initializes nextRunAt for a new or edited schedule. */
export function initialNextRun(s: { cron?: string | null; intervalMinutes?: number | null; timezone: string }, from = new Date()) {
  return computeNextRun(s, from);
}
