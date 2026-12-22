import type { JsonSchema } from './types.ts';
import { resolveProvider } from './router.ts';
import { recordActivity } from '../services/audit.ts';

/** Single-shot generation (drafting, rewriting, summarizing): short jobs for the cheapest model. */
export async function aiComplete(userId: string, system: string, prompt: string, opts: { maxTokens?: number; purpose?: string; json?: JsonSchema; think?: boolean } = {}) {
  const { provider } = await resolveProvider({ userId, purpose: opts.purpose ?? 'generación' }, 'light');
  const res = await provider.chat({ system, messages: [{ role: 'user', content: prompt }], maxTokens: opts.maxTokens ?? 4000, json: opts.json, think: opts.think });
  if (res.stopReason === 'refusal') throw new Error('El modelo rechazó la solicitud.');
  await recordActivity({
    userId,
    type: 'ai.generate',
    summary: `IA (${res.model}): ${opts.purpose ?? 'generación'}`,
    details: { model: res.model, inputTokens: res.usage.inputTokens, outputTokens: res.usage.outputTokens },
  });
  return res.text;
}

/** Small models often break lines inside a JSON string, which JSON.parse rejects. */
function escapeRawBreaks(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString && !escaped && (ch === '\n' || ch === '\r' || ch === '\t')) {
      out += ch === '\n' ? '\\n' : ch === '\t' ? '\\t' : '';
      continue;
    }
    if (ch === '"' && !escaped) inString = !inString;
    escaped = inString && ch === '\\' && !escaped;
    out += ch;
  }
  return out;
}

/** Extracts the first JSON value from a model response (tolerates code fences and raw line breaks in strings). */
export function extractJson<T>(text: string): T | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1]! : text;
  const first = body.search(/[[{]/);
  if (first < 0) return null;
  const candidate = escapeRawBreaks(body.slice(first));
  const start = 0;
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
