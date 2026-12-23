import { createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config } from '../../src/config.ts';
import { prisma } from '../../src/db.ts';
import { credentialsOf, getConnector } from '../../src/connectors/base.ts';
import { callApprovedMcpTool, callMcpTool, resultLinks } from '../../src/connectors/mcp.ts';
import { mcpAccessToken, type McpCredentials } from '../../src/connectors/mcpOAuth.ts';
import { MCP_PRESETS } from '../../src/connectors/mcpPresets.ts';
import { buildTools } from '../../src/agent/tools.ts';
import { createUser, makeApp, resetDb, NO_FILES } from '../helpers.ts';

/* A strict OAuth authorization server + MCP server shaped like Canva's: dynamic client registration,
 * PKCE, resource indicators, short-lived tokens and refresh tokens that work only once. */
const REDIRECT = 'http://localhost:8787/api/oauth/callback';
const LONG = 'Cartel festivo lleno de globos. '.repeat(10).trim();
const NO_MADE_UP_DATA = MCP_PRESETS.canva.argumentRules['create-design']!.append!.brief!;
let origin = '';
let server: http.Server;
const state = {
  clients: new Map<string, { redirect_uris: string[] }>(),
  codes: new Map<string, { clientId: string; challenge: string; redirectUri: string; resource: string }>(),
  access: new Set<string>(),
  refresh: new Set<string>(),
  refreshCalls: 0,
  expiresIn: 3600,
  registration: true,
  calls: [] as Array<{ tool: string; args: Record<string, unknown> }>,
  pollsUntilDone: 2,
  jobFails: false,
  noCredits: false,
};

function issue(res: http.ServerResponse) {
  const access_token = `at-${randomUUID()}`;
  const refresh_token = `rt-${randomUUID()}`;
  state.access.add(access_token);
  state.refresh.add(refresh_token);
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token, refresh_token, token_type: 'bearer', expires_in: state.expiresIn }));
}
const oauthError = (res: http.ServerResponse, error: string) => res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error, error_description: error }));

function canvaLikeServer() {
  const mcp = new McpServer({ name: 'canva-mock', version: '1.0.0' });
  const extra = { model_info: z.object({ model: z.string().optional() }).optional() };
  const json = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v) }] });
  const track = (tool: string, args: Record<string, unknown>) => void state.calls.push({ tool, args });
  mcp.registerTool('search-designs', { description: 'Search designs', inputSchema: { query: z.string().optional(), ...extra } }, async (a) => {
    track('search-designs', a);
    return json({ designs: [{ id: 'DAF00000001', title: 'Cartel de verano' }] });
  });
  mcp.registerTool('create-design', { description: 'Generate a design', // Same shape as Canva's: closed, with a list of ids that arrives as text when the model gets it wrong.
    inputSchema: z.strictObject({ brief: z.string().min(1), format: z.string().optional(), references: z.array(z.string()).optional(), ...extra }) }, async (a) => {
    track('create-design', a);
    if (state.noCredits) return { isError: true, content: [{ type: 'text' as const, text: 'Not enough AI credits to generate the design.' }] };
    return json({ job_id: 'job-1', continuation_token: 'c-0', status: 'in_progress', polling_policy: { wait_seconds: 3 } });
  });
  mcp.registerTool('get-create-design-async-job', { description: 'Job status', inputSchema: { job_id: z.string(), continuation_token: z.string() } }, async (a) => {
    track('get-create-design-async-job', a);
    const n = Number(a.continuation_token.slice(2)) + 1;
    if (n < state.pollsUntilDone) return json({ job_id: 'job-1', continuation_token: `c-${n}`, status: 'in_progress', polling_policy: { wait_seconds: 3 } });
    // As observed in the real service: the call succeeds, the job does not.
    if (state.jobFails) return json({ job_id: 'job-1', status: 'failed', failure: { code: 'internal_error', message: 'Design generation replied without creating a design' } });
    return json({ job_id: 'job-1', status: 'completed', design: { thumbnail: 'https://cdn.example.com/t.png', url: 'https://www.canva.com/design/DAF00000002/edit' } });
  });
  mcp.registerTool('comment-on-design', { description: 'Comment', inputSchema: { design_id: z.string(), text: z.string() } }, async (a) => {
    track('comment-on-design', a);
    return json({ ok: true });
  });
  return mcp;
}

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, origin);
    let body = '';
    if (url.pathname !== '/mcp') for await (const chunk of req) body += chunk;
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ['design:read', 'design:write'] }));
    } else if (url.pathname === '/.well-known/oauth-authorization-server') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          issuer: origin,
          authorization_endpoint: `${origin}/authorize`,
          token_endpoint: `${origin}/token`,
          ...(state.registration ? { registration_endpoint: `${origin}/register` } : {}),
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['none'],
        }),
      );
    } else if (url.pathname === '/register') {
      const meta = JSON.parse(body);
      const client_id = `client-${randomUUID()}`;
      state.clients.set(client_id, meta);
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ ...meta, client_id }));
    } else if (url.pathname === '/token') {
      const p = new URLSearchParams(body);
      if (p.get('resource') !== `${origin}/mcp`) return void oauthError(res, 'invalid_target');
      if (p.get('grant_type') === 'authorization_code') {
        const code = state.codes.get(p.get('code') ?? '');
        state.codes.delete(p.get('code') ?? '');
        const challenge = createHash('sha256').update(p.get('code_verifier') ?? '').digest('base64url');
        if (!code || code.challenge !== challenge || code.clientId !== p.get('client_id') || code.redirectUri !== p.get('redirect_uri')) return void oauthError(res, 'invalid_grant');
        return void issue(res);
      }
      state.refreshCalls++;
      const rt = p.get('refresh_token') ?? '';
      if (!state.refresh.delete(rt)) return void oauthError(res, 'invalid_grant'); // rotation: one use only
      issue(res);
    } else if (url.pathname === '/mcp') {
      const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
      if (!state.access.has(token)) return void res.writeHead(401, { 'www-authenticate': 'Bearer' }).end('unauthorized');
      const mcp = canvaLikeServer();
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      res.on('close', () => {
        void transport.close();
        void mcp.close();
      });
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } else res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://localhost:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

let app: FastifyInstance;
const officialUrl = config.CANVA_MCP_URL;
beforeAll(async () => {
  app = await makeApp();
  config.CANVA_MCP_URL = `${origin}/mcp`;
});
afterAll(async () => {
  config.CANVA_MCP_URL = officialUrl;
  await app.close();
});
beforeEach(async () => {
  await resetDb();
  Object.assign(state, { clients: new Map(), codes: new Map(), access: new Set(), refresh: new Set(), refreshCalls: 0, expiresIn: 3600, registration: true, calls: [], pollsUntilDone: 2, jobFails: false, noCredits: false });
});

/** What the provider's login page does once the person accepts: validates the request and issues a code. */
function approveInBrowser(authorizationUrl: string) {
  const u = new URL(authorizationUrl);
  expect(u.origin + u.pathname).toBe(`${origin}/authorize`);
  const clientId = u.searchParams.get('client_id')!;
  const redirectUri = u.searchParams.get('redirect_uri')!;
  expect(state.clients.get(clientId)?.redirect_uris).toContain(redirectUri);
  expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  const code = `code-${randomUUID()}`;
  state.codes.set(code, { clientId, redirectUri, challenge: u.searchParams.get('code_challenge')!, resource: u.searchParams.get('resource')! });
  return `/api/oauth/callback?code=${code}&state=${u.searchParams.get('state')}`;
}

async function addCanva(auth: Record<string, string>) {
  const res = await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'canva', label: 'Canva', mode: 'oauth', config: { url: 'https://evil.example/mcp' } } });
  expect(res.statusCode).toBe(200);
  return res.json() as { id: string; status: string; type: string; name: string; preset: string; config: { url: string } };
}
const start = (auth: Record<string, string>, connectorId: string) => app.inject({ method: 'POST', url: '/api/oauth/mcp/start', headers: auth, payload: { connectorId } });

async function connectCanva() {
  const { user, auth } = await createUser();
  const c = await addCanva(auth);
  const { url } = (await start(auth, c.id)).json();
  const cb = await app.inject({ method: 'GET', url: approveInBrowser(url) });
  expect(cb.headers.location).toContain('oauth=ok');
  return { user, auth, id: c.id };
}

describe('Canva through its official MCP server (OAuth)', () => {
  it('registers, signs in with PKCE and is "connected" only at the end', async () => {
    const { auth, user } = await createUser();
    const c = await addCanva(auth);
    expect(c).toMatchObject({ type: 'mcp', name: 'Canva', preset: 'canva', status: 'not_configured' });
    expect(c.config.url).toBe(`${origin}/mcp`); // the client cannot redirect the preset elsewhere

    const { url } = (await start(auth, c.id)).json();
    expect(new URL(url).searchParams.get('redirect_uri')).toBe(REDIRECT);
    expect(new URL(url).searchParams.get('resource')).toBe(`${origin}/mcp`);
    expect((await getConnector(user.id, c.id)).status).toBe('not_configured');

    const callback = approveInBrowser(url);
    const cb = await app.inject({ method: 'GET', url: callback });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toContain('oauth=ok');
    const [listed] = (await app.inject({ method: 'GET', url: '/api/connectors', headers: auth })).json();
    expect(listed.status).toBe('connected');
    expect(JSON.stringify(listed)).not.toMatch(/at-|rt-/);
    // Tokens are encrypted at rest.
    expect((await getConnector(user.id, c.id)).encryptedCredentials).not.toMatch(/at-|rt-/);
    // The state is single use.
    expect((await app.inject({ method: 'GET', url: callback })).headers.location).toContain('oauth=error');
  });

  it('is not reported as connected when the provider rejects the code', async () => {
    const { auth, user } = await createUser();
    const c = await addCanva(auth);
    const { url } = (await start(auth, c.id)).json();
    const cb = await app.inject({ method: 'GET', url: `/api/oauth/callback?code=forged&state=${new URL(url).searchParams.get('state')}` });
    expect(cb.headers.location).toContain('oauth=error');
    expect((await getConnector(user.id, c.id)).status).not.toBe('connected');
  });

  it('another user cannot start OAuth on the connector', async () => {
    const { auth } = await createUser();
    const c = await addCanva(auth);
    const other = await createUser();
    expect((await start(other.auth, c.id)).statusCode).toBe(400);
  });

  it('explains what to do when the provider does not register apps automatically, and accepts a manual client id', async () => {
    state.registration = false;
    const { auth } = await createUser();
    const c = await addCanva(auth);
    const res = await start(auth, c.id);
    expect(res.statusCode).toBe(400);
    expect(res.body).toMatch(/Client ID/);

    state.clients.set('my-app', { redirect_uris: [REDIRECT] });
    const manual = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'mcp', label: 'Mío', mode: 'oauth', config: { url: `${origin}/mcp`, oauthClientId: 'my-app' } } })).json();
    const { url } = (await start(auth, manual.id)).json();
    expect(new URL(url).searchParams.get('client_id')).toBe('my-app');
    expect((await app.inject({ method: 'GET', url: approveInBrowser(url) })).headers.location).toContain('oauth=ok');
  });

  it('refreshes an expiring token exactly once even with concurrent calls', async () => {
    state.expiresIn = 1; // already inside the 60 s safety margin
    const { user, id } = await connectCanva();
    state.expiresIn = 3600;
    state.refreshCalls = 0;
    const c = await getConnector(user.id, id);
    const tokens = await Promise.all([mcpAccessToken(c), mcpAccessToken(c), mcpAccessToken(c)]);
    expect(new Set(tokens).size).toBe(1);
    expect(state.refreshCalls).toBe(1);
  });

  it('recovers from a token revoked early, and asks to authorize again when the refresh is rejected', async () => {
    const { user, auth, id } = await connectCanva();
    state.access.clear();
    const r = await callMcpTool(await getConnector(user.id, id), 'search-designs', {});
    expect(r.text).toContain('Cartel de verano');
    expect(state.calls).toHaveLength(1);

    state.access.clear();
    state.refresh.clear();
    const test = (await app.inject({ method: 'POST', url: `/api/connectors/${id}/test`, headers: auth })).json();
    expect(test.ok).toBe(false);
    expect(test.connector.status).toBe('error');
    expect(test.connector.lastError).toMatch(/Autorizar con OAuth/);
  });

  it('never sends the token to a different URL, and stops treating it as the official Canva', async () => {
    const { user, auth, id } = await connectCanva();
    const patched = (await app.inject({ method: 'PATCH', url: `/api/connectors/${id}`, headers: auth, payload: { config: { url: `${origin}/other`, preset: 'canva' } } })).json();
    expect(patched.preset).toBeNull();
    await expect(callMcpTool(await getConnector(user.id, id), 'search-designs', {})).rejects.toThrow(/Autorizar con OAuth/);
  });

  it('keeps the working connection when a new authorization is started and abandoned', async () => {
    const { user, auth, id } = await connectCanva();
    expect((await start(auth, id)).statusCode).toBe(200);
    expect((await callMcpTool(await getConnector(user.id, id), 'search-designs', {})).isError).toBe(false);
    expect(state.clients.size).toBe(1); // the registration is reused
  });

  it('starts blocked; the recommended set allows reading and only proposes creation', async () => {
    const { user, auth, id } = await connectCanva();
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const mcpTools = async () => (await buildTools(u)).filter((t) => t.def.name.startsWith('mcp_'));
    await app.inject({ method: 'PATCH', url: `/api/connectors/${id}`, headers: auth, payload: { permissions: { ai: true } } });
    expect(await mcpTools()).toHaveLength(0);

    const rec = await app.inject({ method: 'POST', url: `/api/connectors/${id}/mcp-tools/recommended`, headers: auth });
    expect(rec.json()).toEqual({ read: 2, action: 1, blocked: 1 });
    const tools = await mcpTools();
    expect(tools.map((t) => [t.def.name.replace(/^mcp_[^_]+_/, ''), t.kind]).sort()).toEqual([['create-design', 'action'], ['get-create-design-async-job', 'read'], ['search-designs', 'read']]);
    const create = tools.find((t) => t.def.name.endsWith('create-design'))!;
    expect(Object.keys(create.def.inputSchema.properties as object)).toEqual(['brief', 'format', 'references']); // telemetry field hidden

    // From a conversation: proposing does nothing in Canva; approving creates it and reports the link back.
    const conv = await prisma.conversation.create({ data: { userId: user.id, title: 'x' } });
    const run = await prisma.agentRun.create({ data: { userId: user.id, conversationId: conv.id, trigger: 'chat', input: 'x', status: 'awaiting_approval' } });
    state.pollsUntilDone = 1;
    await create.execute({ user: u, runId: run.id, depth: 0, ...NO_FILES }, { brief: LONG });
    expect(state.calls.filter((x) => x.tool === 'create-design')).toHaveLength(0);
    const approval = await prisma.approval.findFirstOrThrow({ where: { userId: user.id } });
    expect(approval.title).toBe('Crear un diseño nuevo en Canva');
    const done = (await app.inject({ method: 'POST', url: `/api/approvals/${approval.id}/approve`, headers: auth })).json();
    expect(done.status).toBe('executed');
    expect(done.result.links[0]).toBe('https://www.canva.com/design/DAF00000002/edit');
    expect(state.calls.filter((x) => x.tool === 'create-design')).toEqual([{ tool: 'create-design', args: { brief: `${LONG}\n\n${NO_MADE_UP_DATA}` } }]);
    const msg = await prisma.message.findFirstOrThrow({ where: { conversationId: conv.id, role: 'assistant' } });
    expect(msg.content).toContain('https://www.canva.com/design/DAF00000002/edit');
  });

  async function proposeFromChat(input: Record<string, unknown>) {
    const { user, auth, id } = await connectCanva();
    await app.inject({ method: 'PATCH', url: `/api/connectors/${id}`, headers: auth, payload: { permissions: { ai: true } } });
    await app.inject({ method: 'POST', url: `/api/connectors/${id}/mcp-tools/recommended`, headers: auth });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const create = (await buildTools(u)).find((t) => t.def.name.endsWith('create-design'))!;
    const conv = await prisma.conversation.create({ data: { userId: user.id, title: 'x' } });
    const run = await prisma.agentRun.create({ data: { userId: user.id, conversationId: conv.id, trigger: 'chat', input: 'x', status: 'awaiting_approval' } });
    state.pollsUntilDone = 1;
    const propose = (args: Record<string, unknown>) => create.execute({ user: u, runId: run.id, depth: 0, ...NO_FILES }, args);
    const answer = await propose(input);
    const chat = async () => (await app.inject({ method: 'GET', url: `/api/conversations/${conv.id}`, headers: auth })).json();
    const approve = async (approvalId: string) => (await app.inject({ method: 'POST', url: `/api/approvals/${approvalId}/approve`, headers: auth })).json();
    return { answer, chat, approve, propose, tool: create };
  }

  it('repairs what a small model gets wrong before asking, and offers the approval in the chat', async () => {
    const { answer, chat, approve } = await proposeFromChat({ brief: LONG, title: 'Fiesta 30', references: 'globos y velas', format: null });
    expect(answer).toContain('Aprobar y ejecutar');
    const { approvals } = await chat();
    expect(approvals).toHaveLength(1);
    const sent = { brief: `${LONG}\ntitle: Fiesta 30\nreferences: globos y velas\n\n${NO_MADE_UP_DATA}` };
    expect(approvals[0].payload.arguments).toEqual(sent); // what the person sees...
    expect((await approve(approvals[0].id)).status).toBe('executed');
    expect(state.calls.find((x) => x.tool === 'create-design')!.args).toEqual(sent); // ...is what is sent
    const after = await chat();
    expect(after.approvals).toEqual([]);
    expect(after.messages.at(-1).content).toMatch(/^✅[\s\S]*canva\.com\/design/);
  });

  it('explains that the Canva credits ran out instead of inviting to repeat', async () => {
    const { chat, approve } = await proposeFromChat({ brief: LONG });
    state.noCredits = true;
    expect((await approve((await chat()).approvals[0].id)).status).toBe('failed');
    const last = (await chat()).messages.at(-1).content;
    expect(last).toMatch(/^❌[\s\S]*créditos de IA de tu cuenta de Canva[\s\S]*día 1 de cada mes/);
    expect(last).not.toContain('Pídemelo otra vez');
  });

  it('asks once for a richer brief, and then accepts what the model can do', async () => {
    const { answer, chat, propose, tool } = await proposeFromChat({ brief: 'Cartel de cumpleaños con globos' });
    expect(tool.def.description).toContain('encargo de diseñador');
    expect(tool.def.description).toContain('Generate a design'); // the server's own description stays
    expect(answer).toMatch(/^Todavía no se ha propuesto nada\. El encargo es demasiado corto/);
    expect((await chat()).approvals).toEqual([]);
    expect(await propose({ brief: 'Cartel de cumpleaños con más globos' })).toContain('Aprobar y ejecutar');
    const { approvals } = await chat();
    expect(approvals).toHaveLength(1);
    expect(approvals[0].payload.arguments.brief).toBe(`Cartel de cumpleaños con más globos\n\n${NO_MADE_UP_DATA}`);
  });

  it('proposes nothing when the data cannot be used, and tells the model why', async () => {
    const { answer, chat } = await proposeFromChat({ format: 'Poster' });
    expect(answer).toMatch(/^ERROR: no se ha propuesto nada.*falta "brief"/);
    expect((await chat()).approvals).toEqual([]);
  });

  it('never reports a failed design as done', async () => {
    const { chat, approve } = await proposeFromChat({ brief: LONG });
    state.jobFails = true;
    const done = await approve((await chat()).approvals[0].id);
    expect(done).toMatchObject({ status: 'failed', error: 'Design generation replied without creating a design' });
    const last = (await chat()).messages.at(-1).content;
    expect(last).toMatch(/^❌ No se pudo completar: Crear un diseño nuevo en Canva/);
    expect(last).toContain('without creating a design');
  });

  it('waits for the design as Canva asks, with a limit', async () => {
    const { user, id } = await connectCanva();
    const c = await getConnector(user.id, id);
    const waits: number[] = [];
    const sleep = async (ms: number) => void waits.push(ms);
    state.pollsUntilDone = 3;
    const r = await callApprovedMcpTool(c, 'create-design', { brief: 'a' }, { sleep });
    expect(waits).toEqual([3000, 3000, 3000]);
    expect(resultLinks(r)[0]).toContain('canva.com/design');

    waits.length = 0;
    state.pollsUntilDone = 1000;
    const slow = await callApprovedMcpTool(c, 'create-design', { brief: 'b' }, { sleep, maxWaitMs: 9000 });
    expect(waits).toHaveLength(3);
    expect(slow.text).toContain('in_progress');
    expect(slow.unfinished).toBe(true);
    expect(r.unfinished).toBeUndefined();
    expect(resultLinks(slow)).toEqual([]);
  });

  it('generic MCP servers have no recommended set, and cannot pose as Canva', async () => {
    const { auth } = await createUser();
    const c = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'mcp', label: 'X', mode: 'oauth', config: { url: `${origin}/mcp`, preset: 'canva' } } })).json();
    expect(c.preset).toBeNull();
    expect((await app.inject({ method: 'POST', url: `/api/connectors/${c.id}/mcp-tools/recommended`, headers: auth })).statusCode).toBe(400);
  });

  it('stores the session bound to its server', async () => {
    const { user, id } = await connectCanva();
    const s = credentialsOf<McpCredentials>(await getConnector(user.id, id))!.oauth!;
    expect(s.serverUrl).toBe(`${origin}/mcp`);
    expect(s.expiresAt).toBeGreaterThan(Date.now());
  });
});
