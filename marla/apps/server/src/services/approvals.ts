import { createHash } from 'node:crypto';
import type { Approval, ConnectorAccount } from '../generated/prisma/client.ts';
import { prisma, Prisma } from '../db.ts';
import { AppError, conflict, errorMessage, notFound } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { audit, recordActivity } from './audit.ts';
import { publishEvent } from './events.ts';
import { notify } from './notifications.ts';
import { graphClient } from '../connectors/facebook.ts';
import { githubClient } from '../connectors/github.ts';
import { callApprovedMcpTool, resultLinks, type McpCallResult } from '../connectors/mcp.ts';
import { presetOf } from '../connectors/mcpPresets.ts';
import { customRestRequest } from '../connectors/customRest.ts';

/* =====================================================================
 * Human approval engine.
 * - The agent can only PROPOSE external actions. Each proposal stores the exact payload.
 * - Approving executes exactly that payload once (atomic pending → executing transition).
 * - A previous approval never authorizes future actions.
 * - Emergency STOP blocks execution.
 * =================================================================== */

export interface ProposeInput {
  userId: string;
  runId?: string | null;
  connectorId?: string | null;
  action: string;
  title: string;
  targetAccount: string;
  destination: string;
  payload: Record<string, unknown>;
  consequences: string;
  expiresInHours?: number;
}

type Executor = (payload: Record<string, unknown>, connector: ConnectorAccount | null) => Promise<unknown>;

const executors = new Map<string, Executor>();

export function registerActionExecutor(action: string, fn: Executor) {
  executors.set(action, fn);
}
export function knownActions() {
  return [...executors.keys()];
}

function requireConnector(c: ConnectorAccount | null, type: string): ConnectorAccount {
  if (!c || c.type !== type) throw new Error(`Esta acción necesita un conector ${type}`);
  return c;
}

registerActionExecutor('facebook_page.publish', async (p, c) => {
  const g = graphClient(requireConnector(c, 'facebook_pages'));
  const page = (await g.pages()).find((x) => x.id === p.pageId);
  if (!page) throw new Error('La página ya no está disponible para esta cuenta');
  return g.publishPagePost(page, String(p.message));
});
registerActionExecutor('facebook_page.reply', async (p, c) => {
  const g = graphClient(requireConnector(c, 'facebook_pages'));
  const page = (await g.pages()).find((x) => x.id === p.pageId);
  if (!page) throw new Error('La página ya no está disponible para esta cuenta');
  return g.replyToComment(page, String(p.commentId), String(p.message));
});
registerActionExecutor('github.comment', async (p, c) => {
  const gh = githubClient(requireConnector(c, 'github'));
  return gh.createIssueComment(String(p.owner), String(p.repo), Number(p.issue), String(p.body));
});
registerActionExecutor('mcp.call', async (p, c) => {
  const conn = requireConnector(c, 'mcp');
  const tool = await prisma.mcpTool.findUnique({ where: { connectorId_name: { connectorId: conn.id, name: String(p.tool) } } });
  if (!tool || tool.permission !== 'action') throw new Error('La herramienta MCP ya no tiene permiso de acción');
  const r = await callApprovedMcpTool(conn, String(p.tool), (p.arguments ?? {}) as Record<string, unknown>);
  if (r.isError) throw new Error(r.text || 'La herramienta MCP devolvió un error');
  return { ...r, links: resultLinks(r) };
});
registerActionExecutor('custom_rest.request', async (p, c) => {
  const r = await customRestRequest(requireConnector(c, 'custom_rest'), String(p.method), String(p.path), p.body);
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${r.body.slice(0, 200)}`);
  return r;
});

function payloadHash(input: ProposeInput): string {
  return createHash('sha256')
    .update(JSON.stringify([input.userId, input.action, input.connectorId ?? null, input.payload]))
    .digest('hex');
}

/** Creates (or returns the identical pending) approval request. Never executes anything. */
export async function proposeAction(input: ProposeInput): Promise<Approval> {
  if (!executors.has(input.action)) throw new AppError(400, 'unknown_action', `Acción desconocida: ${input.action}`);
  const hash = payloadHash(input);
  const existing = await prisma.approval.findUnique({ where: { idempotencyKey: hash } });
  if (existing?.status === 'pending') return existing;
  const approval = await prisma.approval.create({
    data: {
      userId: input.userId,
      runId: input.runId ?? null,
      connectorId: input.connectorId ?? null,
      action: input.action,
      title: input.title.slice(0, 200),
      targetAccount: input.targetAccount,
      destination: input.destination,
      payload: input.payload as Prisma.InputJsonValue,
      consequences: input.consequences,
      idempotencyKey: existing ? `${hash}:${Date.now()}` : hash,
      expiresAt: new Date(Date.now() + (input.expiresInHours ?? 168) * 3600_000),
    },
  });
  await recordActivity({
    userId: input.userId,
    runId: input.runId,
    type: 'approval.created',
    summary: `Necesita tu aprobación: ${approval.title}`,
    connector: input.action.split('.')[0],
    requiresApproval: true,
    details: { approvalId: approval.id, destination: input.destination },
  });
  await notify({
    userId: input.userId,
    kind: 'approval',
    title: 'Acción pendiente de aprobación',
    body: `${approval.title} → ${approval.destination}`,
    link: `/approvals/${approval.id}`,
    important: true,
    dedupeKey: `approval:${approval.id}`,
  });
  await publishEvent(input.userId, { type: 'approval', approvalId: approval.id, status: 'pending' });
  return approval;
}

/** Approvals requested from a conversation, oldest first, so the chat can offer the button where the person is looking. */
export async function conversationApprovals(userId: string, conversationId: string, statuses: Array<Approval['status']>) {
  const runs = await prisma.agentRun.findMany({ where: { userId, conversationId }, select: { id: true } });
  if (!runs.length) return [];
  return prisma.approval.findMany({
    where: { userId, runId: { in: runs.map((r) => r.id) }, status: { in: statuses }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    orderBy: { createdAt: 'asc' },
  });
}

export async function rejectApproval(userId: string, id: string, ip?: string) {
  const res = await prisma.approval.updateMany({
    where: { id, userId, status: 'pending' },
    data: { status: 'rejected', decidedAt: new Date() },
  });
  if (res.count === 0) throw conflict('La solicitud ya no está pendiente');
  await audit({ userId, actor: 'user', action: 'approval.rejected', approvalId: id, result: 'success', ip });
  await recordActivity({ userId, type: 'approval.rejected', summary: 'Rechazaste una acción propuesta', details: { approvalId: id } });
  await syncDraftWithApproval(id, 'rejected');
  await publishEvent(userId, { type: 'approval', approvalId: id, status: 'rejected' });
  await refreshRunStatus(id);
  return prisma.approval.findUnique({ where: { id } });
}

/** Approves and executes the exact stored payload, once. */
export async function approveAndExecute(userId: string, id: string, ip?: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (user?.automationStopped) {
    await audit({ userId, actor: 'user', action: 'approval.blocked_by_stop', approvalId: id, result: 'denied', ip });
    throw new AppError(423, 'automation_stopped', 'La parada de emergencia está activa. Reanuda las automatizaciones para ejecutar acciones.');
  }
  const approval = await prisma.approval.findFirst({ where: { id, userId } });
  if (!approval) throw notFound('Solicitud de aprobación');
  if (approval.expiresAt && approval.expiresAt < new Date() && approval.status === 'pending') {
    await prisma.approval.update({ where: { id }, data: { status: 'expired' } });
    throw conflict('La solicitud caducó. Pide al asistente que la vuelva a proponer.');
  }
  // Atomic transition guarantees a single execution even with concurrent clicks.
  const claimed = await prisma.approval.updateMany({
    where: { id, userId, status: 'pending' },
    data: { status: 'executing', decidedAt: new Date() },
  });
  if (claimed.count === 0) throw conflict('La solicitud ya no está pendiente');
  await audit({ userId, actor: 'user', action: 'approval.approved', approvalId: id, connector: approval.action, result: 'success', ip });

  const connector = approval.connectorId
    ? await prisma.connectorAccount.findFirst({ where: { id: approval.connectorId, userId } })
    : null;
  const executor = executors.get(approval.action)!;
  try {
    const result = await executor(approval.payload as Record<string, unknown>, connector);
    const done = await prisma.approval.update({
      where: { id },
      data: { status: 'executed', executedAt: new Date(), result: (result ?? {}) as Prisma.InputJsonValue },
    });
    await audit({ userId, actor: 'system', action: `action.${approval.action}`, approvalId: id, connector: connector?.type, result: 'success', details: { destination: approval.destination } });
    await recordActivity({ userId, runId: approval.runId, type: 'action.executed', summary: `Ejecutado: ${approval.title}`, connector: connector?.type, details: { approvalId: id } });
    await syncDraftWithApproval(id, 'published');
    if (approval.action === 'mcp.call') await reportToConversation(approval, successText(approval, result as McpCallResult & { links: string[] }));
    await publishEvent(userId, { type: 'approval', approvalId: id, status: 'executed' });
    await refreshRunStatus(id);
    return done;
  } catch (err) {
    const msg = redactString(errorMessage(err)).slice(0, 500);
    const failed = await prisma.approval.update({ where: { id }, data: { status: 'failed', error: msg } });
    await audit({ userId, actor: 'system', action: `action.${approval.action}`, approvalId: id, connector: connector?.type, result: 'failure', details: { error: msg } });
    await recordActivity({ userId, runId: approval.runId, type: 'action.failed', summary: `Falló: ${approval.title} — ${msg}`, connector: connector?.type });
    if (approval.action === 'mcp.call') await reportToConversation(approval, failureText(approval, connector, msg));
    await notify({ userId, kind: 'error', title: 'Una acción aprobada falló', body: `${approval.title}: ${msg}`, important: true });
    await publishEvent(userId, { type: 'approval', approvalId: id, status: 'failed' });
    await refreshRunStatus(id);
    return failed;
  }
}

function failureText(approval: Approval, connector: ConnectorAccount | null, msg: string): string {
  const known = connector && presetOf(connector)?.knownErrors.find((e) => e.match.test(msg));
  const detail = known ? known.explain : `${connector?.label ?? 'El servicio'} respondió: ${msg}\n\nPídemelo otra vez si quieres que lo prepare de nuevo.`;
  return `❌ No se pudo completar: ${approval.title}\n\n${detail}`;
}

function successText(approval: Approval, r: McpCallResult & { links: string[] }): string {
  if (r.unfinished) return `⏳ Aprobado y en marcha: ${approval.title}\n\n${approval.targetAccount} todavía está trabajando en ello. Míralo allí dentro de unos minutos.`;
  const detail = r.links.length ? r.links.join('\n') : `Respuesta del servicio:\n${r.text.slice(0, 800) || '(sin texto)'}`;
  return `✅ Aprobado y ejecutado: ${approval.title}\n\n${detail}`;
}

/** Tells the conversation that asked for it what came out, so the person (and the assistant's next turn) have the result at hand. */
async function reportToConversation(approval: Approval, content: string) {
  const run = approval.runId ? await prisma.agentRun.findUnique({ where: { id: approval.runId }, select: { conversationId: true } }) : null;
  if (!run?.conversationId) return;
  const row = await prisma.message.create({
    data: { conversationId: run.conversationId, runId: approval.runId, role: 'assistant', content },
  });
  await prisma.conversation.update({ where: { id: run.conversationId }, data: { updatedAt: new Date() } });
  await publishEvent(approval.userId, { type: 'message', conversationId: run.conversationId, messageId: row.id });
}

async function syncDraftWithApproval(approvalId: string, status: 'published' | 'rejected') {
  await prisma.draft.updateMany({ where: { approvalId }, data: { status } });
}

/** A run that only waited on approvals is completed once none of its approvals are pending. */
async function refreshRunStatus(approvalId: string) {
  const a = await prisma.approval.findUnique({ where: { id: approvalId } });
  if (!a?.runId) return;
  const pending = await prisma.approval.count({ where: { runId: a.runId, status: 'pending' } });
  const run = await prisma.agentRun.findUnique({ where: { id: a.runId } });
  if (run && run.status === 'awaiting_approval' && pending === 0) {
    await prisma.agentRun.update({ where: { id: run.id }, data: { status: 'completed', finishedAt: new Date() } });
    await publishEvent(run.userId, { type: 'run', runId: run.id, status: 'completed', conversationId: run.conversationId });
  }
}

export async function expireOldApprovals() {
  return prisma.approval.updateMany({ where: { status: 'pending', expiresAt: { lt: new Date() } }, data: { status: 'expired' } });
}
