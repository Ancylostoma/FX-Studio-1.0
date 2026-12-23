import { prisma } from '../db.ts';
import { AppError } from '../lib/errors.ts';
import type { TokenUsage } from '../ai/types.ts';
import { notify } from './notifications.ts';

/**
 * Monthly AI spending limit.
 *
 * Every paid request reserves its maximum cost before it is sent and is settled with the usage the
 * provider returns. Reservations of one person are serialized with a row lock, so several workers
 * cannot spend the same money twice. This is Juanita's own count: the provider's invoice is the real one.
 */

/** Thrown before a paid request is sent. Nothing was spent. */
export class BudgetError extends AppError {
  constructor(message: string) {
    super(402, 'ai_budget_exhausted', message);
  }
}

export const usd = (micros: number) => `${(micros / 1_000_000).toFixed(2)} USD`;
export const monthOf = (d = new Date()) => d.toISOString().slice(0, 7);

export interface UsageContext {
  userId: string;
  purpose: string;
  runId?: string | null;
  scheduleId?: string | null;
  missionId?: string | null;
  connector?: string | null;
}

export async function getBudget(userId: string) {
  await prisma.aiBudget.createMany({ data: [{ userId }], skipDuplicates: true });
  return prisma.aiBudget.findUniqueOrThrow({ where: { userId } });
}

/** What the month has used (settled and uncertain) and what is set aside for requests under way. */
export async function monthTotals(userId: string, month = monthOf(), db: Pick<typeof prisma, 'aiUsage'> = prisma) {
  const rows = await db.aiUsage.groupBy({ by: ['status'], where: { userId, month }, _sum: { costMicros: true, reservedMicros: true } });
  const sum = { spent: 0, reserved: 0 };
  for (const r of rows) {
    if (r.status === 'reserved') sum.reserved += r._sum.reservedMicros ?? 0;
    else sum.spent += r._sum.costMicros ?? 0;
  }
  return sum;
}

/** Sets money aside for one request, or throws BudgetError if the month could pass its limit. */
export async function reserve(ctx: UsageContext, req: { provider: string; model: string; micros: number; priceVersion: string }, opts: { ignoreBlock?: boolean } = {}): Promise<string> {
  await getBudget(ctx.userId);
  const month = monthOf();
  const id = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "AiBudget" WHERE "userId" = ${ctx.userId} FOR UPDATE`;
    const budget = await tx.aiBudget.findUniqueOrThrow({ where: { userId: ctx.userId } });
    if (budget.blockedReason && !opts.ignoreBlock) {
      if (budget.blockedAt && monthOf(budget.blockedAt) !== month) {
        await tx.aiBudget.update({ where: { userId: ctx.userId }, data: { blockedReason: null, blockedAt: null } });
      } else throw new BudgetError(`El proveedor de IA no acepta más peticiones: ${budget.blockedReason} Cuando lo resuelvas, pulsa «Volver a intentarlo» en Centro de IA.`);
    }
    const { spent, reserved } = await monthTotals(ctx.userId, month, tx);
    if (spent + reserved + req.micros > budget.stopMicros) {
      throw new BudgetError(
        `Presupuesto de IA: este mes van ${usd(spent)} de ${usd(budget.stopMicros)} y esta petición podría costar hasta ${usd(req.micros)}. No la he enviado. Puedes esperar al mes que viene o cambiar el límite en Centro de IA.`,
      );
    }
    const row = await tx.aiUsage.create({
      data: {
        userId: ctx.userId,
        month,
        provider: req.provider,
        model: req.model,
        purpose: ctx.purpose.slice(0, 120),
        connector: ctx.connector ?? null,
        runId: ctx.runId ?? null,
        scheduleId: ctx.scheduleId ?? null,
        missionId: ctx.missionId ?? null,
        reservedMicros: req.micros,
        priceVersion: req.priceVersion,
      },
    });
    return row.id;
  });
  return id;
}

/** Replaces a reservation with the real cost and warns when a threshold is crossed. */
export async function settle(id: string, model: string, usage: TokenUsage, cost: number) {
  const row = await prisma.aiUsage.update({
    where: { id },
    data: {
      status: 'settled',
      model,
      costMicros: cost,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
      settledAt: new Date(),
    },
  });
  await warnIfNeeded(row.userId);
}

/** The request never reached the provider, or was rejected: nothing is charged. */
export const release = (id: string) => prisma.aiUsage.deleteMany({ where: { id, status: 'reserved' } });

/** The connection broke halfway: the provider may have charged it, so it counts at its maximum. */
export async function markUncertain(id: string) {
  const row = await prisma.aiUsage.findUniqueOrThrow({ where: { id } });
  await prisma.aiUsage.update({ where: { id }, data: { status: 'uncertain', costMicros: row.reservedMicros, settledAt: new Date() } });
  await warnIfNeeded(row.userId);
}

/** Reservations left behind by a crash: nobody knows whether they were charged, so they count. */
export async function expireReservations(now = new Date()) {
  return prisma.$executeRaw`
    UPDATE "AiUsage" SET "status" = 'uncertain', "costMicros" = "reservedMicros", "settledAt" = now()
    WHERE "status" = 'reserved' AND "createdAt" < ${new Date(now.getTime() - 30 * 60_000)}`;
}

/** Local models cost nothing; they are recorded so the person sees what did each job. */
export async function recordFree(ctx: UsageContext, provider: string, model: string, usage: TokenUsage) {
  await prisma.aiUsage.create({
    data: {
      userId: ctx.userId,
      month: monthOf(),
      provider,
      model,
      purpose: ctx.purpose.slice(0, 120),
      connector: ctx.connector ?? null,
      runId: ctx.runId ?? null,
      scheduleId: ctx.scheduleId ?? null,
      missionId: ctx.missionId ?? null,
      status: 'settled',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      settledAt: new Date(),
    },
  });
}

/** The provider says there is no credit left: stop asking until the person fixes it or the month ends. */
export async function blockPaid(userId: string, reason: string) {
  await getBudget(userId);
  await prisma.aiBudget.update({ where: { userId }, data: { blockedReason: reason.slice(0, 300), blockedAt: new Date() } });
  await notify({
    userId,
    kind: 'alert',
    title: 'La IA de pago está en pausa',
    body: `${reason} Lo que no necesita IA sigue funcionando, y las revisiones que sí la necesitan quedan en espera.`,
    link: '/ai',
    important: true,
    dedupeKey: `ai-blocked:${new Date().toISOString().slice(0, 10)}`,
  });
}

export const unblockPaid = (userId: string) => prisma.aiBudget.updateMany({ where: { userId }, data: { blockedReason: null, blockedAt: null } });

async function warnIfNeeded(userId: string) {
  const [budget, { spent }] = await Promise.all([getBudget(userId), monthTotals(userId)]);
  const steps = [
    { at: budget.stopMicros, title: 'Presupuesto de IA agotado', body: 'No enviaré más peticiones de pago este mes. Lo que no necesita IA sigue funcionando.' },
    { at: budget.criticalMicros, title: 'Queda muy poco presupuesto de IA', body: 'Cerca del límite usaré el modelo más barato y después pararé.' },
    { at: budget.warnMicros, title: 'Aviso de gasto de IA', body: 'Puedes ver en qué se va en Centro de IA.' },
  ];
  // Once the room left is smaller than a cent, no request fits: that is the real end of the budget.
  const hit = steps.find((s, i) => spent >= s.at - (i === 0 ? 10_000 : 0));
  if (!hit) return;
  await notify({
    userId,
    kind: 'alert',
    title: hit.title,
    body: `Este mes van ${usd(spent)} de ${usd(budget.monthlyMicros)}. ${hit.body}`,
    link: '/ai',
    important: true,
    dedupeKey: `ai-budget:${monthOf()}:${hit.at}`,
  });
}

/** Whether a waiting AI job is worth trying again: not blocked, and at least five cents free. */
export async function hasRoom(userId: string): Promise<boolean> {
  const [budget, { spent, reserved }] = await Promise.all([getBudget(userId), monthTotals(userId)]);
  if (budget.blockedReason && budget.blockedAt && monthOf(budget.blockedAt) === monthOf()) return false;
  return spent + reserved + 50_000 <= budget.stopMicros;
}
