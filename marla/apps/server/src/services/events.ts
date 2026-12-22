import { EventEmitter } from 'node:events';
import { Client } from 'pg';
import type { MarlaEvent } from '@marla/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';

/**
 * Real-time events. Workers and the API publish with PostgreSQL's NOTIFY; each API instance listens
 * once and fans events out to the open connections of the matching user.
 */
const CHANNEL = 'marla_events';
const local = new EventEmitter();
local.setMaxListeners(1000);

let subscriber: Client | null = null;
let listening = false;
let retry: NodeJS.Timeout | undefined;

export async function publishEvent(userId: string, event: MarlaEvent): Promise<void> {
  try {
    await prisma.$executeRaw`SELECT pg_notify(${CHANNEL}, ${JSON.stringify({ userId, event })})`;
  } catch {
    // Realtime delivery is best effort; the data is already persisted.
    local.emit(userId, event);
  }
}

export async function startEventSubscriber(): Promise<void> {
  listening = true;
  await connect();
}

async function connect(): Promise<void> {
  if (!listening || subscriber) return;
  const client = new Client({ connectionString: config.DATABASE_URL, application_name: 'marla-events', keepAlive: true });
  subscriber = client;
  const lost = () => {
    if (subscriber !== client) return;
    subscriber = null;
    client.end().catch(() => undefined);
    // The database restarted or the network failed: listen again as soon as it answers.
    if (listening) retry = setTimeout(() => void connect(), 2000);
  };
  client.on('error', lost);
  client.on('end', lost);
  client.on('notification', ({ payload }) => {
    try {
      const { userId, event } = JSON.parse(payload ?? '') as { userId: string; event: MarlaEvent };
      local.emit(userId, event);
    } catch {
      /* ignore malformed */
    }
  });
  try {
    await client.connect();
    await client.query(`LISTEN ${CHANNEL}`);
  } catch {
    lost();
  }
}

export async function stopEventSubscriber(): Promise<void> {
  listening = false;
  clearTimeout(retry);
  const client = subscriber;
  subscriber = null;
  await client?.end().catch(() => undefined);
}

export function onUserEvent(userId: string, listener: (e: MarlaEvent) => void): () => void {
  local.on(userId, listener);
  return () => local.off(userId, listener);
}
