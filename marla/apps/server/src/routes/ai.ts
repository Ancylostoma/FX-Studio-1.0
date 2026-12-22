import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { badRequest } from '../lib/errors.ts';
import { PRICES } from '../ai/pricing.ts';
import { costsMoney, localAnswers, MODELS, planRoutes, STRATEGIES, type Strategy } from '../ai/router.ts';
import { getBudget, monthOf, monthTotals, unblockPaid } from '../services/budget.ts';
import { audit } from '../services/audit.ts';
import { systemOverview } from '../services/system.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

const dollars = (micros: number | null | undefined) => (micros ?? 0) / 1_000_000;

export async function aiRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  /** Everything the AI control center shows. Costs are Juanita's own count, not the invoice. */
  app.get('/api/ai', async (req) => {
    const userId = req.user!.id;
    const month = monthOf();
    const [budget, totals, byModel, byPurpose, history, configs, chats] = await Promise.all([
      getBudget(userId),
      monthTotals(userId),
      prisma.aiUsage.groupBy({ by: ['provider', 'model'], where: { userId, month, status: { not: 'reserved' } }, _sum: { costMicros: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true }, _count: true }),
      prisma.aiUsage.groupBy({ by: ['purpose'], where: { userId, month, status: { not: 'reserved' } }, _sum: { costMicros: true }, _count: true, orderBy: { _sum: { costMicros: 'desc' } }, take: 10 }),
      prisma.aiUsage.groupBy({ by: ['month'], where: { userId, status: { not: 'reserved' } }, _sum: { costMicros: true }, _count: true, orderBy: { month: 'desc' }, take: 12 }),
      prisma.aiProviderConfig.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      // One conversation turn can take several requests: the average is per run, not per request.
      prisma.$queryRaw<{ avg: number | null; n: number }[]>`
        SELECT avg(c)::float AS avg, count(*)::int AS n FROM (
          SELECT sum("costMicros") AS c FROM "AiUsage"
          WHERE "userId" = ${userId} AND "runId" IS NOT NULL AND "status" <> 'reserved' AND "createdAt" > now() - interval '30 days'
          GROUP BY "runId" HAVING sum("costMicros") > 0) t`,
    ]);
    const strategy = budget.strategy as Strategy;
    const names = (task: 'light' | 'standard') => planRoutes(configs, strategy, task).map((r) => ({ provider: r.config.label, model: r.model, paid: costsMoney(r.config) }));
    const local = configs.find((c) => c.kind === 'ollama');
    const available = Math.max(0, budget.stopMicros - totals.spent - totals.reserved);
    const perChat = chats[0]?.avg ?? null;
    return {
      month,
      budget: {
        monthly: dollars(budget.monthlyMicros),
        warn: dollars(budget.warnMicros),
        critical: dollars(budget.criticalMicros),
        stop: dollars(budget.stopMicros),
        spent: dollars(totals.spent),
        reserved: dollars(totals.reserved),
        available: dollars(available),
        blockedReason: budget.blockedReason,
        blockedAt: budget.blockedAt,
      },
      estimate: perChat ? { perConversation: dollars(perChat), remaining: Math.floor(available / perChat), basedOn: chats[0]!.n } : null,
      strategy,
      models: MODELS,
      routes: { light: names('light'), standard: names('standard') },
      byModel: byModel
        .map((m) => ({
          provider: m.provider,
          model: m.model,
          requests: m._count,
          cost: dollars(m._sum.costMicros),
          inputTokens: (m._sum.inputTokens ?? 0) + (m._sum.cacheReadTokens ?? 0) + (m._sum.cacheWriteTokens ?? 0),
          cachedTokens: m._sum.cacheReadTokens ?? 0,
          outputTokens: m._sum.outputTokens ?? 0,
        }))
        .sort((a, b) => b.cost - a.cost),
      byPurpose: byPurpose.map((p) => ({ purpose: p.purpose, requests: p._count, cost: dollars(p._sum.costMicros) })),
      history: history.map((h) => ({ month: h.month, requests: h._count, cost: dollars(h._sum.costMicros) })),
      providers: configs.map((c) => ({ id: c.id, kind: c.kind, label: c.label, model: c.model, lastTestAt: c.lastTestAt, lastTestOk: c.lastTestOk, lastTestError: c.lastTestError })),
      ollama: local ? { configured: true, online: await localAnswers(local).catch(() => false) } : { configured: false, online: false },
      prices: { version: PRICES.version, updatedAt: PRICES.updatedAt, source: PRICES.source, models: PRICES.models },
    };
  });

  const money = z.number().min(0).max(1000);
  /** Changing the limits needs an explicit confirmation, and stays in the audit log. */
  app.put('/api/ai/budget', async (req) => {
    const b = parseWith(z.object({ monthly: money, warn: money, critical: money, stop: money, confirm: z.literal(true) }), req.body);
    if (!(b.warn <= b.critical && b.critical <= b.stop && b.stop <= b.monthly)) {
      throw badRequest('Los importes deben ir de menor a mayor: aviso, aviso crítico, parada y presupuesto del mes.');
    }
    const userId = req.user!.id;
    const before = await getBudget(userId);
    const micros = (n: number) => Math.round(n * 1_000_000);
    await prisma.aiBudget.update({ where: { userId }, data: { monthlyMicros: micros(b.monthly), warnMicros: micros(b.warn), criticalMicros: micros(b.critical), stopMicros: micros(b.stop) } });
    await audit({ userId, actor: 'user', action: 'ai.budget_changed', result: 'success', details: { from: dollars(before.monthlyMicros), to: b.monthly, stop: b.stop }, ip: req.ip });
    return { ok: true };
  });

  app.put('/api/ai/strategy', async (req) => {
    const b = parseWith(z.object({ strategy: z.enum(STRATEGIES) }), req.body);
    const userId = req.user!.id;
    await getBudget(userId);
    await prisma.aiBudget.update({ where: { userId }, data: { strategy: b.strategy } });
    await audit({ userId, actor: 'user', action: 'ai.strategy_changed', result: 'success', details: b, ip: req.ip });
    return { ok: true };
  });

  /** After adding credit in the provider's console. */
  app.post('/api/ai/unblock', async (req) => {
    await unblockPaid(req.user!.id);
    return { ok: true };
  });

  app.get('/api/system', async () => systemOverview());
}
