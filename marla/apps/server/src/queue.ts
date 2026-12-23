import { PgBoss, type JobWithMetadata } from 'pg-boss';
import { config } from './config.ts';

/**
 * Background jobs, kept in PostgreSQL (schema "pgboss") next to the rest of the data: they survive
 * restarts and need no other service. Workers wake up at once through LISTEN/NOTIFY.
 */
const SCHEDULES = 'marla-schedules';
const CHATS = 'marla-agent';
const MISSIONS = 'marla-missions';
/** Tries of a scheduled check, the first one included. */
export const SCHEDULE_ATTEMPTS = 3;

export interface ChatJob {
  runId: string;
  userId: string;
  input: string;
  conversationId: string;
  mediaIds?: string[];
  documentIds?: string[];
}

let boss: Promise<PgBoss> | null = null;

function queue(): Promise<PgBoss> {
  boss ??= start().catch((err) => {
    boss = null; // the next caller tries again
    throw err;
  });
  return boss;
}

async function start(): Promise<PgBoss> {
  const b = new PgBoss({ connectionString: config.DATABASE_URL, application_name: 'marla-queue', max: 4, useListenNotify: true });
  b.on('error', (err) => console.error(JSON.stringify({ t: new Date().toISOString(), msg: 'queue error', err: err.message })));
  await b.start();
  // A worker that dies stops its heartbeat, and its job goes to another one a minute later.
  const common = { notify: true, heartbeatSeconds: 60, deleteAfterSeconds: 7 * 86400 };
  // exclusive + singletonKey: the same check is never waiting or running twice.
  await b.createQueue(SCHEDULES, { ...common, policy: 'exclusive', retryLimit: SCHEDULE_ATTEMPTS - 1, retryDelay: 30, retryBackoff: true, expireInSeconds: 1800 });
  // Conversations are not repeated by themselves: a second run could repeat what the first one did.
  await b.createQueue(CHATS, { ...common, retryLimit: 0, expireInSeconds: 3600 });
  // stately + singletonKey: one call to a mission under way and at most one more waiting, so that news
  // arriving meanwhile is not lost. The mission itself remembers where it was: nothing to repeat here.
  await b.createQueue(MISSIONS, { ...common, policy: 'stately', retryLimit: 0, expireInSeconds: 1800 });
  return b;
}

export async function enqueueSchedule(jobRunId: string): Promise<void> {
  await (await queue()).send(SCHEDULES, { jobRunId }, { singletonKey: jobRunId });
}

export async function enqueueChat(job: ChatJob): Promise<void> {
  await (await queue()).send(CHATS, job, { singletonKey: job.runId });
}

export async function enqueueMission(missionId: string): Promise<void> {
  await (await queue()).send(MISSIONS, { missionId }, { singletonKey: missionId });
}

// Whoever finds a job looks for another right after: otherwise what is queued beyond the three that run at once
// would wait for the next look, up to 30 seconds later.
const WORK = { localConcurrency: 3, burstWhenBatchFull: true } as const;

export async function workMissions(handler: (missionId: string) => Promise<unknown>): Promise<void> {
  await (await queue()).work<{ missionId: string }>(MISSIONS, WORK, async ([job]) => handler(job!.data.missionId));
}

export async function workSchedules(handler: (jobRunId: string, attempt: number) => Promise<unknown>): Promise<void> {
  await (await queue()).work(SCHEDULES, { ...WORK, includeMetadata: true }, async ([job]: JobWithMetadata<{ jobRunId: string }>[]) => handler(job!.data.jobRunId, job!.retryCount + 1));
}

export async function workChats(handler: (job: ChatJob) => Promise<unknown>): Promise<void> {
  await (await queue()).work<ChatJob>(CHATS, WORK, async ([job]) => handler(job!.data));
}

/** Scheduled checks that wait for their turn or for another try, by JobRun id. */
export async function pendingSchedules(): Promise<string[]> {
  const jobs = await (await queue()).findJobs<{ jobRunId: string }>(SCHEDULES, { queued: true });
  return jobs.map((j) => j.data.jobRunId);
}

/** Stops taking jobs and lets the ones under way finish. */
export async function closeQueues(): Promise<void> {
  const b = await boss?.catch(() => null);
  boss = null;
  await b?.stop({ graceful: true, timeout: 20_000 });
}
