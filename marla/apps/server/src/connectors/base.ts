import { createHash } from 'node:crypto';
import type { ConnectorPermissions } from '@marla/shared';
import { DEFAULT_CONNECTOR_PERMISSIONS } from '@marla/shared';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { prisma, asObject, Prisma } from '../db.ts';
import { decryptJson, encryptJson } from '../lib/crypto.ts';
import { notFound } from '../lib/errors.ts';

export function permissionsOf(c: Pick<ConnectorAccount, 'permissions'>): ConnectorPermissions {
  return { ...DEFAULT_CONNECTOR_PERMISSIONS, ...asObject<Partial<ConnectorPermissions>>(c.permissions) };
}

export function credentialsOf<T>(c: Pick<ConnectorAccount, 'encryptedCredentials'>): T | null {
  return decryptJson<T>(c.encryptedCredentials);
}

export async function saveCredentials(connectorId: string, creds: unknown) {
  await prisma.connectorAccount.update({
    where: { id: connectorId },
    data: { encryptedCredentials: encryptJson(creds) },
  });
}

export async function getConnector(userId: string, id: string) {
  const c = await prisma.connectorAccount.findFirst({ where: { id, userId } });
  if (!c) throw notFound('Conector');
  return c;
}

export async function markHealth(connectorId: string, ok: boolean, error?: string) {
  const now = new Date();
  const current = await prisma.connectorAccount.findUnique({ where: { id: connectorId } });
  await prisma.connectorAccount.update({
    where: { id: connectorId },
    data: ok
      ? { lastCheckedAt: now, lastSuccessAt: now, lastError: null, status: current?.status === 'demo' ? 'demo' : 'connected' }
      : { lastCheckedAt: now, lastError: error?.slice(0, 500) ?? 'Error', status: 'error' },
  });
}

export function hashData(data: unknown): string {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

/**
 * Stores the latest state of an external resource and tells whether it changed since the last check.
 * Returns `firstSeen` on the first call so callers can avoid flooding notifications.
 */
export async function upsertSnapshot(connectorId: string, key: string, data: unknown) {
  const hash = hashData(data);
  const prev = await prisma.connectorSnapshot.findUnique({ where: { connectorId_key: { connectorId, key } } });
  if (prev && prev.hash === hash) return { changed: false, firstSeen: false, previous: prev.data };
  await prisma.connectorSnapshot.upsert({
    where: { connectorId_key: { connectorId, key } },
    create: { connectorId, key, hash, data: data as Prisma.InputJsonValue },
    update: { hash, data: data as Prisma.InputJsonValue },
  });
  return { changed: true, firstSeen: !prev, previous: prev?.data ?? null };
}

/** Result shape every connector check produces (used by schedules and the briefing). */
export interface ConnectorCheckResult {
  ok: boolean;
  summary: string;
  items: Array<{ title: string; detail?: string; dueAt?: string | null; url?: string | null; urgent?: boolean }>;
  changes: string[];
  demo?: boolean;
}
