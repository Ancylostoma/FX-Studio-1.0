import type { z } from 'zod';
import type { JsonSchema, NeutralImage } from './types.ts';
import { resolveProvider } from './router.ts';
import { recordActivity } from '../services/audit.ts';
import { AppError } from '../lib/errors.ts';

/** Single-shot generation (drafting, rewriting, summarizing): short jobs for the cheapest model. */
export async function aiComplete(userId: string, system: string, prompt: string, opts: { maxTokens?: number; purpose?: string; json?: JsonSchema; think?: boolean; missionId?: string; images?: NeutralImage[] } = {}) {
  const { provider } = await resolveProvider({ userId, purpose: opts.purpose ?? 'generación', missionId: opts.missionId }, 'light');
  const res = await provider.chat({ system, messages: [{ role: 'user', content: prompt, images: opts.images }], maxTokens: opts.maxTokens ?? 4000, json: opts.json, think: opts.think });
  if (res.stopReason === 'refusal') throw new Error('El modelo rechazó la solicitud.');
  await recordActivity({
    userId,
    missionId: opts.missionId,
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

/**
 * Asks for JSON and checks its shape. The first try goes without the private reasoning of "thinking"
 * models: on a home PC it can take minutes and use up the whole answer. Some versions of Ollama only
 * respect the shape when the model does reason, so the second try allows it, with more room. `long`: the answer
 * itself needs that room.
 */
export async function askJson<T extends z.ZodType>(userId: string, schema: T, json: JsonSchema, system: string, prompt: string, purpose: string, missionId?: string, images?: NeutralImage[], long = false): Promise<z.infer<T>> {
  let answer = '';
  for (const attempt of [{ think: false, maxTokens: long ? 8000 : 3000 }, { think: undefined, maxTokens: 8000 }]) {
    answer = await aiComplete(userId, system, prompt, { purpose, json, missionId, images, ...attempt });
    const r = schema.safeParse(extractJson(answer));
    if (r.success) return r.data;
  }
  throw new AppError(
    502,
    'ai_bad_format',
    answer ? `La IA respondió, pero no con lo que se le pidió. Empezó así: «${answer.slice(0, 120)}»` : 'La IA terminó sin escribir nada. Suele pasar cuando el modelo gasta toda la respuesta en razonar.',
  );
}
