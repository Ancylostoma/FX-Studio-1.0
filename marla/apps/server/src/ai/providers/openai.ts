import type { AiProvider, ChatRequest, ChatResponse, NeutralMessage, StopReason } from '../types.ts';
import { cannotSee, ProviderError } from '../types.ts';
import { fetchWithRetry } from '../../lib/http.ts';

interface OaiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export function toOpenAiMessages(system: string, messages: NeutralMessage[], sees = true) {
  const out: Array<Record<string, unknown>> = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'user' && m.images?.length)
      out.push({ role: 'user', content: sees ? [...m.images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mimeType};base64,${i.data}` } })), { type: 'text', text: m.content }] : cannotSee(m) });
    else if (m.role === 'user') out.push({ role: 'user', content: m.content });
    else if (m.role === 'tool') out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    else {
      const msg: Record<string, unknown> = { role: 'assistant', content: m.content || null };
      if (m.toolCalls?.length) {
        msg.tool_calls = m.toolCalls.map<OaiToolCall>((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.input) },
        }));
      }
      out.push(msg);
    }
  }
  return out;
}

function mapStop(reason: string | null | undefined): StopReason {
  switch (reason) {
    case 'stop':
      return 'end';
    case 'tool_calls':
    case 'function_call':
      return 'tool_use';
    case 'length':
      return 'max_tokens';
    case 'content_filter':
      return 'refusal';
    default:
      return 'other';
  }
}

export const OPENAI_MAX_TOKENS = 4096;

/** Any server implementing the OpenAI Chat Completions API (OpenAI, Groq, OpenRouter, LM Studio, vLLM...). */
export class OpenAiCompatibleProvider implements AiProvider {
  kind = 'openai_compatible';
  constructor(
    private baseUrl: string,
    private apiKey: string | null,
    public model: string,
    public external: boolean,
  ) {}

  private headers() {
    return {
      'content-type': 'application/json',
      ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
    };
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: toOpenAiMessages(req.system + (req.context ?? ''), req.messages),
      max_tokens: req.maxTokens ?? OPENAI_MAX_TOKENS,
    };
    if (req.tools?.length) {
      body.tools = req.tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.inputSchema },
      }));
    }
    const send = () =>
      fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify(body),
        timeoutMs: 120000,
        // A paid request whose connection broke may already be charged: repeating it would pay twice.
        attempts: this.external ? 1 : 3,
      });
    let res = await send();
    let text = await res.text();
    // The model does not take pictures: it was refused before doing anything, and it goes again without them.
    if ((res.status === 400 || res.status === 404 || res.status === 422) && req.messages.some((m) => m.images?.length)) {
      body.messages = toOpenAiMessages(req.system + (req.context ?? ''), req.messages, false);
      res = await send();
      text = await res.text();
    }
    if (!res.ok) throw new ProviderError(`Proveedor ${res.status}: ${text.slice(0, 300)}`, res.status);
    const data = JSON.parse(text) as {
      model?: string;
      choices: Array<{ finish_reason: string; message: { content: string | null; tool_calls?: OaiToolCall[] } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = data.choices?.[0];
    if (!choice) throw new ProviderError('Respuesta vacía del proveedor');
    const toolCalls = (choice.message.tool_calls ?? []).map((tc) => {
      let input: Record<string, unknown> = {};
      try {
        input = JSON.parse(tc.function.arguments || '{}');
      } catch {
        input = { _invalid_json: tc.function.arguments };
      }
      return { id: tc.id, name: tc.function.name, input };
    });
    return {
      text: (choice.message.content ?? '').trim(),
      toolCalls,
      stopReason: toolCalls.length ? 'tool_use' : mapStop(choice.finish_reason),
      usage: { inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 },
      model: data.model ?? this.model,
    };
  }

  async listModels(): Promise<string[]> {
    const res = await fetchWithRetry(`${this.baseUrl.replace(/\/$/, '')}/models`, { headers: this.headers() });
    if (!res.ok) throw new ProviderError(`Proveedor ${res.status}`, res.status);
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    return (data.data ?? []).map((m) => m.id);
  }
}
