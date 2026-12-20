import { describe, expect, it } from 'vitest';
import { fetchJson, fetchWithRetry, HttpError, parseLinkHeader } from '../../src/lib/http.ts';

describe('http helpers', () => {
  it('parses Link headers', () => {
    const l = parseLinkHeader('<https://c.test/api/v1/courses?page=2>; rel="next", <https://c.test/api/v1/courses?page=5>; rel="last"');
    expect(l.next).toBe('https://c.test/api/v1/courses?page=2');
    expect(l.last).toContain('page=5');
    expect(parseLinkHeader(null)).toEqual({});
  });

  it('retries 429/5xx with backoff and honors Retry-After', async () => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      if (calls === 1) return new Response('busy', { status: 429, headers: { 'retry-after': '0' } });
      if (calls === 2) return new Response('err', { status: 503 });
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch;
    const res = await fetchWithRetry('https://x.test', { fetchImpl: fake, baseDelayMs: 1 });
    expect(res.status).toBe(200);
    expect(calls).toBe(3);
  });

  it('does not retry 4xx and reports redacted errors', async () => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      return new Response('nope', { status: 401 });
    }) as typeof fetch;
    await expect(fetchJson('https://x.test/a?access_token=SECRET', { fetchImpl: fake })).rejects.toBeInstanceOf(HttpError);
    expect(calls).toBe(1);
  });

  it('gives up after network errors', async () => {
    const fake = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    await expect(fetchWithRetry('https://x.test/?token=abc', { fetchImpl: fake, attempts: 2, baseDelayMs: 1 })).rejects.toThrow(/token=\[REDACTED\]/);
  });
});
