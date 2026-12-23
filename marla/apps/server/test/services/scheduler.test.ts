import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { prisma } from '../../src/db.ts';
import { schedulerTick, recoverJobRuns } from '../../src/services/scheduler.ts';
import { executeJobRun } from '../../src/services/jobs.ts';
import { emergencyStop } from '../../src/services/automation.ts';
import { closeQueues, enqueueSchedule, pendingSchedules, workSchedules } from '../../src/queue.ts';
import { createUser, resetDb } from '../helpers.ts';

beforeEach(async () => {
  await resetDb();
});
afterAll(async () => {
  await closeQueues();
});

async function schedule(userId: string, data: Partial<Parameters<typeof prisma.schedule.create>[0]['data']> = {}) {
  return prisma.schedule.create({
    data: {
      userId,
      name: 'Prueba',
      kind: 'deadline_monitor',
      intervalMinutes: 60,
      timezone: 'UTC',
      nextRunAt: new Date('2026-06-01T08:00:00Z'),
      config: { hours: 48 },
      ...data,
    } as never,
  });
}

describe('database-driven scheduler', () => {
  it('fires a due schedule once even when several workers tick concurrently', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id);
    const now = new Date('2026-06-01T08:00:30Z');
    const results = await Promise.all([schedulerTick(now, { enqueue: false }), schedulerTick(now, { enqueue: false }), schedulerTick(now, { enqueue: false })]);
    expect(results.flat()).toHaveLength(1);
    const runs = await prisma.jobRun.findMany({ where: { scheduleId: s.id } });
    expect(runs).toHaveLength(1);
    expect(runs[0]!.idempotencyKey).toBe(`${s.id}:2026-06-01T08:00:00.000Z`);
    const after = await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.nextRunAt!.toISOString()).toBe('2026-06-01T09:00:30.000Z');
  });

  it('collapses missed occurrences after downtime into a single catch-up run', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id, { kind: 'daily_briefing', intervalMinutes: null, cron: '0 8 * * *', timezone: 'Europe/Madrid', nextRunAt: new Date('2026-06-01T06:00:00Z') });
    // Server was down for three days.
    const now = new Date('2026-06-04T12:00:00Z');
    expect(await schedulerTick(now, { enqueue: false })).toHaveLength(1);
    expect(await schedulerTick(now, { enqueue: false })).toHaveLength(0);
    const after = await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } });
    // Next run is the next 08:00 Madrid time (06:00Z in summer) after "now".
    expect(after.nextRunAt!.toISOString()).toBe('2026-06-05T06:00:00.000Z');
  });

  it('never fires paused, disabled or STOPPED schedules', async () => {
    const a = await createUser();
    await schedule(a.user.id, { paused: true });
    await schedule(a.user.id, { enabled: false });
    const b = await createUser();
    await schedule(b.user.id);
    await emergencyStop(b.user.id);
    expect(await schedulerTick(new Date('2026-06-01T09:00:00Z'), { enqueue: false })).toHaveLength(0);
  });

  it('disables one-shot reminders after firing and notifies once', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id, { kind: 'reminder', intervalMinutes: null, config: { title: 'Llamar al banco' } });
    const [jr] = await schedulerTick(new Date('2026-06-01T08:01:00Z'), { enqueue: false });
    const after = await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.enabled).toBe(false);
    expect(after.nextRunAt).toBeNull();
    await executeJobRun(jr!);
    await executeJobRun(jr!); // idempotent: second call is skipped
    const n = await prisma.notification.findMany({ where: { userId: user.id, kind: 'deadline' } });
    expect(n).toHaveLength(1);
    expect(n[0]!.title).toBe('Llamar al banco');
  });

  it('recurring reminders notify on every occurrence (not only the first)', async () => {
    const { user } = await createUser();
    await schedule(user.id, { kind: 'reminder', intervalMinutes: null, cron: '0 9 * * *', timezone: 'UTC', nextRunAt: new Date('2026-06-01T09:00:00Z'), config: { title: 'Tomar la medicina' } });
    const [day1] = await schedulerTick(new Date('2026-06-01T09:00:10Z'), { enqueue: false });
    const [day2] = await schedulerTick(new Date('2026-06-02T09:00:10Z'), { enqueue: false });
    expect(day1).toBeDefined();
    expect(day2).toBeDefined();
    await executeJobRun(day1!);
    await executeJobRun(day2!);
    const n = await prisma.notification.findMany({ where: { userId: user.id, kind: 'deadline' } });
    expect(n).toHaveLength(2);
  });
});

describe('job execution', () => {
  it('deadline monitor notifies once per task per day and updates schedule health', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id);
    await prisma.task.createMany({
      data: [
        { userId: user.id, title: 'Entregar informe', dueAt: new Date(Date.now() + 3600_000) },
        { userId: user.id, title: 'Vencida', dueAt: new Date(Date.now() - 3600_000) },
        { userId: user.id, title: 'Lejana', dueAt: new Date(Date.now() + 30 * 86400_000) },
        { userId: user.id, title: 'Hecha', status: 'completed', dueAt: new Date(Date.now() + 3600_000) },
      ],
    });
    const jr1 = await prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: 'k1', scheduledFor: new Date() } });
    const jr2 = await prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: 'k2', scheduledFor: new Date() } });
    const r = await executeJobRun(jr1.id);
    expect(r).toMatchObject({ skipped: false, output: { notified: 2 } });
    await executeJobRun(jr2.id);
    const notes = await prisma.notification.findMany({ where: { userId: user.id, kind: 'deadline' } });
    expect(notes.map((x) => x.title).sort()).toEqual(['Fecha límite próxima', 'Tarea vencida']);
    const after = await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.lastStatus).toBe('completed');
    expect(after.lastSuccessAt).not.toBeNull();
  });

  it('retries failures and records the final failure on the schedule', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id, { kind: 'agent_prompt', config: {} });
    const jr = await prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: 'f1', scheduledFor: new Date() } });
    await expect(executeJobRun(jr.id, 1, 2)).rejects.toThrow(/instrucciones/);
    expect((await prisma.jobRun.findUniqueOrThrow({ where: { id: jr.id } })).status).toBe('queued');
    await expect(executeJobRun(jr.id, 2, 2)).rejects.toThrow();
    expect((await prisma.jobRun.findUniqueOrThrow({ where: { id: jr.id } })).status).toBe('failed');
    const after = await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.lastStatus).toBe('failed');
    expect(after.consecutiveFailures).toBe(1);
    expect(await prisma.notification.count({ where: { userId: user.id, kind: 'error' } })).toBe(1);
  });

  it('skips queued work when the emergency STOP is active', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id);
    const jr = await prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: 's1', scheduledFor: new Date() } });
    await emergencyStop(user.id);
    expect((await prisma.jobRun.findUniqueOrThrow({ where: { id: jr.id } })).status).toBe('skipped');
    expect(await executeJobRun(jr.id)).toMatchObject({ skipped: true });
  });

  it('recovers after a restart: requeues orphans and fails stuck runs', async () => {
    const { user } = await createUser();
    const s = await schedule(user.id);
    const old = new Date(Date.now() - 2 * 3600_000);
    const orphan = await prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: 'o1', scheduledFor: old, createdAt: old } });
    const stuck = await prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: 'o2', scheduledFor: old, status: 'running', startedAt: old } });
    const r = await recoverJobRuns();
    expect(r).toMatchObject({ requeued: 1, stuckFailed: 1 });
    expect((await prisma.jobRun.findUniqueOrThrow({ where: { id: stuck.id } })).status).toBe('failed');
    // Re-running recovery does not duplicate queue entries.
    await recoverJobRuns();
    expect((await pendingSchedules()).filter((id) => id === orphan.id)).toHaveLength(1);
  });

  it('does not leave the ones that do not fit at first for later', async () => {
    onTestFinished(closeQueues); // its workers would take the jobs of the next test
    const ids = Array.from({ length: 9 }, () => randomUUID());
    await Promise.all(ids.map(enqueueSchedule));
    const seen: string[] = [];
    await workSchedules(async (id) => void seen.push(id));
    await vi.waitFor(() => expect(seen).toEqual(expect.arrayContaining(ids)), { timeout: 8000 });
  });

  it('runs a queued job at once, never twice at a time, and retries it when it fails', async () => {
    const [once, fails, last] = [randomUUID(), randomUUID(), randomUUID()]; // the queue outlives test runs
    const seen: string[] = [];
    let finish = () => {};
    const unfinished = new Promise<void>((ok) => (finish = ok));
    onTestFinished(() => finish());
    await workSchedules(async (id, attempt) => {
      seen.push(`${id}#${attempt}`);
      if (id === fails) throw new Error('boom');
      if (id === once) await unfinished;
    });
    await Promise.all([enqueueSchedule(once), enqueueSchedule(once), enqueueSchedule(fails)]);
    await vi.waitFor(() => expect(seen).toEqual(expect.arrayContaining([`${once}#1`, `${fails}#1`])), { timeout: 8000 });
    await enqueueSchedule(once); // it is still running
    await enqueueSchedule(last); // a second run of the other one would come before this
    await vi.waitFor(() => expect(seen).toContain(`${last}#1`), { timeout: 8000 });
    expect(seen.filter((s) => s.startsWith(once))).toHaveLength(1);
    await vi.waitFor(async () => expect(await pendingSchedules()).toContain(fails)); // waits for its second try
  });
});
