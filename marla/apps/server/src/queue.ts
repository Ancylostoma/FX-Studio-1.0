import { Queue } from 'bullmq';
import { createRedis } from './redis.ts';

export const SCHEDULE_QUEUE = 'marla-schedules';
export const AGENT_QUEUE = 'marla-agent';

let scheduleQueue: Queue | null = null;
let agentQueue: Queue | null = null;

export function schedulesQueue(): Queue {
  if (!scheduleQueue) {
    scheduleQueue = new Queue(SCHEDULE_QUEUE, {
      connection: createRedis(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: { age: 7 * 86400, count: 1000 },
        removeOnFail: { age: 30 * 86400 },
      },
    });
  }
  return scheduleQueue;
}

export function agentRunsQueue(): Queue {
  if (!agentQueue) {
    agentQueue = new Queue(AGENT_QUEUE, {
      connection: createRedis(),
      defaultJobOptions: {
        // Agent runs are not retried automatically: a retry could repeat side effects inside Marla.
        attempts: 1,
        removeOnComplete: { age: 7 * 86400, count: 1000 },
        removeOnFail: { age: 30 * 86400 },
      },
    });
  }
  return agentQueue;
}

export async function closeQueues() {
  await Promise.all([scheduleQueue?.close(), agentQueue?.close()]);
  scheduleQueue = null;
  agentQueue = null;
}
