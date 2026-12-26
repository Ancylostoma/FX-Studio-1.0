import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { MarlaEvent } from '@marla/shared';
import { subscribeEvents } from './events.ts';

type Listener = (e: MarlaEvent) => void;
const Ctx = createContext<{ connected: boolean; listen(fn: Listener): () => void }>({ connected: false, listen: () => () => undefined });

/** Asks again for what changed: at once, and then once a second at most. A mission at work sends events in bursts. */
function refresher(qc: QueryClient) {
  const waiting = new Map<string, { timer: ReturnType<typeof setTimeout>; again: boolean }>();
  const fresh = (key: (string | undefined)[]) => {
    const id = key.join('/');
    const w = waiting.get(id);
    if (w) return void (w.again = true);
    const timer = setTimeout(() => {
      const { again } = waiting.get(id)!;
      waiting.delete(id);
      if (again) fresh(key);
    }, 1000);
    waiting.set(id, { timer, again: false });
    void qc.invalidateQueries({ queryKey: key });
  };
  return { fresh, stop: () => waiting.forEach((w) => clearTimeout(w.timer)) };
}

/** Keeps React Query caches fresh from server events, and lets screens listen for specific events. */
export function RealtimeProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [listeners] = useState(() => new Set<Listener>());

  useEffect(() => {
    if (!enabled) return;
    const { fresh, stop } = refresher(qc);
    const off = subscribeEvents((e) => {
      switch (e.type) {
        case 'notification':
          fresh(['notifications']);
          fresh(['dashboard']);
          break;
        case 'activity':
          fresh(['activity']);
          if (e.runId) fresh(['run', e.runId]);
          break;
        case 'run':
          fresh(['run', e.runId]);
          fresh(['runs']);
          if (e.conversationId) fresh(['conversation', e.conversationId]);
          fresh(['tasks']);
          fresh(['dashboard']);
          break;
        case 'message':
          fresh(['conversation', e.conversationId]);
          break;
        case 'approval':
          fresh(['approvals']);
          fresh(['approval', e.approvalId]);
          fresh(['conversation']);
          fresh(['dashboard']);
          fresh(['drafts']);
          fresh(['control']);
          break;
        case 'publication':
          fresh(['publication', e.publicationId]);
          fresh(['publications']);
          fresh(['dashboard']);
          break;
        case 'browser':
          fresh(['control']);
          fresh(['publication-check']); // the computer came, or went
          break;
        case 'mission':
        case 'suggestion':
          fresh(['control']);
          fresh(['dashboard']);
          break;
        case 'automation':
          fresh(['control']);
          fresh(['automation']);
          fresh(['schedules']);
          fresh(['dashboard']);
          break;
      }
      listeners.forEach((fn) => fn(e));
    }, setConnected);
    return () => {
      off();
      stop();
    };
  }, [enabled, qc, listeners]);

  return (
    <Ctx.Provider
      value={{
        connected,
        listen: (fn) => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        },
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useRealtime = () => useContext(Ctx);
