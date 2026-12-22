import { isNative, serverStore, tokenStore } from './platform.ts';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let baseUrl = '';
let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export async function initApi() {
  baseUrl = await serverStore.get();
  token = await tokenStore.get();
}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}
export function apiBase() {
  return baseUrl;
}
export function setBaseUrl(url: string) {
  baseUrl = url.replace(/\/+$/, '');
}
export async function setToken(t: string | null) {
  token = t;
  if (t) await tokenStore.set(t);
  else await tokenStore.clear();
}
export function authHeaders(): Record<string, string> {
  if (isNative && token) return { authorization: `Bearer ${token}` };
  const csrf = readCookie('marla_csrf');
  return csrf ? { 'x-marla-csrf': csrf } : {};
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  /** Gives up after this long. Defaults: 20 s for reads, 5 min for writes (a provider test can wait on a slow local model). */
  timeoutMs?: number;
}

const READ_TIMEOUT_MS = 20_000;
const WRITE_TIMEOUT_MS = 300_000;

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  const headers: Record<string, string> = { accept: 'application/json', ...authHeaders() };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  } else if (method !== 'GET' && method !== 'HEAD') {
    headers['content-type'] = 'application/json';
    body = '{}';
  }
  // Without a deadline, a server that never answers (for example, a network the phone is not allowed
  // to reach) would leave the app on its loading screen forever, with no way to change the server.
  const timeoutMs = opts.timeoutMs ?? (method === 'GET' || method === 'HEAD' ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS);
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  const forwardAbort = () => ctrl.abort();
  if (opts.signal?.aborted) ctrl.abort();
  opts.signal?.addEventListener('abort', forwardAbort, { once: true });
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${baseUrl}${path}`, { method, headers, body, credentials: isNative ? 'omit' : 'include', signal: ctrl.signal });
    text = await res.text();
  } catch {
    if (timedOut) throw new ApiError(0, 'timeout', 'El servidor no responde. Comprueba la dirección y que tu conexión con él (Tailscale o túnel) esté activa.');
    throw new ApiError(0, 'network', isNative && !baseUrl ? 'Configura la dirección de tu servidor Juanita.' : 'No se pudo conectar con el servidor.');
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', forwardAbort);
  }
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = (data ?? {}) as { error?: string; message?: string; details?: unknown };
    // Only an expired/missing session logs out; a wrong password (invalid_credentials) must not.
    if (res.status === 401 && err.error === 'unauthorized') onUnauthorized?.();
    throw new ApiError(res.status, err.error ?? 'error', err.message ?? `Error ${res.status}`, err.details);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
