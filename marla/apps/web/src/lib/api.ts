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
}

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
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, { method, headers, body, credentials: isNative ? 'omit' : 'include', signal: opts.signal });
  } catch {
    throw new ApiError(0, 'network', isNative && !baseUrl ? 'Configura la dirección de tu servidor Marla.' : 'No se pudo conectar con el servidor.');
  }
  const text = await res.text();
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
