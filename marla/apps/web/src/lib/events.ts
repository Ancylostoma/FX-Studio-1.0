import type { MarlaEvent } from '@marla/shared';
import { apiBase, authHeaders } from './api.ts';
import { isNative } from './platform.ts';

/**
 * Realtime events over SSE using fetch streaming, so the native app can send its bearer token
 * (EventSource cannot set headers). Reconnects with backoff.
 */
export function subscribeEvents(onEvent: (e: MarlaEvent) => void, onStatus?: (connected: boolean) => void) {
  let stopped = false;
  let ctrl: AbortController | null = null;
  let delay = 1000;

  const loop = async () => {
    while (!stopped) {
      ctrl = new AbortController();
      try {
        const res = await fetch(`${apiBase()}/api/events`, {
          headers: { accept: 'text/event-stream', ...authHeaders() },
          credentials: isNative ? 'omit' : 'include',
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new Error(`SSE ${res.status}`);
        onStatus?.(true);
        delay = 1000;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            const data = chunk
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trim())
              .join('\n');
            if (!data || data === '{}') continue;
            try {
              onEvent(JSON.parse(data) as MarlaEvent);
            } catch {
              /* ignore malformed */
            }
          }
        }
      } catch {
        if (stopped) return;
      }
      onStatus?.(false);
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 30000);
    }
  };
  void loop();
  return () => {
    stopped = true;
    ctrl?.abort();
  };
}
