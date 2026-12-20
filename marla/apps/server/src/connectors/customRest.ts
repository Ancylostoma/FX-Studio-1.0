import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { asObject } from '../db.ts';
import { badRequest } from '../lib/errors.ts';
import { fetchWithRetry } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf } from './base.ts';

/* Custom REST integration: a base URL plus static auth headers.
 * GET requests are "read"; any other method is an external action that needs approval. */

export interface CustomRestConfig {
  baseUrl?: string;
  description?: string;
}

export async function customRestRequest(
  c: ConnectorAccount,
  method: string,
  path: string,
  body?: unknown,
  fetchImpl?: typeof fetch,
) {
  const cfg = asObject<CustomRestConfig>(c.config);
  if (!cfg.baseUrl) throw badRequest('El conector REST no tiene URL base');
  const base = new URL(cfg.baseUrl);
  const url = new URL(path.replace(/^\/+/, ''), base.toString().endsWith('/') ? base : new URL(`${base.toString()}/`));
  // Never let a model-supplied path escape the configured host.
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname.replace(/\/?$/, '/')) && url.pathname !== base.pathname) {
    throw badRequest('La ruta solicitada sale de la URL base configurada');
  }
  const headers = credentialsOf<{ headers?: Record<string, string> }>(c)?.headers ?? {};
  const res = await fetchWithRetry(url.toString(), {
    method,
    headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    fetchImpl,
  });
  const text = await res.text();
  return { status: res.status, ok: res.ok, body: redactString(text.slice(0, 20000)) };
}
