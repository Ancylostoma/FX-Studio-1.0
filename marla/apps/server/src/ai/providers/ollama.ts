import { randomUUID } from 'node:crypto';
import type { AiProvider, ChatRequest, ChatResponse, NeutralMessage } from '../types.ts';
import { cannotSee, ProviderError } from '../types.ts';
import { fetchWithRetry } from '../../lib/http.ts';

export function toOllamaMessages(system: string, messages: NeutralMessage[], sees = false) {
  const out: Array<Record<string, unknown>> = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user' && m.images?.length) out.push(sees ? { role: 'user', content: m.content, images: m.images.map((i) => i.data) } : { role: 'user', content: cannotSee(m) });
    else if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'tool') out.push({ role: 'tool', content: m.content, tool_name: m.toolName });
    else {
      out.push({
        role: 'assistant',
        content: m.content,
        ...(m.toolCalls?.length
          ? { tool_calls: m.toolCalls.map((tc) => ({ function: { name: tc.name, arguments: tc.input } })) }
          : {}),
      });
    }
  }
  return out;
}

function safeParse(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw || '{}') as Record<string, unknown>;
  } catch {
    return { _invalid_json: raw };
  }
}

/**
 * Removes the reasoning that "thinking" models (Qwen, DeepSeek-R1...) may put in the answer as
 * <think>...</think>. An unclosed block means the reply was cut off while still reasoning.
 */
export function stripThinking(content: string): string {
  const closed = content.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const open = closed.search(/<think>/i);
  return (open === -1 ? closed : closed.slice(0, open)).trim();
}

/** How long to wait for a computer that may be off before using something else. */
export const OLLAMA_PING_MS = 2000;

/** A stream that stays silent this long is dead: slow PCs still send a token every few seconds. */
const SILENCE_MS = 300_000;

interface OllamaReply {
  model?: string;
  message: { content: string; tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> | string } }> };
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

/**
 * Joins the pieces of a streamed answer (one JSON object per line). Streaming matters on slow PCs: a
 * long answer in one piece would hit the five-minute limit even though the model is still writing.
 */
async function readStream(res: Response, silenceMs: number): Promise<OllamaReply> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  const all: OllamaReply = { message: { content: '' } };
  let rest = '';
  const take = (line: string) => {
    if (!line.trim()) return;
    const part = JSON.parse(line) as OllamaReply;
    if (part.error) throw new ProviderError(`Ollama: ${part.error.slice(0, 300)}`);
    const { message, ...info } = part;
    Object.assign(all, info);
    all.message.content += message?.content ?? '';
  };
  for (;;) {
    let timer: NodeJS.Timeout | undefined;
    const silence = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ProviderError('Ollama dejó de responder a mitad de la respuesta')), silenceMs);
    });
    try {
      const { done, value } = await Promise.race([reader.read(), silence]);
      rest += decoder.decode(value, { stream: !done });
      const lines = rest.split('\n');
      rest = done ? '' : lines.pop()!;
      lines.forEach(take);
      if (done) return all;
    } catch (err) {
      void reader.cancel().catch(() => undefined);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Ollama's own default context window is small; Juanita's instructions and tools need more room. */
export const OLLAMA_DEFAULT_NUM_CTX = 16384;

/** Local models served by Ollama (https://ollama.com) through its native /api/chat endpoint. */
export class OllamaProvider implements AiProvider {
  kind = 'ollama';
  constructor(
    private baseUrl: string,
    public model: string,
    public external: boolean,
    private numCtx: number = OLLAMA_DEFAULT_NUM_CTX,
    private silenceMs: number = SILENCE_MS,
  ) {}

  private post(body: Record<string, unknown>) {
    return fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs: 300000,
      attempts: 2,
    });
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: toOllamaMessages(req.system + (req.context ?? ''), req.messages, req.messages.some((m) => m.images?.length) && (await this.sees())),
      stream: !req.tools?.length,
      ...(req.json ? { format: req.json } : {}),
      ...(req.think === undefined ? {} : { think: req.think }),
      // Without an explicit num_ctx Ollama silently drops the start of long prompts (the instructions).
      options: { num_predict: req.maxTokens ?? 4096, num_ctx: this.numCtx },
    };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.inputSchema },
      }));
    }
    let res = await this.post(body);
    if (res.ok && body.stream) return this.reply(await readStream(res, this.silenceMs));
    let text = await res.text();
    // Models that do not reason, and old versions of Ollama, may reject the option.
    if (res.status === 400 && 'think' in body && /think/i.test(text)) {
      delete body.think;
      res = await this.post(body);
      if (res.ok && body.stream) return this.reply(await readStream(res, this.silenceMs));
      text = await res.text();
    }
    // Some local models cannot call tools: answer as plain chat instead of failing.
    if (res.status === 400 && body.tools && /does not support tools/i.test(text)) {
      delete body.tools;
      res = await this.post(body);
      text = await res.text();
    }
    if (!res.ok) throw new ProviderError(`Ollama ${res.status}: ${text.slice(0, 300)}`, res.status);
    return this.reply(JSON.parse(text) as OllamaReply);
  }

  private reply(data: OllamaReply): ChatResponse {
    const toolCalls = (data.message.tool_calls ?? []).map((tc) => ({
      id: `ollama_${randomUUID()}`,
      name: tc.function.name,
      input: typeof tc.function.arguments === 'string' ? safeParse(tc.function.arguments) : (tc.function.arguments ?? {}),
    }));
    return {
      text: stripThinking(data.message.content ?? ''),
      toolCalls,
      stopReason: toolCalls.length ? 'tool_use' : data.done_reason === 'length' ? 'max_tokens' : 'end',
      usage: { inputTokens: data.prompt_eval_count ?? 0, outputTokens: data.eval_count ?? 0 },
      model: data.model ?? this.model,
    };
  }

  /** Whether the installed model can look at pictures. Ollama says it in /api/show. */
  private async sees(): Promise<boolean> {
    try {
      const res = await fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/api/show`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: this.model }), timeoutMs: 5000, attempts: 1 });
      return res.ok && Boolean(((await res.json()) as { capabilities?: string[] }).capabilities?.includes('vision'));
    } catch {
      return false;
    }
  }

  async ping(timeoutMs: number): Promise<boolean> {
    return this.listModels(timeoutMs).then(
      () => true,
      () => false,
    );
  }

  async listModels(timeoutMs?: number): Promise<string[]> {
    const res = await fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/api/tags`, timeoutMs ? { timeoutMs, attempts: 1 } : {});
    if (!res.ok) throw new ProviderError(`Ollama ${res.status}`, res.status);
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }
}
