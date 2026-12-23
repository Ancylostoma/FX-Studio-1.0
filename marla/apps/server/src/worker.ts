import { config } from './config.ts';
import { prisma } from './db.ts';
import { closeQueues, SCHEDULE_ATTEMPTS, workChats, workMissions, workSchedules } from './queue.ts';
import { executeJobRun } from './services/jobs.ts';
import { recoverJobRuns, resumeBudgetWaiters, schedulerTick } from './services/scheduler.ts';
import { applyRetention } from './services/automation.ts';
import { expireOldApprovals } from './services/approvals.ts';
import { expireReservations } from './services/budget.ts';
import { checkSystem, setStatus } from './services/system.ts';
import { runAgent } from './agent/runner.ts';
import { recoverJobs } from './services/browserJobs.ts';
import { advanceMission, wakeDueMissions } from './services/missions/run.ts';
import { recoverPublications } from './services/publications.ts';
import { refreshAllSuggestions } from './services/suggestions.ts';

/* Background worker: runs independently of browsers and phones.
 * - Scheduler tick every SCHEDULER_TICK_SECONDS (claims due schedules, enqueues JobRuns)
 * - Executes schedule jobs and queued agent runs (retries, backoff, recovery of interrupted ones)
 * - Carries missions out: at once when something changes, and once a minute for the ones that wait
 * - Maintenance: data retention, approval expiry, health samples and alerts */

const log = (msg: string, extra?: unknown) => console.log(JSON.stringify({ t: new Date().toISOString(), worker: true, msg, ...(extra ? { extra } : {}) }));

async function main() {
  log('Juanita worker starting');
  const recovered = await recoverJobRuns();
  log('recovery', recovered);

  await workSchedules(async (jobRunId, attempt) => {
    try {
      return await executeJobRun(jobRunId, attempt, SCHEDULE_ATTEMPTS);
    } catch (err) {
      log('schedule job failed', { jobRunId, attempt, err: (err as Error).message });
      throw err;
    }
  });
  await workChats(async ({ runId, userId, input, conversationId, mediaIds, documentIds }) => {
    const r = await runAgent({ runId, userId, input, trigger: 'chat', conversationId, mediaIds, documentIds });
    return { status: r.run.status };
  });
  await workMissions(async (id) => {
    try {
      await advanceMission(id);
    } catch (err) {
      log('mission failed', { id, err: (err as Error).message }); // its lease runs out and the next tick takes it again
    }
  });

  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await setStatus('worker', { ok: true, pid: process.pid });
      const created = await schedulerTick();
      const resumed = await resumeBudgetWaiters();
      await recoverJobs();
      await recoverPublications();
      await wakeDueMissions();
      if (resumed) log('resumed after budget', { count: resumed });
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
      await expireReservations();
      log('maintenance', { deleted, expiredApprovals: expired.count });
    } catch (err) {
      log('maintenance error', { err: (err as Error).message });
    }
  };
  await maintenance();
  const maintTimer = setInterval(maintenance, 6 * 3600_000);
  const suggest = () => refreshAllSuggestions().catch((err: Error) => log('suggestions error', { err: err.message }));
  await suggest();
  const suggestTimer = setInterval(suggest, 30 * 60_000);
  const health = () => checkSystem().then(undefined, (err: Error) => log('health check error', { err: err.message }));
  await health();
  const healthTimer = setInterval(health, 5 * 60_000);

  const shutdown = async (signal: string) => {
    log(`shutdown (${signal})`);
    clearInterval(tickTimer);
    clearInterval(maintTimer);
    clearInterval(healthTimer);
    clearInterval(suggestTimer);
    await closeQueues();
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
