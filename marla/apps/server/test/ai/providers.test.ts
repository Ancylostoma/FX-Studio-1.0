import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnthropicProvider, toAnthropicMessages } from '../../src/ai/providers/anthropic.ts';
import { OpenAiCompatibleProvider } from '../../src/ai/providers/openai.ts';
import { OLLAMA_DEFAULT_NUM_CTX, OllamaProvider, stripThinking } from '../../src/ai/providers/ollama.ts';
import { computeExternal, isPrivateEndpoint } from '../../src/ai/index.ts';
import type { NeutralMessage, ToolDef } from '../../src/ai/types.ts';
import { ProviderError } from '../../src/ai/types.ts';
import { mockServer, sendJson } from '../helpers.ts';

const tools: ToolDef[] = [{ name: 'list_tasks', description: 'Lista tareas', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }];
const history: NeutralMessage[] = [
  { role: 'user', content: 'Hola' },
  {
    role: 'assistant',
    content: '',
    toolCalls: [{ id: 'tu_1', name: 'list_tasks', input: {} }, { id: 'tu_2', name: 'list_tasks', input: { limit: 2 } }],
    providerKind: 'anthropic',
    providerPayload: [
      { type: 'thinking', thinking: '', signature: 'sig-abc' },
      { type: 'tool_use', id: 'tu_1', name: 'list_tasks', input: {} },
      { type: 'tool_use', id: 'tu_2', name: 'list_tasks', input: { limit: 2 } },
    ],
  },
  { role: 'tool', toolCallId: 'tu_1', toolName: 'list_tasks', content: '[]' },
  { role: 'tool', toolCallId: 'tu_2', toolName: 'list_tasks', content: 'boom', isError: true },
];

let close: (() => Promise<void>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
});

describe('Anthropic adapter (official SDK against a local mock of the Messages API)', () => {
  it('replays assistant blocks unchanged and groups tool results in one user message', () => {
    const msgs = toAnthropicMessages(history);
    expect(msgs).toHaveLength(3);
    expect(msgs[1]!.content).toEqual(history[1]!.providerPayload);
    const results = msgs[2]!.content as unknown as Array<Record<string, unknown>>;
    expect(results.map((r) => r.tool_use_id)).toEqual(['tu_1', 'tu_2']);
    expect(results[1]!.is_error).toBe(true);
  });

  it('leaves the thinking of earlier turns out: its context (date, memories) has changed', () => {
    const msgs = toAnthropicMessages([...history, { role: 'assistant', content: 'Listo', providerKind: 'anthropic', providerPayload: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'Listo' }] }, { role: 'user', content: 'Otra cosa' }]);
    expect(JSON.stringify(msgs)).not.toContain('"thinking"');
    expect(JSON.stringify(msgs)).toContain('tu_2');
  });

  it('caches the fixed instructions, keeps the changing context apart and parses tool calls', async () => {
    const srv = await mockServer((req, res) =>
      sendJson(res, 200, {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'text', text: 'Reviso tus tareas.' },
          { type: 'tool_use', id: 'tu_9', name: 'list_tasks', input: { limit: 5 } },
        ],
        stop_reason: 'tool_use',
        stop_sequence: null,
        usage: { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 900, cache_creation_input_tokens: 40 },
      }),
    );
    close = srv.close;
    const p = new AnthropicProvider('test-key-not-real', 'claude-opus-5-5', {}, srv.url);
    const r = await p.chat({ system: 'Eres Juanita', context: 'Hoy es martes', messages: history, tools, effort: 'medium' });
    const req = srv.requests[0]!;
    expect(req.method).toBe('POST');
    expect(req.url).toMatch(/^\/v1\/messages/);
    expect(req.headers.authorization ?? req.headers['x-api-key']).toMatch(/test-key-not-real/);
    const body = req.json();
    const cache_control = { type: 'ephemeral' };
    expect(body).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'medium' } });
    expect(body.system).toEqual([{ type: 'text', text: 'Eres Juanita', cache_control }, { type: 'text', text: 'Hoy es martes' }]);
    // The next request of a tool loop repeats everything up to here.
    expect(body.messages.at(-1).content.map((c: { cache_control?: unknown }) => c.cache_control)).toEqual([undefined, cache_control]);
    expect(body.thinking).toBeUndefined();
    expect(body.tools[0]).toEqual({ name: 'list_tasks', description: 'Lista tareas', input_schema: tools[0]!.inputSchema });
    expect(r.stopReason).toBe('tool_use');
    expect(r.text).toBe('Reviso tus tareas.');
    expect(r.toolCalls).toEqual([{ id: 'tu_9', name: 'list_tasks', input: { limit: 5 } }]);
    expect(r.usage).toEqual({ inputTokens: 120, outputTokens: 30, cacheReadTokens: 900, cacheWriteTokens: 40 });
    expect(Array.isArray(r.providerPayload)).toBe(true);
  });

  it('reports refusals with their category', async () => {
    const srv = await mockServer((req, res) =>
      sendJson(res, 200, {
        id: 'msg_2', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [],
        stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'cyber' }, stop_sequence: null,
        usage: { input_tokens: 5, output_tokens: 0 },
      }),
    );
    close = srv.close;
    const p = new AnthropicProvider('k', 'claude-haiku-5-5', {}, srv.url);
    const r = await p.chat({ system: 's', messages: [{ role: 'user', content: 'x' }] });
    expect(r.stopReason).toBe('refusal');
    expect(r.refusalCategory).toBe('cyber');
  });

  it('maps authentication errors without leaking the key', async () => {
    const srv = await mockServer((req, res) => sendJson(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }));
    close = srv.close;
    const p = new AnthropicProvider('sk-ant-secret-value-123456', 'claude-opus-5-5', {}, srv.url);
    const err = await p.chat({ system: 's', messages: [{ role: 'user', content: 'x' }] }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.status).toBe(401);
    expect(String(err.message)).not.toContain('sk-ant-secret');
  });

  it('asks for JSON with closed objects', async () => {
    const srv = await mockServer((req, res) => sendJson(res, 200, { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: '{}' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }));
    close = srv.close;
    const item = { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] };
    await new AnthropicProvider('k', 'claude-haiku-5-5', {}, srv.url).chat({ system: 's', messages: [{ role: 'user', content: 'x' }], json: { type: 'object', properties: { list: { type: 'array', items: item } }, required: ['list'] } });
    const { format } = srv.requests[0]!.json().output_config;
    expect(format.schema).toMatchObject({ additionalProperties: false, properties: { list: { items: { additionalProperties: false } } } });
  });

  it('says why Anthropic refused, in its own words and without the key', async () => {
    let status = 403;
    const srv = await mockServer((req, res) => sendJson(res, status, { type: 'error', error: { type: 'permission_error', message: 'Access restricted by network policy.' } }));
    close = srv.close;
    const ask = () => new AnthropicProvider('sk-ant-usr-1_de-prueba-larga', 'claude-haiku-5-5', {}, srv.url).chat({ system: 's', messages: [{ role: 'user', content: 'x' }] }).catch((e: Error) => e.message);
    expect(await ask()).toBe('Anthropic no permite usar esta clave: Access restricted by network policy.');
    status = 400;
    expect(await ask()).toBe('Anthropic 400: Access restricted by network policy.');
  });

  it('uses only the key of the person, whatever the machine has in its environment', async () => {
    const srv = await mockServer((req, res) => sendJson(res, 200, { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }));
    close = srv.close;
    vi.stubEnv('ANTHROPIC_API_KEY', 'clave-de-otro');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'sesion-de-otro');
    await new AnthropicProvider('la-mia', 'claude-haiku-5-5', {}, srv.url).chat({ system: 's', messages: [{ role: 'user', content: 'x' }] });
    vi.unstubAllEnvs();
    const sent = JSON.stringify(srv.requests[0]!.headers);
    expect(sent).toContain('la-mia');
    expect(sent).not.toContain('de-otro');
  });

  it('waits and tries again when the service is busy, but never when there is no credit', async () => {
    const answers = [529, 200];
    const srv = await mockServer((req, res) => {
      const status = answers.shift() ?? 400;
      if (status === 200) return sendJson(res, 200, { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } });
      sendJson(res, status, { type: 'error', error: { type: status === 529 ? 'overloaded_error' : 'invalid_request_error', message: status === 529 ? 'Overloaded' : 'Your credit balance is too low to access the Anthropic API.' } });
    });
    close = srv.close;
    const p = new AnthropicProvider('k', 'claude-haiku-5-5', {}, srv.url, [5, 5]);
    expect((await p.chat({ system: 's', messages: [{ role: 'user', content: 'x' }] })).text).toBe('ok');
    expect(srv.requests).toHaveLength(2);
    await expect(p.chat({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ reason: 'no_credit' });
    expect(srv.requests).toHaveLength(3);
  });
});

describe('OpenAI-compatible adapter', () => {
  it('speaks Chat Completions with function tools', async () => {
    const srv = await mockServer((req, res) =>
      sendJson(res, 200, {
        model: 'llama-3',
        choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'list_tasks', arguments: '{"limit":3}' } }] } }],
        usage: { prompt_tokens: 10, completion_tokens: 4 },
      }),
    );
    close = srv.close;
    const p = new OpenAiCompatibleProvider(`${srv.url}/v1`, 'key-1', 'llama-3', false);
    const r = await p.chat({ system: 'sys', messages: history, tools });
    const req = srv.requests[0]!;
    expect(req.url).toBe('/v1/chat/completions');
    expect(req.headers.authorization).toBe('Bearer key-1');
    const body = req.json();
    expect(body.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(body.messages.filter((m: { role: string }) => m.role === 'tool')).toHaveLength(2);
    expect(body.tools[0].function.name).toBe('list_tasks');
    expect(r.toolCalls).toEqual([{ id: 'c1', name: 'list_tasks', input: { limit: 3 } }]);
    expect(r.stopReason).toBe('tool_use');
  });

  it('surfaces HTTP errors', async () => {
    const srv = await mockServer((req, res) => sendJson(res, 400, { error: 'bad' }));
    close = srv.close;
    const p = new OpenAiCompatibleProvider(srv.url, null, 'm', false);
    await expect(p.chat({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({ status: 400 });
  });
});

describe('Ollama adapter', () => {
  it('uses /api/chat without streaming and parses tool calls', async () => {
    const srv = await mockServer((req, res) =>
      sendJson(res, 200, {
        model: 'qwen3',
        message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'list_tasks', arguments: { limit: 1 } } }] },
        done_reason: 'stop',
        prompt_eval_count: 7,
        eval_count: 3,
      }),
    );
    close = srv.close;
    const p = new OllamaProvider(srv.url, 'qwen3', false);
    const r = await p.chat({ system: 's', messages: [{ role: 'user', content: 'x' }], tools });
    expect(srv.requests[0]!.url).toBe('/api/chat');
    expect(srv.requests[0]!.json().stream).toBe(false);
    expect(r.toolCalls[0]).toMatchObject({ name: 'list_tasks', input: { limit: 1 } });
    expect(r.usage).toEqual({ inputTokens: 7, outputTokens: 3 });
    // An explicit context window, so Ollama does not silently cut Juanita's instructions.
    expect(srv.requests[0]!.json().options.num_ctx).toBe(OLLAMA_DEFAULT_NUM_CTX);
  });

  it('hides the <think> reasoning of thinking models (Qwen, DeepSeek-R1)', async () => {
    const srv = await mockServer((req, res) =>
      sendJson(res, 200, { model: 'qwen3', message: { role: 'assistant', content: '<think>\nrazonando en privado\n</think>\n\nHola, ¿en qué te ayudo?' }, done_reason: 'stop' }),
    );
    close = srv.close;
    const r = await new OllamaProvider(srv.url, 'qwen3', false).chat({ system: 's', messages: [{ role: 'user', content: 'hola' }] });
    expect(r.text).toBe('Hola, ¿en qué te ayudo?');
    expect(stripThinking('<think>cortado a medias')).toBe('');
    expect(stripThinking('Sin razonamiento')).toBe('Sin razonamiento');
  });

  it('falls back to plain chat when the local model cannot call tools', async () => {
    const srv = await mockServer((req, res) => {
      if (req.json().tools) return sendJson(res, 400, { error: 'registry.ollama.ai/library/tiny:latest does not support tools' });
      return sendJson(res, 200, { model: 'tiny', message: { role: 'assistant', content: 'Respuesta sin herramientas' }, done_reason: 'stop' });
    });
    close = srv.close;
    const r = await new OllamaProvider(srv.url, 'tiny', false).chat({ system: 's', messages: [{ role: 'user', content: 'x' }], tools });
    expect(srv.requests).toHaveLength(2);
    expect(srv.requests[1]!.json().tools).toBeUndefined();
    expect(r.text).toBe('Respuesta sin herramientas');
    expect(r.toolCalls).toEqual([]);
  });

  it('joins a streamed answer and asks for JSON without private reasoning', async () => {
    const format = { type: 'object' as const, properties: { a: { type: 'string' } } };
    const srv = await mockServer(async (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      const lines = [{ message: { content: '{"a":' } }, { message: { content: '"ñandú"}' } }, { model: 'qwen3', message: { content: '' }, done: true, done_reason: 'length', prompt_eval_count: 5, eval_count: 9 }];
      const bytes = Buffer.from(lines.map((l) => JSON.stringify(l)).join('\n'));
      // Cut in the middle of a line and of an accented letter, as a network does.
      for (let i = 0; i < bytes.length; i += 7) {
        res.write(bytes.subarray(i, i + 7));
        await new Promise((r) => setTimeout(r, 1));
      }
      res.end();
    });
    close = srv.close;
    const r = await new OllamaProvider(srv.url, 'qwen3', false).chat({ system: 's', messages: [{ role: 'user', content: 'x' }], json: format, think: false });
    expect(srv.requests[0]!.json()).toMatchObject({ stream: true, think: false, format });
    expect(r).toMatchObject({ text: '{"a":"ñandú"}', stopReason: 'max_tokens', usage: { inputTokens: 5, outputTokens: 9 } });
  });

  it('drops the reasoning option when the model rejects it, and does not wait forever for a silent one', async () => {
    const srv = await mockServer((req, res) => {
      if ('think' in req.json()) return sendJson(res, 400, { error: '"tiny" does not support thinking' });
      return sendJson(res, 200, { message: { content: 'vale' }, done_reason: 'stop' });
    });
    close = srv.close;
    expect((await new OllamaProvider(srv.url, 'tiny', false).chat({ system: 's', messages: [{ role: 'user', content: 'x' }], think: false })).text).toBe('vale');
    await srv.close();

    const silent = await mockServer((_req, res) => {
      res.writeHead(200);
      res.write('{"message":{"content":"hola"}}\n');
    });
    close = silent.close;
    await expect(new OllamaProvider(silent.url, 'q', false, 4096, 80).chat({ system: 's', messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/dejó de responder/);
  });

  it('still reports other Ollama errors (e.g. unknown model)', async () => {
    const srv = await mockServer((req, res) => sendJson(res, 404, { error: "model 'qwen9' not found" }));
    close = srv.close;
    await expect(new OllamaProvider(srv.url, 'qwen9', false).chat({ system: 's', messages: [{ role: 'user', content: 'x' }], tools })).rejects.toMatchObject({ status: 404 });
    expect(srv.requests).toHaveLength(1);
  });
});

describe('privacy classification of providers', () => {
  it('treats local endpoints as private and hosted ones as external', () => {
    expect(isPrivateEndpoint('http://localhost:11434')).toBe(true);
    expect(isPrivateEndpoint('http://192.168.1.20:1234/v1')).toBe(true);
    expect(isPrivateEndpoint('http://ollama:11434')).toBe(true);
    expect(isPrivateEndpoint('https://api.openai.com/v1')).toBe(false);
    expect(computeExternal('anthropic', 'http://localhost')).toBe(true);
    expect(computeExternal('ollama', 'http://localhost:11434')).toBe(false);
    expect(computeExternal('openai_compatible', 'https://openrouter.ai/api/v1')).toBe(true);
  });
});
