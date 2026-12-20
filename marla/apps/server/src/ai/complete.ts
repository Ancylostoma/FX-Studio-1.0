import { resolveProvider } from './index.ts';
import { recordActivity } from '../services/audit.ts';

/** Single-shot generation (drafting, rewriting, summarizing) with the user's configured provider. */
export async function aiComplete(userId: string, system: string, prompt: string, opts: { maxTokens?: number; purpose?: string } = {}) {
  const { provider, config } = await resolveProvider(userId);
  const res = await provider.chat({ system, messages: [{ role: 'user', content: prompt }], maxTokens: opts.maxTokens ?? 4000 });
  if (res.stopReason === 'refusal') throw new Error('El modelo rechazó la solicitud.');
  await recordActivity({
    userId,
    type: 'ai.generate',
    summary: `IA (${config.label}): ${opts.purpose ?? 'generación'}`,
    details: { model: res.model, inputTokens: res.usage.inputTokens, outputTokens: res.usage.outputTokens },
  });
  return res.text;
}

/** Extracts the first JSON value from a model response (tolerates code fences). */
export function extractJson<T>(text: string): T | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1]! : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) return null;
  for (let end = candidate.length; end > start; end--) {
    const slice = candidate.slice(start, end).trim();
    if (!/[\]}]$/.test(slice)) continue;
    try {
      return JSON.parse(slice) as T;
    } catch {
      /* keep shrinking */
    }
  }
  return null;
}
