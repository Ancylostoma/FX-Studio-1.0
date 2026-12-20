import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../../src/db.ts';
import { approveAndExecute, expireOldApprovals, proposeAction, registerActionExecutor, rejectApproval } from '../../src/services/approvals.ts';
import { createUser, makeApp, resetDb } from '../helpers.ts';

let app: FastifyInstance;
const executed: Array<Record<string, unknown>> = [];
let failNext = false;

registerActionExecutor('test.send', async (payload) => {
  await new Promise((r) => setTimeout(r, 20)); // widen the race window
  if (failNext) {
    failNext = false;
    throw new Error('Servicio caído token=SECRET123');
  }
  executed.push(payload);
  return { delivered: true };
});

const base = (userId: string, payload: Record<string, unknown> = { to: 'equipo', text: 'Hola' }) => ({
  userId,
  action: 'test.send',
  title: 'Enviar saludo',
  targetAccount: 'Cuenta de prueba',
  destination: 'Canal #equipo',
  payload,
  consequences: 'Se enviará un mensaje visible para el equipo.',
});

beforeAll(async () => {
  await resetDb();
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(() => {
  executed.length = 0;
});

describe('approval engine', () => {
  it('only proposes: nothing runs until the user approves, and duplicates collapse', async () => {
    const { user } = await createUser();
    const a = await proposeAction(base(user.id));
    const again = await proposeAction(base(user.id));
    expect(again.id).toBe(a.id);
    expect(a.status).toBe('pending');
    expect(executed).toHaveLength(0);
    expect(await prisma.notification.count({ where: { userId: user.id, kind: 'approval' } })).toBe(1);
    expect(await prisma.activityEvent.count({ where: { userId: user.id, type: 'approval.created', requiresApproval: true } })).toBe(1);
  });

  it('executes the exact stored payload exactly once, even with concurrent approvals', async () => {
    const { user } = await createUser();
    const a = await proposeAction(base(user.id, { to: 'ana', text: 'Texto exacto' }));
    const results = await Promise.allSettled([approveAndExecute(user.id, a.id), approveAndExecute(user.id, a.id), approveAndExecute(user.id, a.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(executed).toEqual([{ to: 'ana', text: 'Texto exacto' }]);
    const after = await prisma.approval.findUniqueOrThrow({ where: { id: a.id } });
    expect(after.status).toBe('executed');
    expect(after.result).toEqual({ delivered: true });
    // A previous approval never authorizes a new action: the same payload needs a new approval.
    const next = await proposeAction(base(user.id, { to: 'ana', text: 'Texto exacto' }));
    expect(next.id).not.toBe(a.id);
    expect(next.status).toBe('pending');
    const audit = await prisma.auditLog.findMany({ where: { approvalId: a.id }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((x) => x.action)).toEqual(['approval.approved', 'action.test.send']);
  });

  it('rejecting prevents execution and cannot be undone into approval', async () => {
    const { user } = await createUser();
    const a = await proposeAction(base(user.id, { n: 1 }));
    await rejectApproval(user.id, a.id);
    await expect(approveAndExecute(user.id, a.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(executed).toHaveLength(0);
  });

  it('emergency STOP blocks execution until resumed', async () => {
    const { user, auth } = await createUser();
    const a = await proposeAction(base(user.id, { n: 2 }));
    const stop = await app.inject({ method: 'POST', url: '/api/automation/stop', headers: auth });
    expect(stop.statusCode).toBe(200);
    const blocked = await app.inject({ method: 'POST', url: `/api/approvals/${a.id}/approve`, headers: auth });
    expect(blocked.statusCode).toBe(423);
    expect(executed).toHaveLength(0);
    expect((await prisma.approval.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('pending');
    await app.inject({ method: 'POST', url: '/api/automation/resume', headers: auth });
    const ok = await app.inject({ method: 'POST', url: `/api/approvals/${a.id}/approve`, headers: auth });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().status).toBe('executed');
    expect(executed).toHaveLength(1);
  });

  it('records failures with redacted errors and notifies', async () => {
    const { user } = await createUser();
    const a = await proposeAction(base(user.id, { n: 3 }));
    failNext = true;
    const r = await approveAndExecute(user.id, a.id);
    expect(r.status).toBe('failed');
    expect(r.error).toContain('token=[REDACTED]');
    expect(r.error).not.toContain('SECRET123');
    expect(await prisma.notification.count({ where: { userId: user.id, kind: 'error' } })).toBe(1);
  });

  it('expired requests cannot be executed', async () => {
    const { user } = await createUser();
    const a = await proposeAction({ ...base(user.id, { n: 4 }), expiresInHours: -1 });
    await expect(approveAndExecute(user.id, a.id)).rejects.toMatchObject({ statusCode: 409 });
    expect((await prisma.approval.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('expired');
    const b = await proposeAction({ ...base(user.id, { n: 5 }), expiresInHours: -1 });
    expect((await expireOldApprovals()).count).toBeGreaterThanOrEqual(1);
    expect((await prisma.approval.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('expired');
  });

  it("users cannot see or approve other users' requests", async () => {
    const owner = await createUser();
    const other = await createUser();
    const a = await proposeAction(base(owner.user.id, { n: 6 }));
    expect((await app.inject({ method: 'GET', url: `/api/approvals/${a.id}`, headers: other.auth })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/api/approvals/${a.id}/approve`, headers: other.auth })).statusCode).toBe(404);
    expect(executed).toHaveLength(0);
  });

  it('rejects unknown actions', async () => {
    const { user } = await createUser();
    await expect(proposeAction({ ...base(user.id), action: 'facebook_group.post' })).rejects.toMatchObject({ statusCode: 400 });
  });
});
