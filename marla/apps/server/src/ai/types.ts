/** Provider-neutral chat types. Each provider adapter converts to and from its own wire format. */

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface NeutralMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  /** assistant only */
  toolCalls?: ToolCall[];
  /** tool only */
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  /** Provider-native assistant content (kept unchanged for faithful replay, e.g. Anthropic thinking blocks). */
  providerPayload?: unknown;
  providerKind?: string;
}

export interface JsonSchema {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface TokenUsage {
  /** Prompt tokens at full price: those read from or written to the provider's cache are apart. */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

export interface ChatRequest {
  system: string;
  /** Part of the instructions that changes every time (date, memories). Kept apart so the rest can be cached. */
  context?: string;
  messages: NeutralMessage[];
  tools?: ToolDef[];
  maxTokens?: number;
  /** Asks for an answer in this JSON shape. A hint: providers that cannot enforce it ignore it. */
  json?: JsonSchema;
  /** Whether a local "thinking" model may reason first. Reasoning can use up the whole answer on small PCs. */
  think?: boolean;
  /** How hard the model should work, for providers that let you choose. */
  effort?: Effort;
}

export type StopReason = 'end' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface ChatResponse {
  text: string;
  toolCalls: ToolCall[];
  stopReason: StopReason;
  usage: TokenUsage;
  model: string;
  providerPayload?: unknown;
  refusalCategory?: string | null;
}

export interface AiProvider {
  kind: string;
  model: string;
  /** True when requests leave the user's own infrastructure. */
  external: boolean;
  chat(req: ChatRequest): Promise<ChatResponse>;
  listModels?(): Promise<string[]>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public status?: number,
    /** no_credit: the account cannot pay. uncertain: the connection broke and it may have been charged. */
    public reason?: 'no_credit' | 'uncertain',
  ) {
    super(message);
  }
}
