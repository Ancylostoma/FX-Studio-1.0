import { prisma, Prisma } from '../db.ts';
import { redact } from '../lib/redact.ts';
import { publishEvent } from './events.ts';

export interface ActivityInput {
  userId: string;
  type: string;
  summary: string;
  runId?: string | null;
  missionId?: string | null;
  connector?: string | null;
  dataAccessed?: string | null;
  requiresApproval?: boolean;
  details?: unknown;
}

/** Records an entry in the visible activity timeline and notifies connected clients. */
export async function recordActivity(input: ActivityInput) {
  const row = await prisma.activityEvent.create({
    data: {
      userId: input.userId,
      type: input.type,
      summary: input.summary.slice(0, 500),
      runId: input.runId ?? null,
      missionId: input.missionId ?? null,
      connector: input.connector ?? null,
      dataAccessed: input.dataAccessed ?? null,
      requiresApproval: input.requiresApproval ?? false,
      details: input.details === undefined ? Prisma.JsonNull : (redact(input.details) as Prisma.InputJsonValue),
    },
  });
  await publishEvent(input.userId, {
    type: 'activity',
    activityId: row.id,
    summary: row.summary,
    runId: row.runId,
  });
  return row;
}

export interface AuditInput {
  userId: string | null;
  actor: 'user' | 'agent' | 'system';
  action: string;
  result: 'success' | 'failure' | 'denied';
  connector?: string | null;
  approvalId?: string | null;
  details?: unknown;
  ip?: string | null;
}

/** Immutable audit record for security-relevant and external actions. Details are redacted. */
export async function audit(input: AuditInput) {
  return prisma.auditLog.create({
    data: {
      userId: input.userId,
      actor: input.actor,
      action: input.action,
      result: input.result,
      connector: input.connector ?? null,
      approvalId: input.approvalId ?? null,
      details: input.details === undefined ? Prisma.JsonNull : (redact(input.details) as Prisma.InputJsonValue),
      ip: input.ip ?? null,
    },
  });
}
