import { redactString } from './redact.ts';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: string,
  ) {
    super(message);
  }
}

/** No usable answer arrived: no route, connection cut, or too slow. */
export class NetworkError extends Error {}

/** Codes of requests that never left this machine: no name, no route, or nobody listening. */
const NOT_SENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

/** Whether a failed request may have reached the other side (and be charged by it). */
export function wasSent(err: unknown): boolean {
  for (let e = err as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) if (e.code && NOT_SENT.has(e.code)) return false;
  return true;
}

export interface FetchRetryOptions extends RequestInit {
  /** Total attempts including the first one. */
  attempts?: number;
  timeoutMs?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch with timeout and exponential backoff on 429 / 5xx / network errors.
 * Honors Retry-After (seconds or HTTP date), capped at 60s.
 */
export async function fetchWithRetry(url: string, opts: FetchRetryOptions = {}): Promise<Response> {
  const { attempts = 3, timeoutMs = 20000, baseDelayMs = 500, fetchImpl = fetch, ...init } = opts;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { ...init, signal: controller.signal });
      if ((res.status === 429 || res.status >= 500) && attempt < attempts) {
        const ra = res.headers.get('retry-after');
        let delay = baseDelayMs * 2 ** (attempt - 1);
        if (ra) {
          const secs = Number(ra);
          delay = Number.isFinite(secs) ? secs * 1000 : Math.max(0, new Date(ra).getTime() - Date.now());
        }
        await res.body?.cancel().catch(() => undefined);
        await sleep(Math.min(delay, 60000));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) {
        await sleep(baseDelayMs * 2 ** (attempt - 1));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new NetworkError(`Network error calling ${redactString(url)}: ${String((lastErr as Error)?.message ?? lastErr)}`, { cause: lastErr });
}

export async function fetchJson<T>(url: string, opts: FetchRetryOptions = {}): Promise<{ data: T; res: Response }> {
  const res = await fetchWithRetry(url, opts);
  const text = await res.text();
  if (!res.ok) {
    throw new HttpError(res.status, `HTTP ${res.status} from ${redactString(new URL(url).origin + new URL(url).pathname)}`, redactString(text.slice(0, 500)));
  }
  return { data: (text ? JSON.parse(text) : null) as T, res };
}

/** Parse RFC 5988 Link header (used by Canvas and GitHub pagination). */
export function parseLinkHeader(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(',')) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="([^"]+)"/);
    if (m) out[m[2]!] = m[1]!;
  }
  return out;
}
