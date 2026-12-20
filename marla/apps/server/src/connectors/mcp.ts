import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { prisma, asObject, Prisma } from '../db.ts';
import { badRequest } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, markHealth } from './base.ts';

/* Remote MCP servers (Streamable HTTP, with legacy SSE fallback).
 * Auth: static headers (e.g. Authorization: Bearer …) stored encrypted.
 * Every discovered tool starts as "blocked"; the user explicitly sets read / draft / action. */

export interface McpConfig {
  url?: string;
  transport?: 'streamable_http' | 'sse' | 'auto';
  timeoutMs?: number;
}
interface McpCredentials {
  headers?: Record<string, string>;
}

export function validateMcpUrl(raw: string, allowInsecureLocal = process.env.NODE_ENV !== 'production'): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw badRequest('URL de servidor MCP inválida');
  }
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(allowInsecureLocal && local && url.protocol === 'http:')) {
    throw badRequest('Los servidores MCP remotos deben usar https://');
  }
  return url;
}

async function withClient<T>(c: ConnectorAccount, fn: (client: Client) => Promise<T>): Promise<T> {
  const cfg = asObject<McpConfig>(c.config);
  if (!cfg.url) throw badRequest('El conector MCP no tiene URL');
  const url = validateMcpUrl(cfg.url);
  const headers = credentialsOf<McpCredentials>(c)?.headers ?? {};
  const timeout = cfg.timeoutMs ?? 20000;
  let client = new Client({ name: 'marla-ai-assistant', version: '0.1.0' });
  const connect = async (kind: 'streamable_http' | 'sse') => {
    // A fresh client per attempt: a failed transport must not leave state behind.
    await client.close().catch(() => undefined);
    client = new Client({ name: 'marla-ai-assistant', version: '0.1.0' });
    const transport =
      kind === 'streamable_http'
        ? new StreamableHTTPClientTransport(url, { requestInit: { headers } })
        : new SSEClientTransport(url, { requestInit: { headers }, eventSourceInit: { fetch: (u, init) => fetch(u, { ...init, headers: { ...(init?.headers as Record<string, string>), ...headers } }) } });
    await Promise.race([
      client.connect(transport),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`Tiempo de espera agotado (${timeout} ms) conectando con MCP`)), timeout)),
    ]);
  };
  const mode = cfg.transport ?? 'auto';
  if (mode === 'sse') await connect('sse');
  else {
    try {
      await connect('streamable_http');
    } catch (err) {
      if (mode === 'streamable_http') throw err;
      await connect('sse');
    }
  }
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}

/** Connects, lists tools and stores them. New tools are blocked; existing permissions are preserved. */
export async function discoverMcpTools(c: ConnectorAccount) {
  try {
    const tools = await withClient(c, async (client) => {
      const out = [];
      let cursor: string | undefined;
      do {
        const page = await client.listTools(cursor ? { cursor } : undefined);
        out.push(...page.tools);
        cursor = page.nextCursor;
      } while (cursor && out.length < 500);
      return out;
    });
    for (const t of tools) {
      await prisma.mcpTool.upsert({
        where: { connectorId_name: { connectorId: c.id, name: t.name } },
        create: {
          connectorId: c.id,
          name: t.name,
          description: t.description ?? null,
          inputSchema: (t.inputSchema ?? { type: 'object', properties: {} }) as Prisma.InputJsonValue,
        },
        update: { description: t.description ?? null, inputSchema: (t.inputSchema ?? {}) as Prisma.InputJsonValue, discoveredAt: new Date() },
      });
    }
    const names = tools.map((t) => t.name);
    await prisma.mcpTool.deleteMany({ where: { connectorId: c.id, name: { notIn: names } } });
    await markHealth(c.id, true);
    return prisma.mcpTool.findMany({ where: { connectorId: c.id }, orderBy: { name: 'asc' } });
  } catch (err) {
    await markHealth(c.id, false, redactString(String((err as Error).message)));
    throw err;
  }
}

export async function callMcpTool(c: ConnectorAccount, name: string, args: Record<string, unknown>) {
  const cfg = asObject<McpConfig>(c.config);
  const timeout = cfg.timeoutMs ?? 30000;
  return withClient(c, async (client) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout });
    const content = (result.content as Array<{ type: string; text?: string }> | undefined) ?? [];
    const text = content
      .map((b) => (b.type === 'text' ? b.text : `[${b.type}]`))
      .join('\n')
      .slice(0, 20000);
    return { isError: Boolean(result.isError), text, structured: result.structuredContent ?? null };
  });
}

export async function mcpHealth(c: ConnectorAccount) {
  try {
    await withClient(c, async (client) => client.ping());
    await markHealth(c.id, true);
    return { ok: true };
  } catch (err) {
    const msg = redactString(String((err as Error).message));
    await markHealth(c.id, false, msg);
    return { ok: false, error: msg };
  }
}
