import Anthropic from '@anthropic-ai/sdk';
import type { AiProvider, ChatRequest, ChatResponse, Effort, JsonSchema, NeutralMessage, StopReason } from '../types.ts';
import { ProviderError } from '../types.ts';
import { wasSent } from '../../lib/http.ts';

export const ANTHROPIC_DEFAULT_MODEL = 'claude-sonnet-5-6';
export const ANTHROPIC_SUGGESTED_MODELS = ['claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-6', 'claude-fable-5-2'];
export const DEFAULT_MAX_TOKENS = 16000;

export interface AnthropicSettings {
  effort?: Effort;
}

type Block = Record<string, unknown> & { type: string };

/**
 * Converts neutral messages to Anthropic Messages API params.
 *
 * Assistant turns produced by Anthropic are replayed with their original content blocks. Thinking
 * blocks are only valid while everything before them is unchanged, and Juanita's instructions carry the
 * date and memories: so they go back unchanged within the current turn (its tool calls need them) and
 * are left out of earlier turns, which the API would otherwise reject.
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

  const currentTurn = messages.findLastIndex((m) => m.role === 'user');
  for (const [i, m] of messages.entries()) {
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
      const images = (m.images ?? []).map((i): Anthropic.ImageBlockParam => ({ type: 'image', source: { type: 'base64', media_type: i.mimeType as 'image/jpeg', data: i.data } }));
      out.push({ role: 'user', content: images.length ? [...images, { type: 'text', text: m.content }] : m.content });
    } else {
      if (m.providerKind === 'anthropic' && Array.isArray(m.providerPayload)) {
        const blocks = m.providerPayload as Anthropic.ContentBlockParam[];
        const kept = i > currentTurn ? blocks : blocks.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking');
        out.push({ role: 'assistant', content: kept.length ? kept : [{ type: 'text', text: '(sin contenido)' }] });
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

/** The API wants every object of a schema closed and with all its fields required. */
function strictSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictSchema);
  if (!node || typeof node !== 'object') return node;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, strictSchema(v)]));
  return out.type === 'object' ? { ...out, additionalProperties: false } : out;
}

const cached = { cache_control: { type: 'ephemeral' as const } };

export class AnthropicProvider implements AiProvider {
  kind = 'anthropic';
  external = true;
  private client: Anthropic;

  constructor(
    apiKey: string,
    public model: string = ANTHROPIC_DEFAULT_MODEL,
    private settings: AnthropicSettings = {},
    baseURL?: string,
    /** Waits between tries when the service is busy. Those tries are not charged. */
    private retryMs = [1500, 5000],
  ) {
    // Only the person's own key: never a credential that happens to be in this machine's environment.
    // The SDK would also repeat requests whose connection broke, and those may be charged twice.
    this.client = new Anthropic({ apiKey, authToken: null, ...(baseURL ? { baseURL } : {}), maxRetries: 0 });
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const tools: Anthropic.Tool[] = (req.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
    }));
    const effort = this.settings.effort ?? req.effort;
    const system: Anthropic.TextBlockParam[] = [{ type: 'text', text: req.system, ...(tools.length ? cached : {}) }];
    if (req.context) system.push({ type: 'text', text: req.context });
    const messages = toAnthropicMessages(req.messages);
    // In a tool loop the next request repeats everything so far, so it pays to cache up to here.
    if (req.messages.at(-1)?.role === 'tool') {
      const last = messages.at(-1)!;
      last.content = (last.content as Anthropic.ToolResultBlockParam[]).map((b, i, all) => (i === all.length - 1 ? { ...b, ...cached } : b));
    }

    const response = await this.send({
      model: this.model,
      max_tokens: req.maxTokens ?? DEFAULT_MAX_TOKENS,
      system,
      messages,
      ...(tools.length ? { tools } : {}),
      ...(effort || req.json
        ? { output_config: { ...(effort ? { effort } : {}), ...(req.json ? { format: { type: 'json_schema' as const, schema: strictSchema(req.json) as Record<string, unknown> } } : {}) } }
        : {}),
    });

    const content = response.content as unknown as Block[];
    const text = content
      .filter((b) => b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .join('\n')
      .trim();
    const toolCalls = content
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: String(b.id), name: String(b.name), input: (b.input ?? {}) as Record<string, unknown> }));

    return {
      text,
      toolCalls,
      stopReason: mapStop(response.stop_reason),
      usage: {
        inputTokens: response.usage?.input_tokens ?? 0,
        outputTokens: response.usage?.output_tokens ?? 0,
        cacheReadTokens: response.usage?.cache_read_input_tokens ?? 0,
        cacheWriteTokens: response.usage?.cache_creation_input_tokens ?? 0,
      },
      model: response.model,
      providerPayload: content,
      refusalCategory: response.stop_reason === 'refusal' ? (response.stop_details?.category ?? null) : undefined,
    };
  }

  private async send(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.client.messages.create(params);
      } catch (err) {
        if (err instanceof Anthropic.APIConnectionError) {
          throw new ProviderError('No se pudo conectar con Anthropic', undefined, wasSent(err) ? 'uncertain' : undefined);
        }
        if (!(err instanceof Anthropic.APIError) || typeof err.status !== 'number') throw err;
        if (noCredit(err)) throw new ProviderError('La cuenta de Anthropic no tiene saldo o llegó a su límite de gasto.', err.status, 'no_credit');
        const wait = this.retryMs[attempt];
        if ((err.status === 429 || err.status >= 500) && wait !== undefined) {
          const asked = Number(err.headers?.get('retry-after')) * 1000;
          if (!(asked > 20_000)) {
            await new Promise((r) => setTimeout(r, asked || wait));
            continue;
          }
        }
        if (err.status === 401) throw new ProviderError('Anthropic no reconoce la clave: está mal copiada, borrada o caducada.', 401);
        if (err.status === 403) throw new ProviderError(`Anthropic no permite usar esta clave: ${reason(err)}`, 403);
        if (err.status === 404) throw new ProviderError(`Modelo no encontrado: ${params.model}`, 404);
        if (err.status === 429) throw new ProviderError('Anthropic pide esperar un poco; inténtalo más tarde', 429);
        throw new ProviderError(`Anthropic ${err.status}: ${reason(err)}`, err.status);
      }
    }
  }

  async listModels(): Promise<string[]> {
    const ids: string[] = [];
    for await (const m of this.client.models.list()) ids.push(m.id);
    return ids;
  }
}

/** The sentence Anthropic wrote, without the JSON around it. */
function reason(err: InstanceType<typeof Anthropic.APIError>): string {
  const message = (err.error as { error?: { message?: unknown } } | undefined)?.error?.message;
  return typeof message === 'string' ? message : err.message;
}

/** Out of prepaid credit, a payment problem, or the monthly spending limit set in the console. */
function noCredit(err: InstanceType<typeof Anthropic.APIError>): boolean {
  return err.status === 402 || err.type === 'billing_error' || err instanceof Anthropic.EnforcedSpendLimitReachedError || /credit balance|spend(ing)? limit|usage limits?/i.test(err.message);
}
