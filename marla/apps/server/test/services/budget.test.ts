import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AiProviderConfig } from '../../src/generated/prisma/client.ts';
import { prisma } from '../../src/db.ts';
import { aiComplete } from '../../src/ai/complete.ts';
import { setProviderOverride } from '../../src/ai/index.ts';
import { costMicros, maxCostMicros, priceOf } from '../../src/ai/pricing.ts';
import { planRoutes, resolveProvider } from '../../src/ai/router.ts';
import { ProviderError, type AiProvider, type ChatRequest, type ChatResponse } from '../../src/ai/types.ts';
import { NetworkError } from '../../src/lib/http.ts';
import { BudgetError, expireReservations, getBudget, monthOf, monthTotals, reserve, settle, usd } from '../../src/services/budget.ts';
import { executeJobRun } from '../../src/services/jobs.ts';
import { resumeBudgetWaiters } from '../../src/services/scheduler.ts';
import { closeQueues } from '../../src/queue.ts';
import { onUserEvent, publishEvent, startEventSubscriber, stopEventSubscriber } from '../../src/services/events.ts';
import { checkSystem, checkWorker, setStatus } from '../../src/services/system.ts';
import { createUser, makeApp, resetDb } from '../helpers.ts';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await closeQueues();
  await app.close();
});
beforeEach(resetDb);
afterEach(() => setProviderOverride(null));

const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-6';

async function person(kinds: Array<'anthropic' | 'ollama' | 'openai_compatible'>) {
  const u = await createUser({ aiConsent: true });
  for (const [i, kind] of kinds.entries()) {
    await prisma.aiProviderConfig.create({ data: { userId: u.user.id, kind, label: kind, model: kind === 'anthropic' ? 'claude-opus-5-6' : 'local-1', external: kind !== 'ollama', isDefault: i === 0, baseUrl: 'http://x.example' } });
  }
  return u;
}

/** Stands in for every provider; `answer` decides what each model does. */
function fake(answer: (model: string, req: ChatRequest) => Partial<ChatResponse> | Error = () => ({})) {
  const calls: string[] = [];
  setProviderOverride((cfg: AiProviderConfig): AiProvider => ({
    kind: cfg.kind,
    model: cfg.model,
    external: cfg.external,
    async chat(req) {
      calls.push(cfg.model);
      const r = answer(cfg.model, req);
      if (r instanceof Error) throw r;
      return { text: 'ok', toolCalls: [], stopReason: 'end', usage: { inputTokens: 1000, outputTokens: 1000 }, model: cfg.model, ...r };
    },
  }));
  return calls;
}

/** Leaves the month with this much already spent. */
const spend = (userId: string, dollars: number) =>
  prisma.aiUsage.create({ data: { userId, month: monthOf(), provider: 'anthropic', model: SONNET, purpose: 'antes', status: 'settled', costMicros: dollars * 1e6 } });

describe('prices', () => {
  it('counts each kind of token at its price, and long prompts at the dearer one', () => {
    const haiku = priceOf(HAIKU)!;
    expect(costMicros(haiku, { inputTokens: 1_000, outputTokens: 1_000 })).toBe(600);
    expect(costMicros(haiku, { inputTokens: 1_000, cacheReadTokens: 100_000, outputTokens: 1_000 })).toBe(500 + 5_000 + 2_500);
    expect(costMicros(priceOf(SONNET)!, { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 })).toBe(4_600_000);
    expect(priceOf('claude-haiku-5-5-20260901')).toBe(haiku);
    expect(priceOf('modelo-nuevo')).toBeNull();
  });

  it('reserves more than a request can cost', () => {
    const req: ChatRequest = { system: 'Instrucciones '.repeat(200), messages: [{ role: 'user', content: '¿Cuánto cuesta? 12 345,67 €' }] };
    // Real text gives about one token for every three characters.
    expect(maxCostMicros(priceOf(SONNET)!, req, 1000)).toBeGreaterThan(costMicros(priceOf(SONNET)!, { inputTokens: 1000, outputTokens: 1000 }));
  });
});

describe('routing', () => {
  const cfg = (kind: string, isDefault = false) => ({ id: kind, kind, model: `${kind}-own`, isDefault, external: kind !== 'ollama' }) as AiProviderConfig;
  const plan = (configs: AiProviderConfig[], strategy: Parameters<typeof planRoutes>[1], task: 'light' | 'standard') => planRoutes(configs, strategy, task).map((r) => r.model);

  it('uses Haiku for short jobs and Sonnet to talk, with cheaper models behind', () => {
    const both = [cfg('ollama', true), cfg('anthropic')];
    expect(plan(both, 'balanced', 'standard')).toEqual([SONNET, HAIKU, 'ollama-own']);
    expect(plan(both, 'balanced', 'light')).toEqual([HAIKU, 'ollama-own']);
    expect(plan(both, 'economy', 'standard')).toEqual([HAIKU, 'ollama-own']);
    expect(plan(both, 'local_first', 'light')).toEqual(['ollama-own', HAIKU]);
    expect(plan(both, 'fixed', 'standard')).toEqual(['ollama-own']);
    expect(plan([cfg('anthropic', true), cfg('ollama')], 'fixed', 'light')).toEqual(['anthropic-own', 'ollama-own']);
    expect(plan([cfg('ollama', true)], 'balanced', 'standard')).toEqual(['ollama-own']);
  });

  it('steps down as the budget runs out, tells it, and refuses when nothing fits', async () => {
    const { user } = await person(['anthropic', 'ollama']);
    const calls = fake();
    await spend(user.id, 9.4);
    const { provider } = await resolveProvider({ userId: user.id, purpose: 'conversación' }, 'standard');
    await provider.chat({ system: 's', messages: [{ role: 'user', content: 'hola' }] });
    expect(calls).toEqual([HAIKU]);
    expect(provider.model).toBe(HAIKU);
    expect(await prisma.activityEvent.count({ where: { userId: user.id, type: 'ai.fallback' } })).toBe(1);

    await spend(user.id, 0.0999);
    await provider.chat({ system: 's', messages: [{ role: 'user', content: 'hola' }] });
    expect(calls).toEqual([HAIKU, 'local-1']);

    await prisma.aiProviderConfig.deleteMany({ where: { kind: 'ollama' } });
    await expect(aiComplete(user.id, 's', 'hola')).rejects.toThrow(/Presupuesto de IA: este mes van 9\.50 USD de 9\.50 USD/);
    expect(calls).toHaveLength(2);
  });

  it('goes on with the own computer when the service refuses, but tells about a wrong key', async () => {
    const { user } = await person(['anthropic', 'ollama']);
    let calls = fake((model) => (model === 'local-1' ? {} : new ProviderError('Anthropic no permite usar esta clave: Request not allowed', 403)));
    expect(await aiComplete(user.id, 's', 'x')).toBe('ok');
    expect(calls).toEqual([HAIKU, 'local-1']);
    expect((await monthTotals(user.id)).spent).toBe(0);
    expect(await prisma.activityEvent.count({ where: { userId: user.id, type: 'ai.fallback', summary: { contains: 'Request not allowed' } } })).toBe(1);

    calls = fake(() => new ProviderError('Anthropic no reconoce la clave', 401));
    await expect(aiComplete(user.id, 's', 'x')).rejects.toThrow('no reconoce la clave');
    expect(calls).toEqual([HAIKU]);

    // With no other model, the refusal is told as it came.
    await prisma.aiProviderConfig.deleteMany({ where: { kind: 'ollama' } });
    fake(() => new ProviderError('Request not allowed', 403));
    await expect(aiComplete(user.id, 's', 'x')).rejects.toThrow('Request not allowed');
  });

  it('does not send anything outside without permission', async () => {
    const { user } = await person(['anthropic']);
    await prisma.user.update({ where: { id: user.id }, data: { aiConsent: false } });
    const calls = fake();
    await expect(aiComplete(user.id, 's', 'x')).rejects.toMatchObject({ code: 'ai_consent_required' });
    expect(calls).toHaveLength(0);
  });

  it('refuses a paid service whose price is unknown, and accepts it once it is written', async () => {
    const { user } = await person(['openai_compatible']);
    const calls = fake();
    await expect(aiComplete(user.id, 's', 'x')).rejects.toThrow(/Escribe el precio/);
    expect(calls).toHaveLength(0);
    await prisma.aiProviderConfig.updateMany({ data: { settings: { price: { input: 1, output: 2 } } } });
    await aiComplete(user.id, 's', 'x');
    expect((await monthTotals(user.id)).spent).toBe(3000);
  });
});

describe('monthly limit', () => {
  it('never lets simultaneous requests pass the limit together', async () => {
    const { user } = await person(['anthropic']);
    await spend(user.id, 9);
    // Room for five of 0.10 USD: twenty at once must not get more.
    const tries = await Promise.allSettled(Array.from({ length: 20 }, () => reserve({ userId: user.id, purpose: 'p' }, { provider: 'anthropic', model: SONNET, micros: 100_000, priceVersion: 'v' })));
    expect(tries.filter((t) => t.status === 'fulfilled')).toHaveLength(5);
    expect(await monthTotals(user.id)).toEqual({ spent: 9_000_000, reserved: 500_000 });
  });

  it('replaces the reservation with the real cost and warns once at each threshold', async () => {
    const { user } = await person(['anthropic']);
    const pay = async (dollars: number) => {
      const id = await reserve({ userId: user.id, purpose: 'p' }, { provider: 'anthropic', model: SONNET, micros: 1, priceVersion: 'v' });
      await settle(id, SONNET, { inputTokens: 1, outputTokens: 1 }, dollars * 1e6);
    };
    const titles = async () => (await prisma.notification.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } })).map((n) => n.title);
    await pay(6.9);
    expect(await titles()).toEqual([]);
    await pay(0.2);
    await pay(0.2);
    expect(await titles()).toEqual(['Aviso de gasto de IA']);
    await pay(1.8);
    await pay(0.399);
    expect(await titles()).toEqual(['Aviso de gasto de IA', 'Queda muy poco presupuesto de IA', 'Presupuesto de IA agotado']);
    expect(await monthTotals(user.id)).toEqual({ spent: 9_499_000, reserved: 0 });
  });

  it('starts from zero each month', async () => {
    const { user } = await person(['anthropic']);
    await prisma.aiUsage.create({ data: { userId: user.id, month: '2020-01', provider: 'anthropic', model: SONNET, purpose: 'x', status: 'settled', costMicros: 9_500_000 } });
    fake();
    expect(await aiComplete(user.id, 's', 'x')).toBe('ok');
  });

  it('counts a request at its maximum when the connection breaks halfway, and not at all when it never left', async () => {
    const { user } = await person(['anthropic']);
    fake(() => new ProviderError('cortado', undefined, 'uncertain'));
    await expect(aiComplete(user.id, 's', 'x', { maxTokens: 1000 })).rejects.toThrow('cortado');
    const { spent, reserved } = await monthTotals(user.id);
    expect(spent).toBeGreaterThan(500);
    expect(reserved).toBe(0);
    fake(() => new NetworkError('sin red', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) }));
    await expect(aiComplete(user.id, 's', 'x')).rejects.toThrow('sin red');
    fake(() => new ProviderError('ocupado', 529));
    await expect(aiComplete(user.id, 's', 'x')).rejects.toThrow('ocupado');
    expect(await monthTotals(user.id)).toEqual({ spent, reserved: 0 });
  });

  it('counts reservations that a crash left behind', async () => {
    const { user } = await person(['anthropic']);
    const id = await reserve({ userId: user.id, purpose: 'p' }, { provider: 'anthropic', model: SONNET, micros: 70_000, priceVersion: 'v' });
    await expireReservations();
    expect(await monthTotals(user.id)).toEqual({ spent: 0, reserved: 70_000 });
    await prisma.aiUsage.update({ where: { id }, data: { createdAt: new Date(Date.now() - 3600_000) } });
    await expireReservations();
    expect(await monthTotals(user.id)).toEqual({ spent: 70_000, reserved: 0 });
  });

  it('stops asking when the account has no credit, and goes on after a successful test', async () => {
    const { user, auth } = await person(['anthropic']);
    const calls = fake(() => new ProviderError('Sin saldo.', 400, 'no_credit'));
    await expect(aiComplete(user.id, 's', 'x')).rejects.toThrow('Sin saldo');
    await expect(aiComplete(user.id, 's', 'x')).rejects.toBeInstanceOf(BudgetError);
    expect(calls).toHaveLength(1);
    expect(await prisma.notification.count({ where: { userId: user.id, title: 'La IA de pago está en pausa' } })).toBe(1);

    const tested = fake();
    const p = await prisma.aiProviderConfig.findFirstOrThrow();
    expect((await app.inject({ method: 'POST', url: `/api/providers/${p.id}/test`, headers: auth })).json()).toMatchObject({ ok: true, model: HAIKU });
    expect(tested).toEqual([HAIKU]);
    expect(await aiComplete(user.id, 's', 'x')).toBe('ok');
  });

  it('keeps scheduled AI work waiting without money, only the latest, and does it when there is', async () => {
    const { user } = await person(['anthropic']);
    fake(() => ({ text: 'Resumen hecho' }));
    await spend(user.id, 9.5);
    const s = await prisma.schedule.create({ data: { userId: user.id, name: 'Repaso', kind: 'agent_prompt', timezone: 'UTC', intervalMinutes: 60, config: { prompt: 'Repasa mis tareas' } } });
    const job = (key: string) => prisma.jobRun.create({ data: { scheduleId: s.id, userId: user.id, kind: s.kind, idempotencyKey: key, scheduledFor: new Date() } });
    const [first, second] = [await job('a'), await job('b')];
    expect(await executeJobRun(first.id)).toMatchObject({ reason: 'waiting_budget' });
    expect(await executeJobRun(second.id)).toMatchObject({ reason: 'waiting_budget' });
    const status = async (id: string) => (await prisma.jobRun.findUniqueOrThrow({ where: { id } })).status;
    expect([await status(first.id), await status(second.id)]).toEqual(['skipped', 'waiting_budget']);
    expect((await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } })).consecutiveFailures).toBe(0);
    expect(await resumeBudgetWaiters()).toBe(0);

    await prisma.aiBudget.update({ where: { userId: user.id }, data: { stopMicros: 20_000_000, monthlyMicros: 20_000_000 } });
    expect(await resumeBudgetWaiters()).toBe(1);
    expect(await status(second.id)).toBe('queued');
    expect(await executeJobRun(second.id)).toMatchObject({ skipped: false });
  });
});

describe('control center API', () => {
  it('shows spending by model and job, and what is left', async () => {
    const { user, auth } = await person(['anthropic', 'ollama']);
    fake();
    await aiComplete(user.id, 's', 'x', { purpose: 'anuncio' });
    const ai = (await app.inject({ url: '/api/ai', headers: auth })).json();
    expect(ai.budget).toMatchObject({ monthly: 10, warn: 7, critical: 9, stop: 9.5, spent: 0.0006, reserved: 0, available: 9.4994 });
    expect(ai.byModel).toEqual([{ provider: 'anthropic', model: HAIKU, requests: 1, cost: 0.0006, inputTokens: 1000, cachedTokens: 0, outputTokens: 1000 }]);
    expect(ai.byPurpose).toEqual([{ purpose: 'anuncio', requests: 1, cost: 0.0006 }]);
    expect(ai.routes.standard.map((r: { model: string }) => r.model)).toEqual([SONNET, HAIKU, 'local-1']);
    expect(ai.estimate).toBeNull();
    expect(JSON.stringify(ai)).not.toContain('encryptedApiKey');
  });

  it('changes the limits only with a confirmation and in a sensible order', async () => {
    const { user, auth } = await person(['anthropic']);
    const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/ai/budget', headers: auth, payload });
    expect((await put({ monthly: 20, warn: 10, critical: 15, stop: 19 })).statusCode).toBe(400);
    expect((await put({ monthly: 5, warn: 1, critical: 2, stop: 6, confirm: true })).statusCode).toBe(400);
    expect((await getBudget(user.id)).monthlyMicros).toBe(10_000_000);
    expect((await put({ monthly: 5, warn: 3, critical: 4, stop: 4.5, confirm: true })).statusCode).toBe(200);
    expect(usd((await getBudget(user.id)).stopMicros)).toBe('4.50 USD');
    expect(await prisma.auditLog.count({ where: { action: 'ai.budget_changed' } })).toBe(1);
  });
});

describe('server health', () => {
  it('takes samples and warns about failed backups and a silent worker', async () => {
    const { user, auth } = await createUser();
    const s = await checkSystem();
    expect(s.memoryTotalMb).toBeGreaterThan(100);
    expect(s.diskPercent).toBeLessThanOrEqual(100);
    await setStatus('backup', { ok: false, error: 'sin conexión' });
    await setStatus('worker', { ok: true });
    await checkSystem();
    await checkWorker();
    await checkWorker(new Date(Date.now() + 10 * 60_000));
    const titles = (await prisma.notification.findMany({ where: { userId: user.id } })).map((n) => n.title);
    expect(titles).toEqual(expect.arrayContaining(['Falló la copia de seguridad', 'Las tareas en segundo plano están paradas']));
    expect((await app.inject({ url: '/api/system', headers: auth })).json()).toMatchObject({ worker: { ok: true, expected: false }, backup: { ok: false } });
  });

  it('delivers live events through PostgreSQL', async () => {
    const got: unknown[] = [];
    const off = onUserEvent('u1', (e) => got.push(e));
    await startEventSubscriber();
    await publishEvent('u1', { type: 'automation', stopped: true });
    await publishEvent('u2', { type: 'automation', stopped: true });
    await vi.waitFor(() => expect(got).toEqual([{ type: 'automation', stopped: true }]));
    off();
    await stopEventSubscriber();
  });
});
