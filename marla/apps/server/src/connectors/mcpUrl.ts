import { badRequest } from '../lib/errors.ts';

/** Remote MCP endpoints (and every OAuth endpoint they advertise) must use https, except localhost in development. */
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
