import type { AiProviderConfig } from '../generated/prisma/client.ts';
import { prisma, asObject } from '../db.ts';
import { AppError } from '../lib/errors.ts';
import { NetworkError, wasSent } from '../lib/http.ts';
import { recordActivity } from '../services/audit.ts';
import { blockPaid, BudgetError, getBudget, markUncertain, recordFree, release, reserve, settle, type UsageContext } from '../services/budget.ts';
import { buildProvider } from './index.ts';
import { costMicros, maxCostMicros, priceOf, PRICES, type ModelPrice } from './pricing.ts';
import { DEFAULT_MAX_TOKENS } from './providers/anthropic.ts';
import { OLLAMA_PING_MS, OllamaProvider } from './providers/ollama.ts';
import { OPENAI_MAX_TOKENS } from './providers/openai.ts';
import { ProviderError, type AiProvider, type ChatRequest, type ChatResponse, type Effort } from './types.ts';

/**
 * Chooses the model for each job. Every request to an AI goes through here, so all of them respect the
 * same budget and the same privacy rule.
 *
 *   light     short texts: classify, extract, rewrite, summarize, ads  → Haiku
 *   standard  the conversation and scheduled agent work                → Sonnet
 *
 * When the budget has no room for a model, or the service is down, the next one in the list is tried.
 */
export type AiTask = 'light' | 'standard';
export const STRATEGIES = ['balanced', 'economy', 'local_first', 'fixed'] as const;
export type Strategy = (typeof STRATEGIES)[number];

export const MODELS = { light: 'claude-haiku-5-5', standard: 'claude-sonnet-5-6' } as const;

interface Route {
  config: AiProviderConfig;
  model: string;
  effort?: Effort;
}

const isLocal = (c: AiProviderConfig) => c.kind === 'ollama';

/** Models to try for a job, in order. */
export function planRoutes(configs: AiProviderConfig[], strategy: Strategy, task: AiTask): Route[] {
  const main = configs.find((c) => c.isDefault) ?? configs[0];
  if (!main) return [];
  const own = (c: AiProviderConfig): Route => ({ config: c, model: c.model });
  const pick = (test: (c: AiProviderConfig) => boolean) => (test(main) ? main : configs.find(test));
  const claude = pick((c) => c.kind === 'anthropic');
  const local = pick(isLocal);
  const rest = local && local !== main ? [own(local)] : [];

  if (strategy === 'fixed' || !claude) return [own(main), ...rest];
  const haiku: Route = { config: claude, model: MODELS.light, effort: task === 'light' ? 'low' : 'medium' };
  const sonnet: Route = { config: claude, model: MODELS.standard, effort: 'medium' };
  const cloud = task === 'standard' && strategy !== 'economy' ? [sonnet, haiku] : [haiku];
  const locals = local ? [own(local)] : [];
  return strategy === 'local_first' && task === 'light' ? [...locals, ...cloud] : [...cloud, ...locals];
}

const NAMES: Record<string, string> = { 'claude-haiku-5-5': 'Haiku', 'claude-sonnet-5-6': 'Sonnet' };

/** One conversation with the AI. Starts with the best model for the job and steps down if it has to. */
class RoutedProvider implements AiProvider {
  private at = 0;

  constructor(
    private routes: Route[],
    private ctx: UsageContext,
    private consent: boolean,
  ) {}

  private get route() {
    return this.routes[this.at]!;
  }
  get kind() {
    return this.route.config.kind;
  }
  get model() {
    return this.route.model;
  }
  get external() {
    return this.route.config.external;
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    let first: unknown;
    for (;;) {
      try {
        return await request(this.route, req, this.ctx);
      } catch (err) {
        // The first problem is the one worth telling, unless a later one is about money.
        if (!first || err instanceof BudgetError) first = err;
        const next = anotherMay(err) ? await this.nextRoute() : -1;
        if (next < 0) throw first;
        const from = this.model;
        this.at = next;
        await recordActivity({
          userId: this.ctx.userId,
          runId: this.ctx.runId,
          type: 'ai.fallback',
          summary: `Cambio de modelo: ${NAMES[from] ?? from} → ${NAMES[this.model] ?? this.model}. ${err instanceof Error ? err.message.slice(0, 200) : ''}`,
        });
      }
    }
  }

  private async nextRoute(): Promise<number> {
    for (let i = this.at + 1; i < this.routes.length; i++) {
      const { config } = this.routes[i]!;
      if (config.external && !this.consent) continue;
      if (!isLocal(config) || (await localAnswers(config))) return i;
    }
    return -1;
  }
}

/** Problems of the service or of money, or a service that refuses this account or this place (403): another model may
 * not have them. A wrong key or a bad request is told instead. */
const anotherMay = (err: unknown) =>
  err instanceof BudgetError || err instanceof NetworkError || (err instanceof ProviderError && (err.reason !== undefined || err.status === undefined || err.status === 403 || err.status === 429 || err.status >= 500));

/** Whether a computer with Ollama is on: asking first avoids waiting minutes for one that is off. */
export async function localAnswers(config: AiProviderConfig): Promise<boolean> {
  const provider = buildProvider(config);
  return provider instanceof OllamaProvider ? provider.ping(OLLAMA_PING_MS) : true;
}

/** Sends one request, paying for it out of the month's budget when the model is a paid one. */
async function request(route: Route, req: ChatRequest, ctx: UsageContext, opts: { ignoreBlock?: boolean } = {}): Promise<ChatResponse> {
  const { config, model } = route;
  const provider = buildProvider({ ...config, model });
  const full: ChatRequest = { ...req, effort: req.effort ?? route.effort };
  if (!costsMoney(config)) {
    const res = await provider.chat(full);
    await recordFree(ctx, config.kind, res.model, res.usage);
    return res;
  }

  const price = priceFor(config, model);
  if (!price) {
    throw new BudgetError(
      config.kind === 'anthropic'
        ? `No conozco el precio de ${model}, así que no puedo controlar su gasto. Elige otro modelo.`
        : `Escribe el precio de ${model} en Ajustes → Proveedores de IA (0 si es gratis). Sin él no puedo controlar el gasto.`,
    );
  }
  const maxTokens = req.maxTokens ?? (config.kind === 'anthropic' ? DEFAULT_MAX_TOKENS : OPENAI_MAX_TOKENS);
  const id = await reserve(ctx, { provider: config.kind, model, micros: maxCostMicros(price, full, maxTokens), priceVersion: PRICES.version }, opts);
  let res: ChatResponse;
  try {
    res = await provider.chat({ ...full, maxTokens });
  } catch (err) {
    const answered = err instanceof ProviderError && err.reason !== 'uncertain';
    if (answered || !wasSent(err)) await release(id);
    else await markUncertain(id);
    if (err instanceof ProviderError && err.reason === 'no_credit') await blockPaid(ctx.userId, err.message);
    throw err;
  }
  await settle(id, res.model, res.usage, costMicros(priceFor(config, res.model) ?? price, res.usage));
  return res;
}

/** Ollama runs on the person's computer, and so does any server in a private network. */
export const costsMoney = (c: AiProviderConfig) => c.kind !== 'ollama' && c.external;

export function priceFor(config: AiProviderConfig, model: string): ModelPrice | null {
  if (config.kind === 'anthropic') return priceOf(model);
  const own = asObject<{ price?: { input: number; output: number } }>(config.settings).price;
  return own ? { ...own, cacheRead: own.input, cacheWrite: own.input } : null;
}

export interface ResolvedProvider {
  provider: AiProvider;
  config: AiProviderConfig;
}

/** The AI for one job, with the privacy rule: external providers need the person's permission. */
export async function resolveProvider(ctx: UsageContext, task: AiTask): Promise<ResolvedProvider> {
  const [configs, budget, user] = await Promise.all([
    prisma.aiProviderConfig.findMany({ where: { userId: ctx.userId }, orderBy: { createdAt: 'asc' } }),
    getBudget(ctx.userId),
    prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } }),
  ]);
  const routes = planRoutes(configs, budget.strategy as Strategy, task);
  if (!routes.length) {
    throw new AppError(
      409,
      'no_provider',
      'No hay ningún proveedor de IA configurado. Añade uno en Ajustes → Proveedores de IA (Anthropic, compatible con OpenAI u Ollama local).',
    );
  }
  if (isLocal(routes[0]!.config) && routes.length > 1 && !(await localAnswers(routes[0]!.config))) routes.shift();
  const config = routes[0]!.config;
  if (config.external && !user.aiConsent) {
    throw new AppError(
      403,
      'ai_consent_required',
      'Este proveedor procesa datos fuera de tu servidor. Autoriza el procesamiento en Ajustes → Privacidad antes de usarlo.',
    );
  }
  return { provider: new RoutedProvider(routes, ctx, user.aiConsent), config };
}

/** One small request to one provider, to check its key. It also tells whether a pause for lack of credit is over. */
export async function testProvider(config: AiProviderConfig, model = config.model): Promise<ChatResponse> {
  return request(
    { config, model, effort: 'low' },
    { system: 'Responde solo con la palabra: listo', messages: [{ role: 'user', content: 'Prueba de conexión' }], maxTokens: 1000, think: false },
    { userId: config.userId, purpose: 'prueba de conexión' },
    { ignoreBlock: true },
  );
}
