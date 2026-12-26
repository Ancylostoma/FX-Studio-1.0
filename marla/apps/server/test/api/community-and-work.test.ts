import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../../src/db.ts';
import { setProviderOverride } from '../../src/ai/index.ts';
import type { AiProvider } from '../../src/ai/types.ts';
import { createUser, makeApp, resetDb } from '../helpers.ts';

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

function multipart(fields: Record<string, string>, file: { name: string; content: string; type?: string }) {
  const boundary = '----marlatest';
  let body = '';
  for (const [k, v] of Object.entries(fields)) body += `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
  body += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type ?? 'text/plain'}\r\n\r\n${file.content}\r\n--${boundary}--\r\n`;
  return { payload: body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

const fixedProvider = (text: string): AiProvider => ({
  kind: 'scripted', model: 's', external: false,
  chat: async () => ({ text, toolCalls: [], stopReason: 'end', usage: { inputTokens: 1, outputTokens: 1 }, model: 's' }),
});

describe('Facebook Community Manager (honest modes)', () => {
  it('never marks groups as officially connected', async () => {
    const { auth } = await createUser();
    const caps = (await app.inject({ method: 'GET', url: '/api/facebook/capabilities', headers: auth })).json();
    expect(caps.groups.official.available).toBe(false);
    const bad = await app.inject({ method: 'POST', url: '/api/facebook/groups', headers: auth, payload: { name: 'X', url: 'https://example.com/groups/1' } });
    expect(bad.statusCode).toBe(400);
    const g = (await app.inject({ method: 'POST', url: '/api/facebook/groups', headers: auth, payload: { name: 'Vecinos', url: 'https://www.facebook.com/groups/vecinos' } })).json();
    expect(g.mode).toBe('assisted');
    const official = await app.inject({ method: 'PATCH', url: `/api/facebook/groups/${g.id}`, headers: auth, payload: { mode: 'official' } });
    expect(official.statusCode).toBe(400);
    // The same group written another way is not a second one.
    expect((await app.inject({ method: 'POST', url: '/api/facebook/groups', headers: auth, payload: { name: 'Vecinos', url: 'https://m.facebook.com/groups/vecinos/' } })).json().id).toBe(g.id);
    const list = (await app.inject({ method: 'GET', url: '/api/facebook/groups', headers: auth })).json();
    expect(list[0].capabilities.official.status).toBe('not_supported');
  });

  it('analyzes assisted and imported content, deduplicates and finds repeats', async () => {
    const { auth } = await createUser();
    const g = (await app.inject({ method: 'POST', url: '/api/facebook/groups', headers: auth, payload: { name: 'Vecinos', url: 'https://facebook.com/groups/vecinos' } })).json();
    const added = await app.inject({
      method: 'POST', url: `/api/facebook/groups/${g.id}/items`, headers: auth,
      payload: { items: [{ content: '¿Cuál es el horario de la biblioteca central?', author: 'Ana' }, { content: 'Perdí mi perro cerca del parque, es urgente', author: 'Luis' }] },
    });
    expect(added.json()).toMatchObject({ created: 2, duplicates: 0 });

    // JSON import requires the explicit authorization flag.
    const noAuth = await app.inject({ method: 'POST', url: `/api/facebook/groups/${g.id}/import`, headers: auth, payload: { filename: 'x.txt', text: 'Hola' } });
    expect(noAuth.statusCode).toBe(400);
    // Multipart import also requires it.
    const mpNoAuth = multipart({}, { name: 'g.csv', content: 'autor,contenido\nEva,Hola' });
    expect((await app.inject({ method: 'POST', url: `/api/facebook/groups/${g.id}/import`, headers: { ...auth, ...mpNoAuth.headers }, payload: mpNoAuth.payload })).statusCode).toBe(400);
    const mp = multipart({ authorized: 'true' }, { name: 'g.csv', content: 'autor,contenido\nEva,"Horario biblioteca central, ¿cuál es?"\nAna,¿Cuál es el horario de la biblioteca central?\n' });
    const imp = await app.inject({ method: 'POST', url: `/api/facebook/groups/${g.id}/import`, headers: { ...auth, ...mp.headers }, payload: mp.payload });
    expect(imp.json()).toMatchObject({ created: 1, duplicates: 1, parsed: 2 });

    const unanswered = (await app.inject({ method: 'GET', url: `/api/facebook/groups/${g.id}/items?filter=unanswered`, headers: auth })).json();
    expect(unanswered).toHaveLength(2);
    expect(unanswered.some((i: { repeatOf: string | null }) => i.repeatOf)).toBe(true);
    const urgent = (await app.inject({ method: 'GET', url: `/api/facebook/groups/${g.id}/items?filter=urgent`, headers: auth })).json();
    expect(urgent).toHaveLength(1);
    expect(urgent[0].author).toBe('Luis');
    expect(await prisma.auditLog.count({ where: { action: 'facebook.import' } })).toBe(1);
  });

  it('prepares the answers to join a group from what the person said, and never says it joined', async () => {
    const { user, auth } = await createUser({ aiConsent: true });
    await prisma.aiProviderConfig.create({ data: { userId: user.id, kind: 'ollama', label: 'Local', model: 's', external: false, isDefault: true } });
    let prompt = '';
    setProviderOverride(() => ({
      kind: 'scripted', model: 's', external: false,
      async chat(req) {
        prompt = JSON.stringify([req.system, req.messages]);
        return { text: '{"answers":[{"question":"¿Dónde vives?","answer":"Vivo en Playa."},{"question":"¿Quién te invitó?","answer":"[completar]"}]}', toolCalls: [], stopReason: 'end', usage: { inputTokens: 1, outputTokens: 1 }, model: 's' };
      },
    }));
    const url = '/api/facebook/groups';
    const g = (await app.inject({ method: 'POST', url, headers: auth, payload: { name: 'Ventas', url: 'https://www.facebook.com/groups/ventas', membership: 'to_join' } })).json();
    expect(g.membership).toBe('to_join');
    const r = await app.inject({ method: 'POST', url: `${url}/${g.id}/join-answers`, headers: auth, payload: { questions: '¿Dónde vives? ¿Quién te invitó?', about: 'Vivo en Playa' } });
    setProviderOverride(null);
    expect(r.json().answers).toEqual([{ question: '¿Dónde vives?', answer: 'Vivo en Playa.' }, { question: '¿Quién te invitó?', answer: '[completar]' }]);
    expect(prompt).toContain('Vivo en Playa');
    expect(prompt).toContain('no lo inventes');
    // Only the person knows whether they were accepted.
    expect((await prisma.facebookGroup.findUniqueOrThrow({ where: { id: g.id } })).membership).toBe('to_join');
    await app.inject({ method: 'PATCH', url: `${url}/${g.id}`, headers: auth, payload: { membership: 'member' } });
    expect((await prisma.facebookGroup.findUniqueOrThrow({ where: { id: g.id } })).membership).toBe('member');
  });

  it('AI reply drafts are saved for manual publishing; marking published answers the item', async () => {
    const { auth } = await createUser();
    await app.inject({ method: 'POST', url: '/api/providers', headers: auth, payload: { kind: 'ollama', label: 'Local', model: 'qwen3' } });
    setProviderOverride(() => fixedProvider('{"drafts":[{"style":"amable","text":"¡Hola! Abre de 9 a 18."},{"style":"breve","text":"9 a 18 h."}]}'));
    const g = (await app.inject({ method: 'POST', url: '/api/facebook/groups', headers: auth, payload: { name: 'Vecinos', url: 'https://facebook.com/groups/v' } })).json();
    await app.inject({ method: 'POST', url: `/api/facebook/groups/${g.id}/items`, headers: auth, payload: { items: [{ content: '¿A qué hora abre la biblioteca?' }] } });
    const item = (await app.inject({ method: 'GET', url: `/api/facebook/groups/${g.id}/items`, headers: auth })).json()[0];
    const drafts = (await app.inject({ method: 'POST', url: `/api/facebook/items/${item.id}/reply-drafts`, headers: auth, payload: {} })).json();
    expect(drafts.map((d: { tone: string }) => d.tone)).toEqual(['amable', 'breve']);
    expect(drafts[0].status).toBe('draft');
    // Groups cannot be published via API: requesting approval for a non-Pages connector fails.
    const c = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'canvas', label: 'Demo', mode: 'demo' } })).json();
    const req = await app.inject({ method: 'POST', url: `/api/drafts/${drafts[0].id}/request-approval`, headers: auth, payload: { connectorId: c.id, pageId: 'x' } });
    expect(req.statusCode).toBe(400);
    const done = await app.inject({ method: 'POST', url: `/api/drafts/${drafts[0].id}/mark-published`, headers: auth, payload: {} });
    expect(done.statusCode).toBe(200);
    expect((await prisma.facebookItem.findUniqueOrThrow({ where: { id: item.id } })).answered).toBe(true);
    expect((await prisma.draft.findUniqueOrThrow({ where: { id: drafts[0].id } })).status).toBe('published_manually');
  });

  it('group summary works without AI (deterministic stats) and reports AI errors honestly', async () => {
    const { auth } = await createUser();
    const g = (await app.inject({ method: 'POST', url: '/api/facebook/groups', headers: auth, payload: { name: 'V', url: 'https://facebook.com/groups/v' } })).json();
    await app.inject({ method: 'POST', url: `/api/facebook/groups/${g.id}/items`, headers: auth, payload: { items: [{ content: '¿Alguien conoce un electricista?' }, { content: 'Vendo sofá $100' }] } });
    const s = (await app.inject({ method: 'POST', url: `/api/facebook/groups/${g.id}/summary`, headers: auth })).json();
    expect(s.stats).toMatchObject({ total: 2, questions: 1, unanswered: 1 });
    expect(s.aiSummary).toBeNull();
    expect(s.aiError).toMatch(/proveedor/i);
  });
});

describe('tasks, schedules, documents, dashboard and briefing', () => {
  it('validates schedules and supports pause/resume/run-now without duplicates', async () => {
    const { auth } = await createUser();
    const badCron = await app.inject({ method: 'POST', url: '/api/schedules', headers: auth, payload: { name: 'X', kind: 'daily_briefing', cron: 'cada día' } });
    expect(badCron.statusCode).toBe(400);
    const s = (await app.inject({ method: 'POST', url: '/api/schedules', headers: auth, payload: { name: 'Mañana', kind: 'daily_briefing', cron: '0 8 * * 1-5', timezone: 'America/Bogota' } })).json();
    expect(s.description).toBe('Lunes a viernes a las 08:00');
    expect(new Date(s.nextRunAt).getUTCHours()).toBe(13); // 08:00 Bogotá = 13:00Z
    expect((await app.inject({ method: 'POST', url: `/api/schedules/${s.id}/pause`, headers: auth })).statusCode).toBe(200);
    expect((await prisma.schedule.findUniqueOrThrow({ where: { id: s.id } })).paused).toBe(true);
    await app.inject({ method: 'POST', url: `/api/schedules/${s.id}/resume`, headers: auth });
    const r1 = await app.inject({ method: 'POST', url: `/api/schedules/${s.id}/run`, headers: auth });
    expect(r1.statusCode).toBe(200);
    const runs = (await app.inject({ method: 'GET', url: `/api/job-runs?scheduleId=${s.id}`, headers: auth })).json();
    expect(runs.length).toBeGreaterThanOrEqual(1);
  });

  it('uploads text documents and rejects unsupported formats', async () => {
    const { auth } = await createUser();
    const ok = multipart({}, { name: 'notas.md', content: '# Examen\nEl examen final es el 15 de enero.', type: 'text/markdown' });
    const res = await app.inject({ method: 'POST', url: '/api/documents', headers: { ...auth, ...ok.headers }, payload: ok.payload });
    expect(res.statusCode).toBe(200);
    expect(res.json().chars).toBeGreaterThan(10);
    const bad = multipart({}, { name: 'virus.exe', content: 'MZ', type: 'application/octet-stream' });
    expect((await app.inject({ method: 'POST', url: '/api/documents', headers: { ...auth, ...bad.headers }, payload: bad.payload })).statusCode).toBe(400);
  });

  it('dashboard and daily briefing work without any AI provider', async () => {
    const { user, auth } = await createUser({ seed: true });
    await prisma.task.create({ data: { userId: user.id, title: 'Pagar matrícula', priority: 'urgent', dueAt: new Date(Date.now() + 3600_000) } });
    const d = (await app.inject({ method: 'GET', url: '/api/dashboard', headers: auth })).json();
    expect(d.priorities[0].title).toBe('Pagar matrícula');
    expect(d.setup.hasProvider).toBe(false);
    expect(d.nextSchedule).not.toBeNull();
    const b = await app.inject({ method: 'POST', url: '/api/briefings/generate', headers: auth, payload: { kind: 'daily' } });
    expect(b.statusCode).toBe(200);
    expect(JSON.stringify(b.json())).toContain('Pagar matrícula');
  });

  it('tells the last things that Juanita did, each one once, and only to their owner', async () => {
    const { user, auth } = await createUser();
    const other = await createUser();
    const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const [talk, order] = await Promise.all(['Ideas de regalo', 'Revisa los grupos'].map((title) => prisma.conversation.create({ data: { userId: user.id, title } })));
    const run = { userId: user.id, trigger: 'chat', status: 'completed' as const, input: 'x' };
    await prisma.agentRun.create({ data: { ...run, conversationId: talk!.id, output: 'Antes', createdAt: at(9), finishedAt: at(9) } });
    await prisma.agentRun.create({ data: { ...run, conversationId: talk!.id, output: '## Tres ideas [Sugerencia]\n- Un libro', createdAt: at(3), finishedAt: at(3) } });
    await prisma.agentRun.create({ data: { ...run, conversationId: order!.id, output: 'Me pongo a ello', createdAt: at(2), finishedAt: at(2) } });
    await prisma.mission.create({ data: { userId: user.id, conversationId: order!.id, goal: 'Revisa los grupos', title: 'Revisar los grupos', status: 'completed', result: 'Hay **dos** comentarios nuevos' } });
    await prisma.publication.create({ data: { userId: user.id, text: 'Vendo una bicicleta', destinationType: 'facebook_group', destinationName: 'Ventas', status: 'published', updatedAt: at(5) } });
    const recent = async (headers: object) => (await app.inject({ method: 'GET', url: '/api/dashboard', headers: headers as Record<string, string> })).json().recent;
    const list = await recent(auth);
    expect(list.map((r: { title: string; detail: string }) => [r.title, r.detail])).toEqual([
      ['Revisar los grupos', 'Hay dos comentarios nuevos'], // and not its conversation as well
      ['Ideas de regalo', 'Tres ideas'],
      ['Vendo una bicicleta', 'Ventas'],
    ]);
    expect(list[1].link).toBe(`/assistant/${talk!.id}`);
    expect(await recent(other.auth)).toEqual([]);
  });

  it('exports and deletes the account with password + confirmation', async () => {
    const { user, auth } = await createUser();
    await prisma.task.create({ data: { userId: user.id, title: 'Mía' } });
    const exp = await app.inject({ method: 'GET', url: '/api/account/export', headers: auth });
    expect(exp.statusCode).toBe(200);
    expect(exp.body).toContain('Mía');
    expect(exp.body).not.toContain('passwordHash');
    const wrong = await app.inject({ method: 'POST', url: '/api/account/delete', headers: auth, payload: { password: 'x', confirm: 'ELIMINAR' } });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/api/account/delete', headers: auth, payload: { password: 'contraseña-segura-1', confirm: 'ELIMINAR' } });
    expect(ok.statusCode).toBe(200);
    expect(await prisma.user.count({ where: { id: user.id } })).toBe(0);
    expect(await prisma.task.count({ where: { userId: user.id } })).toBe(0);
  });

  it('isolates users from each other', async () => {
    const a = await createUser();
    const b = await createUser();
    const t = (await app.inject({ method: 'POST', url: '/api/tasks', headers: a.auth, payload: { title: 'Privada' } })).json();
    expect((await app.inject({ method: 'PATCH', url: `/api/tasks/${t.id}`, headers: b.auth, payload: { title: 'hack' } })).statusCode).toBe(404);
    const list = (await app.inject({ method: 'GET', url: '/api/tasks', headers: b.auth })).json();
    expect(JSON.stringify(list)).not.toContain('Privada');
  });

  it('health endpoint checks the database', async () => {
    const h = (await app.inject({ method: 'GET', url: '/api/health' })).json();
    expect(h).toMatchObject({ ok: true, checks: { database: 'ok' } });
  });
});

describe('realtime stream CORS', () => {
  it('does not reflect arbitrary origins on the SSE endpoint', async () => {
    const { user } = await createUser();
    const { createSession } = await import('../../src/http/auth.ts');
    const { token } = await createSession(null, user.id, 'bearer');
    const srv = await app.listen({ port: 0, host: '127.0.0.1' });
    const ctrl = new AbortController();
    const res = await fetch(`${srv}/api/events`, { headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example' }, signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    ctrl.abort();
    const ok = new AbortController();
    const res2 = await fetch(`${srv}/api/events`, { headers: { authorization: `Bearer ${token}`, origin: 'http://localhost:5173' }, signal: ok.signal });
    expect(res2.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    ok.abort();
  });
});
