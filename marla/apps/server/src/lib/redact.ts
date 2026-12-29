/**
 * Redaction helpers: strip secrets and personal identifiers before anything reaches logs,
 * audit details or error messages.
 */

const SECRET_KEY_RE = /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|credential|private[-_]?key|code_verifier|refresh)/i;

const PATTERNS: Array<[RegExp, string]> = [
  [/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]'],
  [/\bsk-[A-Za-z0-9_-]{10,}/g, '[REDACTED_KEY]'],
  [/\bsk-ant-[A-Za-z0-9_-]{10,}/g, '[REDACTED_KEY]'],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, '[REDACTED_GITHUB_TOKEN]'],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, '[REDACTED_GITHUB_TOKEN]'],
  [/\bEAA[A-Za-z0-9]{20,}/g, '[REDACTED_META_TOKEN]'],
  [/\d{6,}:[A-Za-z0-9_-]{30,}/g, '[REDACTED_TELEGRAM_TOKEN]'],
  [/\bya29\.[A-Za-z0-9._-]{20,}/g, '[REDACTED_GOOGLE_TOKEN]'],
  [/([?&](access_token|token|key|code|client_secret)=)[^&\s]+/gi, '$1[REDACTED]'],
  // key=value / key: value pairs in error messages and bodies (not only query strings)
  [/\b((?:access|refresh|id)_token|token|api[_-]?key|client_secret|password|secret)(["']?\s*[=:]\s*["']?)(?!\[REDACTED)[^\s&"',;}]+/gi, '$1$2[REDACTED]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]'],
];

export function redactString(input: string): string {
  let out = input;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return out;
}

export function redact<T>(value: T, depth = 0): T {
  if (depth > 8) return '[DEPTH]' as unknown as T;
  if (typeof value === 'string') return redactString(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_RE.test(k) ? '[REDACTED]' : redact(v, depth + 1);
    }
    return out as T;
  }
  return value;
}

/** Pino redact paths for request logging. */
export const PINO_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-marla-csrf"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.apiKey',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.clientSecret',
];
