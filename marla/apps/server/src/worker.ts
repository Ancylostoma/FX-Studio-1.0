import { Worker } from 'bullmq';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { createRedis, closeRedis } from './redis.ts';
import { AGENT_QUEUE, SCHEDULE_QUEUE, closeQueues } from './queue.ts';
import { executeJobRun } from './services/jobs.ts';
import { recoverJobRuns, schedulerTick } from './services/scheduler.ts';
import { applyRetention } from './services/automation.ts';
import { expireOldApprovals } from './services/approvals.ts';
import { runAgent } from './agent/runner.ts';

/* Background worker: runs independently of browsers and phones.
 * - Scheduler tick every SCHEDULER_TICK_SECONDS (claims due schedules, enqueues JobRuns)
 * - Executes schedule jobs and queued agent runs with BullMQ (retries, backoff, stalled recovery)
 * - Daily maintenance: data retention and approval expiry */

const log = (msg: string, extra?: unknown) => console.log(JSON.stringify({ t: new Date().toISOString(), worker: true, msg, ...(extra ? { extra } : {}) }));

async function main() {
  log('Marla worker starting');
  const recovered = await recoverJobRuns();
  log('recovery', recovered);

  const scheduleWorker = new Worker(
    SCHEDULE_QUEUE,
    async (job) => {
      const { jobRunId } = job.data as { jobRunId: string };
      return executeJobRun(jobRunId, job.attemptsMade + 1, job.opts.attempts ?? 3);
    },
    { connection: createRedis(), concurrency: 4, limiter: { max: 20, duration: 1000 } },
  );
  scheduleWorker.on('failed', (job, err) => log('schedule job failed', { id: job?.id, attempts: job?.attemptsMade, err: err.message }));

  const agentWorker = new Worker(
    AGENT_QUEUE,
    async (job) => {
      const { runId, userId, input, conversationId } = job.data as { runId: string; userId: string; input: string; conversationId?: string };
      const r = await runAgent({ runId, userId, input, trigger: 'chat', conversationId });
      return { status: r.run.status };
    },
    { connection: createRedis(), concurrency: 3 },
  );
  agentWorker.on('failed', (job, err) => log('agent job failed', { id: job?.id, err: err.message }));

  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const created = await schedulerTick();
      if (created.length) log('scheduled', { count: created.length });
    } catch (err) {
      log('tick error', { err: (err as Error).message });
    } finally {
      ticking = false;
    }
  };
  await tick();
  const tickTimer = setInterval(tick, config.SCHEDULER_TICK_SECONDS * 1000);

  const maintenance = async () => {
    try {
      const deleted = await applyRetention();
      const expired = await expireOldApprovals();
      log('maintenance', { deleted, expiredApprovals: expired.count });
    } catch (err) {
      log('maintenance error', { err: (err as Error).message });
    }
  };
  await maintenance();
  const maintTimer = setInterval(maintenance, 6 * 3600_000);

  const shutdown = async (signal: string) => {
    log(`shutdown (${signal})`);
    clearInterval(tickTimer);
    clearInterval(maintTimer);
    await Promise.allSettled([scheduleWorker.close(), agentWorker.close()]);
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Worker failed to start', err);
  process.exit(1);
});
