import { randomUUID } from 'node:crypto';
import type { AiProvider, ChatRequest, ChatResponse, NeutralMessage } from '../types.ts';
import { ProviderError } from '../types.ts';
import { fetchWithRetry } from '../../lib/http.ts';

export function toOllamaMessages(system: string, messages: NeutralMessage[]) {
  const out: Array<Record<string, unknown>> = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user') out.push({ role: 'user', content: m.content });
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

/** Ollama's own default context window is small; Marla's instructions and tools need more room. */
export const OLLAMA_DEFAULT_NUM_CTX = 16384;

/** Local models served by Ollama (https://ollama.com) through its native /api/chat endpoint. */
export class OllamaProvider implements AiProvider {
  kind = 'ollama';
  constructor(
    private baseUrl: string,
    public model: string,
    public external: boolean,
    private numCtx: number = OLLAMA_DEFAULT_NUM_CTX,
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
      messages: toOllamaMessages(req.system, req.messages),
      stream: false,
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
    let text = await res.text();
    // Some local models cannot call tools: answer as plain chat instead of failing.
    if (res.status === 400 && body.tools && /does not support tools/i.test(text)) {
      delete body.tools;
      res = await this.post(body);
      text = await res.text();
    }
    if (!res.ok) throw new ProviderError(`Ollama ${res.status}: ${text.slice(0, 300)}`, res.status);
    const data = JSON.parse(text) as {
      model?: string;
      message: { content: string; tool_calls?: Array<{ function: { name: string; arguments: Record<string, unknown> | string } }> };
      done_reason?: string;
      prompt_eval_count?: number;
      eval_count?: number;
    };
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

  async listModels(timeoutMs?: number): Promise<string[]> {
    const res = await fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/api/tags`, timeoutMs ? { timeoutMs, attempts: 1 } : {});
    if (!res.ok) throw new ProviderError(`Ollama ${res.status}`, res.status);
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }
}
