import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport, SseError } from '@modelcontextprotocol/sdk/client/sse.js';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { prisma, asObject, Prisma } from '../db.ts';
import { badRequest } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, getConnector, markHealth } from './base.ts';
import { mcpAccessToken, type McpCredentials } from './mcpOAuth.ts';
import { presetOf } from './mcpPresets.ts';
import { validateMcpUrl } from './mcpUrl.ts';

export { validateMcpUrl };

/* Remote MCP servers (Streamable HTTP, with legacy SSE fallback).
 * Auth: OAuth (mcpOAuth.ts) or static headers (e.g. Authorization: Bearer …), stored encrypted.
 * Every discovered tool starts as "blocked"; the user explicitly sets read / draft / action. */

export interface McpConfig {
  url?: string;
  transport?: 'streamable_http' | 'sse' | 'auto';
  timeoutMs?: number;
}

/**
 * The server rejected our credentials. Only transport-level 401s count: a tool that ran and then
 * reports a "401" of its own must never be repeated.
 */
function isUnauthorized(err: unknown): boolean {
  return (err instanceof StreamableHTTPError || err instanceof SseError) && err.code === 401;
}

async function withClient<T>(c: ConnectorAccount, fn: (client: Client) => Promise<T>): Promise<T> {
  if (c.mode !== 'oauth') return connectAndRun(c, credentialsOf<McpCredentials>(c)?.headers ?? {}, fn);
  const token = await mcpAccessToken(c);
  try {
    return await connectAndRun(c, { authorization: `Bearer ${token}` }, fn);
  } catch (err) {
    if (!isUnauthorized(err)) throw err;
    // Rejected before its expected expiry: refresh once. A 401 means the call was not executed, so retrying is safe.
    const renewed = await mcpAccessToken(await getConnector(c.userId, c.id), token);
    return connectAndRun(c, { authorization: `Bearer ${renewed}` }, fn);
  }
}

async function connectAndRun<T>(c: ConnectorAccount, headers: Record<string, string>, fn: (client: Client) => Promise<T>): Promise<T> {
  const cfg = asObject<McpConfig>(c.config);
  if (!cfg.url) throw badRequest('El conector MCP no tiene URL');
  const url = validateMcpUrl(cfg.url);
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
      if (mode === 'streamable_http' || isUnauthorized(err)) throw err;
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

export async function callMcpTool(c: ConnectorAccount, name: string, args: Record<string, unknown>): Promise<McpCallResult> {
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

export interface McpCallResult {
  isError: boolean;
  text: string;
  structured: unknown;
  /** The service accepted the work but had not finished when we stopped waiting. */
  unfinished?: boolean;
}

/** Finds a string field anywhere in a tool result (servers answer with structured content or JSON in the text). */
function findField(result: McpCallResult, field: string): string | null {
  const search = (v: unknown, depth: number): string | null => {
    if (!v || typeof v !== 'object' || depth > 6) return null;
    const own = (v as Record<string, unknown>)[field];
    if (typeof own === 'string' && own) return own;
    if (typeof own === 'number') return String(own);
    for (const child of Object.values(v)) {
      const hit = search(child, depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  let fromText: unknown = null;
  try {
    fromText = JSON.parse(result.text);
  } catch {
    // Plain text answer.
  }
  return search(result.structured, 0) ?? search(fromText, 0);
}

const FINISHED = /^(completed?|success|succeeded|done)$/i;

/**
 * Calls a tool the user has approved. When it only starts a background job (Canva generates designs
 * that way), waits for the job so the approval ends with the finished result, not with a job id.
 */
export async function callApprovedMcpTool(
  c: ConnectorAccount,
  name: string,
  args: Record<string, unknown>,
  opts: { maxWaitMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<McpCallResult> {
  const first = await callMcpTool(c, name, args);
  const statusTool = presetOf(c)?.jobs[name];
  if (!statusTool || first.isError) return first;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let left = opts.maxWaitMs ?? 150_000;
  let result = first;
  const jobId = findField(first, 'job_id');
  while (jobId && left > 0) {
    const continuation = findField(result, 'continuation_token');
    if (!continuation) break; // no token: nothing left to wait for
    const seconds = Math.min(Math.max(Number(findField(result, 'wait_seconds')) || 5, 2), 30);
    await sleep(seconds * 1000);
    left -= seconds * 1000;
    const next = await callMcpTool(c, statusTool, { job_id: jobId, continuation_token: continuation });
    if (next.isError) return next;
    result = next;
    const status = findField(next, 'status') ?? '';
    // The call itself succeeds even when the job did not: { status: 'failed', failure: { message } }.
    if (/^(failed|error|cancell?ed)$/i.test(status)) return { ...next, isError: true, text: findField(next, 'message') ?? next.text };
    if (FINISHED.test(status)) return next;
  }
  return jobId && !FINISHED.test(findField(result, 'status') ?? '') ? { ...result, unfinished: true } : result;
}

/** https links in a tool result (documents first, then the rest), so the person can open what was created. */
export function resultLinks(result: McpCallResult): string[] {
  const all = `${result.text} ${JSON.stringify(result.structured ?? '')}`.match(/https:\/\/[^\s"'<>\\)\]}]+/g) ?? [];
  const links = [...new Set(all.map((u) => u.replace(/[.,;:]+$/, '')))];
  const isDocument = (u: string) => /\/(design|d)\//.test(u);
  return [...links.filter(isDocument), ...links.filter((u) => !isDocument(u))].slice(0, 3);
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
