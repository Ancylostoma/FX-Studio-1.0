import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider, ChatRequest, ChatResponse, NeutralMessage, StopReason } from '../types.ts';
import { ProviderError } from '../types.ts';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';
export const ANTHROPIC_SUGGESTED_MODELS = [
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
  'claude-fable-5-2',
];

/** Models that accept the server-side refusal fallback parameter. */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export interface AnthropicSettings {
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Server-side refusal fallbacks (on by default for models that support them). */
  fallbacks?: boolean;
}

type Block = Record<string, unknown> & { type: string };

/**
 * Converts neutral messages to Anthropic Messages API params.
 * Assistant turns produced by Anthropic are replayed with their original content blocks
 * (thinking blocks must be passed back unchanged).
 */
export function toAnthropicMessages(messages: NeutralMessage[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  let pendingResults: Anthropic.ToolResultBlockParam[] = [];

  const flushResults = () => {
    if (pendingResults.length) {
      // All tool results of one assistant turn go back in a single user message.
      out.push({ role: 'user', content: pendingResults });
      pendingResults = [];
    }
  };

  for (const m of messages) {
    if (m.role === 'tool') {
      pendingResults.push({
        type: 'tool_result',
        tool_use_id: m.toolCallId ?? '',
        content: m.content,
        ...(m.isError ? { is_error: true } : {}),
      });
      continue;
    }
    flushResults();
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    } else {
      if (m.providerKind === 'anthropic' && Array.isArray(m.providerPayload)) {
        out.push({ role: 'assistant', content: m.providerPayload as Anthropic.ContentBlockParam[] });
      } else {
        const blocks: Anthropic.ContentBlockParam[] = [];
        if (m.content) blocks.push({ type: 'text', text: m.content });
        for (const tc of m.toolCalls ?? []) {
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.input });
        }
        out.push({ role: 'assistant', content: blocks.length ? blocks : [{ type: 'text', text: '(sin contenido)' }] });
      }
    }
  }
  flushResults();
  return out;
}

function mapStop(reason: string | null | undefined): StopReason {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'end';
    case 'tool_use':
      return 'tool_use';
    case 'max_tokens':
      return 'max_tokens';
    case 'refusal':
      return 'refusal';
    default:
      return 'other';
  }
}

export class AnthropicProvider implements AiProvider {
  kind = 'anthropic';
  external = true;
  private client: Anthropic;

  constructor(
    apiKey: string,
    public model: string = ANTHROPIC_DEFAULT_MODEL,
    private settings: AnthropicSettings = {},
    baseURL?: string,
  ) {
    this.client = new Anthropic({ apiKey, ...(baseURL ? { baseURL } : {}), maxRetries: 2 });
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const tools: Anthropic.Tool[] = (req.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
    }));
    const params: Record<string, unknown> = {
      model: this.model,
      max_tokens: req.maxTokens ?? 16000,
      system: req.system,
      messages: toAnthropicMessages(req.messages),
      ...(tools.length ? { tools } : {}),
      ...(this.settings.effort ? { output_config: { effort: this.settings.effort } } : {}),
    };

    const useFallbacks = this.settings.fallbacks !== false && FALLBACK_MODELS.has(this.model);
    let response: Anthropic.Message;
    try {
      if (useFallbacks) {
        response = (await this.client.beta.messages.create({
          ...(params as object),
          betas: [FALLBACK_BETA],
          fallbacks: 'default',
        } as never)) as unknown as Anthropic.Message;
      } else {
        response = (await this.client.messages.create(params as never)) as Anthropic.Message;
      }
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw new ProviderError('Clave de Anthropic inválida', 401);
      if (err instanceof Anthropic.PermissionDeniedError) throw new ProviderError('La clave no tiene permisos para este modelo', 403);
      if (err instanceof Anthropic.NotFoundError) throw new ProviderError(`Modelo no encontrado: ${this.model}`, 404);
      if (err instanceof Anthropic.RateLimitError) throw new ProviderError('Límite de uso de Anthropic alcanzado; inténtalo más tarde', 429);
      if (err instanceof Anthropic.APIError && typeof err.status === 'number') throw new ProviderError(`Anthropic ${err.status}: ${err.message}`, err.status);
      if (err instanceof Anthropic.APIConnectionError) throw new ProviderError('No se pudo conectar con Anthropic');
      throw err;
    }

    const content = response.content as unknown as Block[];
    const text = content
      .filter((b) => b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .join('\n')
      .trim();
    const toolCalls = content
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: String(b.id), name: String(b.name), input: (b.input ?? {}) as Record<string, unknown> }));
    const stopDetails = (response as unknown as { stop_details?: { category?: string | null } | null }).stop_details;

    return {
      text,
      toolCalls,
      stopReason: mapStop(response.stop_reason),
      usage: { inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0 },
      model: response.model,
      providerPayload: content,
      refusalCategory: response.stop_reason === 'refusal' ? (stopDetails?.category ?? null) : undefined,
    };
  }

  async listModels(): Promise<string[]> {
    const ids: string[] = [];
    for await (const m of this.client.models.list()) ids.push(m.id);
    return ids;
  }
}
