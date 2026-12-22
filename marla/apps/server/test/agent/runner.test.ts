import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../../src/db.ts';
import { runAgent } from '../../src/agent/runner.ts';
import { setProviderOverride } from '../../src/ai/index.ts';
import type { AiProvider, ChatRequest, ChatResponse, ToolCall } from '../../src/ai/types.ts';
import { approveAndExecute, proposeAction } from '../../src/services/approvals.ts';
import { emergencyStop } from '../../src/services/automation.ts';
import { encryptJson } from '../../src/lib/crypto.ts';
import { createUser, makeApp, mockServer, resetDb, sendJson } from '../helpers.ts';

type Step = ChatResponse | ((req: ChatRequest) => ChatResponse | Promise<ChatResponse>);

/** Deterministic provider: returns pre-scripted responses and records every request. */
class ScriptedProvider implements AiProvider {
  kind = 'scripted';
  model = 'scripted-1';
  external = false;
  requests: ChatRequest[] = [];
  constructor(private steps: Step[]) {}
  async chat(req: ChatRequest) {
    this.requests.push(structuredClone(req));
    const s = this.steps.shift();
    if (!s) throw new Error('Script agotado');
    return typeof s === 'function' ? s(req) : s;
  }
}

const reply = (text: string, toolCalls: ToolCall[] = [], stopReason?: ChatResponse['stopReason']): ChatResponse => ({
  text,
  toolCalls,
  stopReason: stopReason ?? (toolCalls.length ? 'tool_use' : 'end'),
  usage: { inputTokens: 10, outputTokens: 5 },
  model: 'scripted-1',
});
const call = (name: string, input: Record<string, unknown>, id = `call_${name}`): ToolCall => ({ id, name, input });

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});
afterEach(() => setProviderOverride(null));

async function conversation(userId: string) {
  return prisma.conversation.create({ data: { userId, title: 'Prueba' } });
}

describe('agent loop', () => {
  it('writes an ad from the chat and tells the model that it is not published', async () => {
    const { user } = await createUser();
    await prisma.aiProviderConfig.create({ data: { userId: user.id, kind: 'ollama', label: 'Local', model: 's', external: false, isDefault: true } });
    const p = new ScriptedProvider([
      reply('', [call('create_ad', { what: 'Bicicleta rueda 26', price: '120 USD' })]),
      reply(JSON.stringify({ title: 'Bicicleta rueda 26', description: 'Bicicleta en venta. Llama al 55559999.', category: 'Bicicletas', facebook: 'Vendo bicicleta, 120 USD' })),
      reply('Listo, tu anuncio está en Anuncios.'),
    ]);
    setProviderOverride(() => p);
    const r = await runAgent({ userId: user.id, input: 'Hazme un anuncio de mi bici', trigger: 'chat', conversationId: (await conversation(user.id)).id }, p);
    expect(r.run.status).toBe('completed');
    expect(await prisma.ad.findFirstOrThrow({ where: { userId: user.id } })).toMatchObject({ title: 'Bicicleta rueda 26', revolicoAt: null, facebookAt: null });
    const result = p.requests[2]!.messages.find((m) => m.role === 'tool')!.content;
    expect(result).toContain('NO está publicado');
    expect(result).toContain('debe comprobarlo: 55559999');
  });

  it('runs internal tools, feeds results back and completes', async () => {
    const { user } = await createUser();
    const conv = await conversation(user.id);
    const p = new ScriptedProvider([
      reply('Creo la tarea.', [call('create_task', { title: 'Preparar examen de física', priority: 'high' })]),
      reply('[Verificado] Tarea creada. [Sugerencia] Empieza hoy.'),
    ]);
    const r = await runAgent({ userId: user.id, input: 'Recuérdame preparar el examen', trigger: 'chat', conversationId: conv.id }, p);
    expect(r.run.status).toBe('completed');
    expect(r.run.iterations).toBe(2);
    expect(r.output).toContain('Tarea creada');
    const task = await prisma.task.findFirstOrThrow({ where: { userId: user.id } });
    expect(task).toMatchObject({ title: 'Preparar examen de física', priority: 'high' });
    // Second request carries the tool result for the call id.
    const toolMsg = p.requests[1]!.messages.find((m) => m.role === 'tool');
    expect(toolMsg).toMatchObject({ toolCallId: 'call_create_task', toolName: 'create_task' });
    // System prompt includes provenance and approval rules.
    expect(p.requests[0]!.system).toMatch(/Verificado/);
    expect(p.requests[0]!.system).toMatch(/propose_external_action/);
    const msgs = await prisma.message.findMany({ where: { conversationId: conv.id }, orderBy: { createdAt: 'asc' } });
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
    const types = (await prisma.activityEvent.findMany({ where: { runId: r.run.id } })).map((a) => a.type);
    expect(types).toEqual(expect.arrayContaining(['agent.start', 'tool.call', 'tool.result', 'agent.finish']));
  });

  it('external actions become approval requests; the exact payload runs only after approval', async () => {
    const { user } = await createUser();
    const srv = await mockServer((req, res) => sendJson(res, 201, { ok: true }));
    try {
      const connector = await prisma.connectorAccount.create({
        data: {
          userId: user.id,
          type: 'custom_rest',
          label: 'Mi CRM',
          mode: 'header',
          status: 'connected',
          config: { baseUrl: `${srv.url}/api` },
          encryptedCredentials: encryptJson({ headers: { 'x-api-key': 'crm-key' } }),
          permissions: { read: true, draft: true, action: true, ai: true },
        },
      });
      const payload = { method: 'POST', path: 'notes', body: { text: 'Llamar a Lucía el lunes' } };
      const p = new ScriptedProvider([
        reply('Propongo la nota.', [
          call('propose_external_action', { action: 'custom_rest.request', connectorId: connector.id, title: 'Crear nota en CRM', payload, consequences: 'Se creará una nota visible en el CRM.' }),
        ]),
        reply('He preparado la acción; necesita tu aprobación.'),
      ]);
      const r = await runAgent({ userId: user.id, input: 'Anota en el CRM que llame a Lucía', trigger: 'chat' }, p);
      expect(r.run.status).toBe('awaiting_approval');
      expect(srv.requests).toHaveLength(0); // nothing left Juanita yet
      const approval = await prisma.approval.findFirstOrThrow({ where: { runId: r.run.id } });
      expect(approval).toMatchObject({ status: 'pending', action: 'custom_rest.request', targetAccount: 'Mi CRM', destination: 'POST notes' });
      expect(approval.payload).toEqual(payload);

      await approveAndExecute(user.id, approval.id);
      expect(srv.requests).toHaveLength(1);
      expect(srv.requests[0]).toMatchObject({ method: 'POST', url: '/api/notes' });
      expect(srv.requests[0]!.json()).toEqual({ text: 'Llamar a Lucía el lunes' });
      expect(srv.requests[0]!.headers['x-api-key']).toBe('crm-key');
      expect((await prisma.agentRun.findUniqueOrThrow({ where: { id: r.run.id } })).status).toBe('completed');
    } finally {
      await srv.close();
    }
  });

  it('tells the model which actions of the conversation still wait for the button', async () => {
    const { user } = await createUser();
    const conv = await prisma.conversation.create({ data: { userId: user.id, title: 't' } });
    const other = await prisma.conversation.create({ data: { userId: user.id, title: 'o' } });
    const first = await prisma.agentRun.create({ data: { userId: user.id, conversationId: conv.id, trigger: 'chat', input: 'x', status: 'awaiting_approval' } });
    await proposeAction({ userId: user.id, runId: first.id, action: 'mcp.call', title: 'Crear un cartel', targetAccount: 'Canva', destination: 'd', payload: {}, consequences: 'c' });
    const p = new ScriptedProvider([reply('Pulsa el botón'), reply('Hola')]);
    await runAgent({ userId: user.id, input: 'sí, apruébala', trigger: 'chat', conversationId: conv.id }, p);
    await runAgent({ userId: user.id, input: 'hola', trigger: 'chat', conversationId: other.id }, p);
    expect(p.requests[0]!.context).toMatch(/esperan el botón "Aprobar y ejecutar"[\s\S]*- Crear un cartel/);
    expect(p.requests[1]!.context).not.toContain('Crear un cartel');
    expect((await prisma.approval.findFirstOrThrow({ where: { userId: user.id } })).status).toBe('pending'); // writing "yes" approves nothing
  });

  it('refuses to propose actions on connectors without the action permission', async () => {
    const { user } = await createUser();
    const c = await prisma.connectorAccount.create({
      data: { userId: user.id, type: 'custom_rest', label: 'Solo lectura', mode: 'header', status: 'connected', config: { baseUrl: 'https://example.test' }, permissions: { read: true, draft: true, action: false, ai: true } },
    });
    const p = new ScriptedProvider([
      reply('', [call('propose_external_action', { action: 'custom_rest.request', connectorId: c.id, title: 'Borrar', payload: { method: 'DELETE', path: 'x' }, consequences: 'Borra x' })]),
      reply('No tengo permiso.'),
    ]);
    const r = await runAgent({ userId: user.id, input: 'borra x', trigger: 'chat' }, p);
    expect(r.run.status).toBe('completed');
    expect(await prisma.approval.count()).toBe(0);
    expect(p.requests[1]!.messages.at(-1)!.content).toMatch(/permiso de acciones/);
  });

  it('keeps connector data away from the model unless the AI permission is granted', async () => {
    const { user } = await createUser();
    await prisma.connectorAccount.create({
      data: { userId: user.id, type: 'canvas', label: 'Canvas demo', mode: 'demo', status: 'demo', permissions: { read: true, draft: true, action: false, ai: false } },
    });
    const p = new ScriptedProvider([reply('', [call('canvas_overview', {})]), reply('ok')]);
    await runAgent({ userId: user.id, input: '¿Qué entregas tengo?', trigger: 'chat' }, p);
    const result = p.requests[1]!.messages.at(-1)!.content;
    expect(result).not.toMatch(/DEMO|Cálculo|curso/i);
    await prisma.connectorAccount.updateMany({ data: { permissions: { read: true, draft: true, action: false, ai: true } } });
    const p2 = new ScriptedProvider([reply('', [call('canvas_overview', {})]), reply('ok')]);
    await runAgent({ userId: user.id, input: '¿Qué entregas tengo?', trigger: 'chat' }, p2);
    expect(p2.requests[1]!.messages.at(-1)!.content).toMatch(/demo/i);
  });

  it('stops at the next step when the emergency STOP is pressed mid-run', async () => {
    const { user } = await createUser();
    const p = new ScriptedProvider([
      async () => {
        await emergencyStop(user.id);
        return reply('', [call('list_tasks', {})]);
      },
      reply('esto no debería ejecutarse'),
    ]);
    const r = await runAgent({ userId: user.id, input: 'revisa todo', trigger: 'chat' }, p);
    expect(r.run.status).toBe('paused');
    expect(p.requests).toHaveLength(1);
    // While stopped, new runs do not start at all.
    const p2 = new ScriptedProvider([reply('no')]);
    const r2 = await runAgent({ userId: user.id, input: 'hola', trigger: 'chat' }, p2);
    expect(r2.run.status).toBe('paused');
    expect(p2.requests).toHaveLength(0);
  });

  it('handles refusals, unknown tools and the iteration limit', async () => {
    const { user } = await createUser();
    const refused = await runAgent({ userId: user.id, input: 'x', trigger: 'chat' }, new ScriptedProvider([reply('', [], 'refusal')]));
    expect(refused.run.status).toBe('completed');
    expect(refused.output).toMatch(/rechazó/);

    const p = new ScriptedProvider([reply('', [call('send_email_now', { to: 'x' })]), reply('No puedo enviar correos.')]);
    await runAgent({ userId: user.id, input: 'manda un correo', trigger: 'chat' }, p);
    const t = p.requests[1]!.messages.at(-1)!;
    expect(t).toMatchObject({ role: 'tool', isError: true });
    expect(t.content).toMatch(/desconocida o no permitida/);

    const loop = new ScriptedProvider(Array.from({ length: 20 }, (_, i) => reply('', [call('list_tasks', {}, `c${i}`)])));
    const r = await runAgent({ userId: user.id, input: 'bucle', trigger: 'chat' }, loop);
    expect(r.run.iterations).toBe(8);
    expect(r.output).toMatch(/límite de pasos/);
  });

  it('delegates to specialists without allowing nested delegation', async () => {
    const { user } = await createUser();
    const p = new ScriptedProvider([
      reply('', [call('delegate_to_specialist', { specialist: 'writer', task: 'Redacta un aviso breve' })]),
      (req) => {
        expect(req.tools!.some((t) => t.name === 'delegate_to_specialist')).toBe(false);
        expect(req.system).toMatch(/Rol especializado/);
        return reply('Aviso: la reunión es el jueves.');
      },
      reply('Listo: el especialista redactó el aviso.'),
    ]);
    const r = await runAgent({ userId: user.id, input: 'escribe un aviso', trigger: 'chat' }, p);
    expect(r.run.status).toBe('completed');
    const child = await prisma.agentRun.findFirstOrThrow({ where: { parentRunId: r.run.id } });
    expect(child).toMatchObject({ specialist: 'writer', trigger: 'delegation', status: 'completed' });
    expect(p.requests[2]!.messages.at(-1)!.content).toContain('la reunión es el jueves');
  });

  it('requires explicit consent before using an external provider', async () => {
    const { user } = await createUser({ aiConsent: false });
    await prisma.aiProviderConfig.create({ data: { userId: user.id, kind: 'anthropic', label: 'Claude', model: 'claude-opus-5-5', external: true, isDefault: true } });
    const conv = await conversation(user.id);
    const r = await runAgent({ userId: user.id, input: 'hola', trigger: 'chat', conversationId: conv.id });
    expect(r.run.status).toBe('failed');
    expect(r.run.error).toMatch(/Autoriza el procesamiento/);
    const last = await prisma.message.findFirstOrThrow({ where: { conversationId: conv.id, role: 'assistant' } });
    expect(last.content).toMatch(/Privacidad/);
  });
});

describe('chat API (inline execution)', () => {
  it('creates a conversation, runs the agent and exposes messages and runs', async () => {
    const { user, auth } = await createUser();
    const prov = await app.inject({ method: 'POST', url: '/api/providers', headers: auth, payload: { kind: 'ollama', label: 'Local', model: 'qwen3' } });
    expect(prov.statusCode).toBe(200);
    expect(prov.json()).toMatchObject({ external: false, isDefault: true });
    setProviderOverride(() => new ScriptedProvider([reply('[Dado por ti] Tienes 0 tareas.')]));
    const conv = (await app.inject({ method: 'POST', url: '/api/conversations', headers: auth, payload: {} })).json();
    const sent = await app.inject({ method: 'POST', url: `/api/conversations/${conv.id}/messages`, headers: auth, payload: { content: '¿Qué tengo hoy?' } });
    expect(sent.statusCode).toBe(200);
    const { runId } = sent.json();
    let status = 'pending';
    for (let i = 0; i < 50 && ['pending', 'running'].includes(status); i++) {
      await new Promise((r) => setTimeout(r, 50));
      status = (await app.inject({ method: 'GET', url: `/api/runs/${runId}`, headers: auth })).json().run.status;
    }
    expect(status).toBe('completed');
    const detail = (await app.inject({ method: 'GET', url: `/api/conversations/${conv.id}`, headers: auth })).json();
    expect(detail.conversation.title).toBe('¿Qué tengo hoy?');
    expect(detail.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    expect(await prisma.agentRun.count({ where: { userId: user.id } })).toBe(1);
  });

  it('never returns provider API keys', async () => {
    const { auth } = await createUser();
    const res = await app.inject({ method: 'POST', url: '/api/providers', headers: auth, payload: { kind: 'anthropic', label: 'Claude', model: 'claude-opus-5-5', apiKey: 'sk-ant-should-never-leak-123' } });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('sk-ant-should-never-leak');
    expect(res.json()).toMatchObject({ hasApiKey: true, external: true });
    const list = await app.inject({ method: 'GET', url: '/api/providers', headers: auth });
    expect(list.body).not.toContain('should-never-leak');
    const stored = await prisma.aiProviderConfig.findFirstOrThrow({ where: { kind: 'anthropic' } });
    expect(stored.encryptedApiKey).not.toContain('should-never-leak');
  });
});

describe('run cancellation', () => {
  it('a cancel during a model call is not overwritten by completion', async () => {
    const { user, auth } = await createUser();
    let runId = '';
    const p = new ScriptedProvider([
      async () => {
        const res = await app.inject({ method: 'POST', url: `/api/runs/${runId}/cancel`, headers: auth });
        expect(res.json().ok).toBe(true);
        return reply('respuesta tardía');
      },
    ]);
    const { createPendingRun } = await import('../../src/agent/runner.ts');
    const pending = await createPendingRun({ userId: user.id, input: 'x', trigger: 'chat' });
    runId = pending.id;
    const r = await runAgent({ userId: user.id, input: 'x', trigger: 'chat', runId }, p);
    expect(r.run.status).toBe('paused');
    expect(r.run.error).toBe('Cancelado por la persona');
  });
});
