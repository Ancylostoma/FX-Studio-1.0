import { EventEmitter } from 'node:events';
import type { Redis } from 'ioredis';
import type { MarlaEvent } from '@marla/shared';
import { createRedis, redis } from '../redis.ts';

/**
 * Real-time events. Workers and the API publish to Redis; each API instance subscribes once
 * and fans events out to the SSE connections of the matching user.
 */
const CHANNEL = 'marla:events';
const local = new EventEmitter();
local.setMaxListeners(1000);

let subscriber: Redis | null = null;

export async function publishEvent(userId: string, event: MarlaEvent): Promise<void> {
  try {
    await redis().publish(CHANNEL, JSON.stringify({ userId, event }));
  } catch {
    // Realtime delivery is best effort; the data is already persisted.
    local.emit(userId, event);
  }
}

export async function startEventSubscriber(): Promise<void> {
  if (subscriber) return;
  subscriber = createRedis();
  await subscriber.subscribe(CHANNEL);
  subscriber.on('message', (_channel, raw) => {
    try {
      const { userId, event } = JSON.parse(raw) as { userId: string; event: MarlaEvent };
      local.emit(userId, event);
    } catch {
      /* ignore malformed */
    }
  });
}

export async function stopEventSubscriber(): Promise<void> {
  if (subscriber) {
    await subscriber.quit().catch(() => undefined);
    subscriber = null;
  }
}

export function onUserEvent(userId: string, listener: (e: MarlaEvent) => void): () => void {
  local.on(userId, listener);
  return () => local.off(userId, listener);
}
