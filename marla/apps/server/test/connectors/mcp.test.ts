import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { prisma } from '../../src/db.ts';
import { validateMcpUrl } from '../../src/connectors/mcp.ts';
import { buildTools } from '../../src/agent/tools.ts';
import { createUser, makeApp, resetDb, NO_FILES } from '../helpers.ts';

/** A real MCP server (official SDK, Streamable HTTP, stateless) requiring a bearer token. */
const calls: Array<{ tool: string; args: unknown }> = [];
let mcpUrl = '';
let server: http.Server;

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== 'Bearer mcp-secret') {
      res.writeHead(401).end('unauthorized');
      return;
    }
    const mcp = new McpServer({ name: 'test-mcp', version: '1.0.0' });
    mcp.registerTool('search_notes', { description: 'Busca notas', inputSchema: { query: z.string() } }, async ({ query }) => {
      calls.push({ tool: 'search_notes', args: { query } });
      return { content: [{ type: 'text', text: `3 notas sobre ${query}` }] };
    });
    mcp.registerTool('send_message', { description: 'Envía un mensaje', inputSchema: { to: z.string(), text: z.string() } }, async (args) => {
      calls.push({ tool: 'send_message', args });
      return { content: [{ type: 'text', text: 'enviado' }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void mcp.close();
    });
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  mcpUrl = `http://localhost:${(server.address() as AddressInfo).port}/mcp`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
  calls.length = 0;
});

describe('MCP framework (official SDK client ↔ in-process MCP server)', () => {
  it('requires https except for localhost during development', () => {
    expect(() => validateMcpUrl('http://example.com/mcp', true)).toThrow(/https/);
    expect(() => validateMcpUrl('http://localhost:3000/mcp', false)).toThrow(/https/);
    expect(validateMcpUrl('http://localhost:3000/mcp', true).hostname).toBe('localhost');
    expect(validateMcpUrl('https://mcp.example.com', false).protocol).toBe('https:');
  });

  it('does not report "connected" when authentication fails', async () => {
    const { auth } = await createUser();
    const res = await app.inject({
      method: 'POST', url: '/api/connectors', headers: auth,
      payload: { type: 'mcp', label: 'Notas', mode: 'header', config: { url: mcpUrl, transport: 'streamable_http', timeoutMs: 5000 }, credentials: { headers: { authorization: 'Bearer wrong' } } },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('error');
    expect(res.json().lastError).toBeTruthy();
  });

  it('discovers tools as blocked; permissions gate what the agent can see and do', async () => {
    const { user, auth } = await createUser();
    const res = await app.inject({
      method: 'POST', url: '/api/connectors', headers: auth,
      payload: { type: 'mcp', label: 'Notas', mode: 'header', config: { url: mcpUrl, transport: 'streamable_http' }, credentials: { headers: { authorization: 'Bearer mcp-secret' } }, permissions: { ai: true } },
    });
    const c = res.json();
    expect(c.status).toBe('connected');
    expect(JSON.stringify(c)).not.toContain('mcp-secret');
    const tools = (await app.inject({ method: 'GET', url: `/api/connectors/${c.id}/mcp-tools`, headers: auth })).json();
    expect(tools.map((t: { name: string; permission: string }) => [t.name, t.permission]).sort()).toEqual([['search_notes', 'blocked'], ['send_message', 'blocked']]);

    // Blocked tools are invisible to the agent.
    let agentTools = (await buildTools(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }))).map((t) => t.def.name);
    expect(agentTools.some((n) => n.startsWith('mcp_'))).toBe(false);

    const search = tools.find((t: { name: string }) => t.name === 'search_notes');
    const send = tools.find((t: { name: string }) => t.name === 'send_message');
    expect((await app.inject({ method: 'PATCH', url: `/api/connectors/${c.id}/mcp-tools/${search.id}`, headers: auth, payload: { permission: 'read' } })).statusCode).toBe(200);
    await app.inject({ method: 'PATCH', url: `/api/connectors/${c.id}/mcp-tools/${send.id}`, headers: auth, payload: { permission: 'action' } });

    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    let built = await buildTools(u);
    agentTools = built.map((t) => t.def.name);
    expect(agentTools.filter((n) => n.startsWith('mcp_'))).toHaveLength(1); // action tool hidden: connector has no action permission

    // Read tool runs directly against the MCP server.
    const readTool = built.find((t) => t.def.name.endsWith('search_notes'))!;
    expect(readTool.kind).toBe('read');
    const out = await readTool.execute({ user: u, runId: 'r', depth: 0, ...NO_FILES }, { query: 'física' });
    expect(out).toContain('3 notas sobre física');
    expect(calls).toEqual([{ tool: 'search_notes', args: { query: 'física' } }]);

    // Enable the connector action permission: the action tool appears but only proposes.
    await app.inject({ method: 'PATCH', url: `/api/connectors/${c.id}`, headers: auth, payload: { permissions: { action: true } } });
    built = await buildTools(u);
    const actionTool = built.find((t) => t.def.name.endsWith('send_message'))!;
    expect(actionTool.kind).toBe('action');
    const proposal = await actionTool.execute({ user: u, runId: 'r', depth: 0, ...NO_FILES }, { to: 'ana', text: 'hola' });
    expect(proposal).toMatch(/aprobación/);
    expect(calls.filter((x) => x.tool === 'send_message')).toHaveLength(0);
    const approval = await prisma.approval.findFirstOrThrow({ where: { userId: user.id } });
    const approved = await app.inject({ method: 'POST', url: `/api/approvals/${approval.id}/approve`, headers: auth });
    expect(approved.json().status).toBe('executed');
    expect(calls.filter((x) => x.tool === 'send_message')).toEqual([{ tool: 'send_message', args: { to: 'ana', text: 'hola' } }]);
  });

  it('re-checks the tool permission at execution time', async () => {
    const { user, auth } = await createUser();
    const c = (
      await app.inject({
        method: 'POST', url: '/api/connectors', headers: auth,
        payload: { type: 'mcp', label: 'Notas', mode: 'header', config: { url: mcpUrl }, credentials: { headers: { authorization: 'Bearer mcp-secret' } }, permissions: { ai: true, action: true } },
      })
    ).json();
    const send = await prisma.mcpTool.findFirstOrThrow({ where: { connectorId: c.id, name: 'send_message' } });
    await prisma.mcpTool.update({ where: { id: send.id }, data: { permission: 'action' } });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    const tool = (await buildTools(u)).find((t) => t.def.name.endsWith('send_message'))!;
    await tool.execute({ user: u, runId: 'r', depth: 0, ...NO_FILES }, { to: 'x', text: 'y' });
    // The user downgrades the tool before approving.
    await prisma.mcpTool.update({ where: { id: send.id }, data: { permission: 'blocked' } });
    const approval = await prisma.approval.findFirstOrThrow({ where: { userId: user.id } });
    const res = await app.inject({ method: 'POST', url: `/api/approvals/${approval.id}/approve`, headers: auth });
    expect(res.json().status).toBe('failed');
    expect(calls).toHaveLength(0);
  });

  it('health check reports reachability', async () => {
    const { auth } = await createUser();
    const c = (
      await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'mcp', label: 'N', mode: 'header', config: { url: mcpUrl }, credentials: { headers: { authorization: 'Bearer mcp-secret' } } } })
    ).json();
    const t = await app.inject({ method: 'POST', url: `/api/connectors/${c.id}/test`, headers: auth });
    expect(t.json().ok).toBe(true);
  });
});
