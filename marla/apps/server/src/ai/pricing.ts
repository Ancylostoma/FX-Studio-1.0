import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { config } from '../config.ts';
import type { ChatRequest, TokenUsage } from './types.ts';

/**
 * Price list of paid models, in US dollars per million tokens.
 *
 * Prices change: AI_PRICES_FILE points to a JSON file with the same shape that replaces this list.
 * A model without a known price is refused, because its spending could not be limited.
 */
const rate = z.object({ input: z.number().min(0), output: z.number().min(0), cacheRead: z.number().min(0), cacheWrite: z.number().min(0) });
const price = rate.extend({ long: rate.extend({ above: z.number().int().positive() }).optional() });
const list = z.object({ version: z.string(), updatedAt: z.string(), source: z.string(), models: z.record(z.string(), price) });
export type ModelPrice = z.infer<typeof price>;

const BUILT_IN: z.infer<typeof list> = {
  version: '2026-12-22',
  updatedAt: '2026-12-22',
  source: 'https://platform.claude.com/docs/en/about-claude/pricing',
  models: {
    'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, long: { above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 } },
    'claude-sonnet-5-6': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  },
};

export const PRICES = config.AI_PRICES_FILE ? list.parse(JSON.parse(readFileSync(config.AI_PRICES_FILE, 'utf8'))) : BUILT_IN;

/** The price of a model, also when the provider answers with a dated name (claude-x-20260101). */
export function priceOf(model: string): ModelPrice | null {
  return PRICES.models[model] ?? PRICES.models[model.replace(/-\d{8}$/, '')] ?? null;
}

/** Dollars per million tokens are the same number as micros (millionths of a dollar) per token. */
export function costMicros(p: ModelPrice, u: TokenUsage): number {
  const cacheRead = u.cacheReadTokens ?? 0;
  const cacheWrite = u.cacheWriteTokens ?? 0;
  const r = p.long && u.inputTokens + cacheRead + cacheWrite > p.long.above ? p.long : p;
  return Math.ceil(u.inputTokens * r.input + cacheRead * r.cacheRead + cacheWrite * r.cacheWrite + u.outputTokens * r.output);
}

/**
 * The most that a request can cost: every byte pair of the prompt counted as a token (real text
 * gives fewer), written to the cache at its dearer price, and the longest answer allowed.
 */
export function maxCostMicros(p: ModelPrice, req: ChatRequest, maxTokens: number): number {
  // Pictures are charged by their size in pixels and not by their bytes: ours, of 1024 at most, under 1,600 tokens.
  const pictures = req.messages.reduce((n, m) => n + (m.images?.length ?? 0), 0);
  const prompt = JSON.stringify([req.system, req.context, req.messages.map(({ images: _i, ...m }) => m), req.tools, req.json]);
  const tokens = Math.ceil(Buffer.byteLength(prompt) / 2) + 500 + pictures * 2000;
  return costMicros(p, { inputTokens: 0, cacheWriteTokens: tokens, outputTokens: maxTokens });
}
