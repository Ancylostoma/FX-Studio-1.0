import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../lib/api.ts';

/** A server that accepts the request and never answers, but honours aborts like a real fetch. */
function silentServer() {
  return vi.fn((_url: string, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  });
}

describe('api() deadlines', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up on a silent server after 20 s for reads, so the app can show the server screen', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', silentServer());
    const call = api('/api/auth/me');
    const outcome = call.then(
      () => null,
      (e: unknown) => e,
    );
    await vi.advanceTimersByTimeAsync(19_000);
    let settled = false;
    void outcome.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    const err = await outcome;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('timeout');
  });

  it('gives writes more time (a provider test can wait on a slow local model)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', silentServer());
    const outcome = api('/api/providers/x/test', { method: 'POST' }).then(
      () => null,
      (e: unknown) => e,
    );
    let settled = false;
    void outcome.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(241_000);
    expect(((await outcome) as ApiError).code).toBe('timeout');
  });

  it('keeps reporting a caller cancellation as a network error, not a timeout', async () => {
    vi.stubGlobal('fetch', silentServer());
    const ctrl = new AbortController();
    const outcome = api('/api/tasks', { signal: ctrl.signal }).then(
      () => null,
      (e: unknown) => e,
    );
    ctrl.abort();
    expect(((await outcome) as ApiError).code).toBe('network');
  });
});
