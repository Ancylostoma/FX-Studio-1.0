import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MarlaEvent } from '@marla/shared';
import { subscribeEvents } from './events.ts';

type Listener = (e: MarlaEvent) => void;
const Ctx = createContext<{ connected: boolean; listen(fn: Listener): () => void }>({ connected: false, listen: () => () => undefined });

/** Keeps React Query caches fresh from server events, and lets screens listen for specific events. */
export function RealtimeProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const qc = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [listeners] = useState(() => new Set<Listener>());

  useEffect(() => {
    if (!enabled) return;
    const off = subscribeEvents((e) => {
      switch (e.type) {
        case 'notification':
          void qc.invalidateQueries({ queryKey: ['notifications'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
          break;
        case 'activity':
          void qc.invalidateQueries({ queryKey: ['activity'] });
          if (e.runId) void qc.invalidateQueries({ queryKey: ['run', e.runId] });
          break;
        case 'run':
          void qc.invalidateQueries({ queryKey: ['run', e.runId] });
          void qc.invalidateQueries({ queryKey: ['runs'] });
          if (e.conversationId) void qc.invalidateQueries({ queryKey: ['conversation', e.conversationId] });
          void qc.invalidateQueries({ queryKey: ['tasks'] });
          break;
        case 'message':
          void qc.invalidateQueries({ queryKey: ['conversation', e.conversationId] });
          break;
        case 'approval':
          void qc.invalidateQueries({ queryKey: ['approvals'] });
          void qc.invalidateQueries({ queryKey: ['approval', e.approvalId] });
          void qc.invalidateQueries({ queryKey: ['conversation'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
          void qc.invalidateQueries({ queryKey: ['drafts'] });
          void qc.invalidateQueries({ queryKey: ['control'] });
          break;
        case 'publication':
          void qc.invalidateQueries({ queryKey: ['publication', e.publicationId] });
          void qc.invalidateQueries({ queryKey: ['publications'] });
          break;
        case 'browser':
          void qc.invalidateQueries({ queryKey: ['control'] });
          void qc.invalidateQueries({ queryKey: ['publication-check'] }); // the computer came, or went
          break;
        case 'mission':
        case 'suggestion':
          void qc.invalidateQueries({ queryKey: ['control'] });
          break;
        case 'automation':
          void qc.invalidateQueries({ queryKey: ['control'] });
          void qc.invalidateQueries({ queryKey: ['automation'] });
          void qc.invalidateQueries({ queryKey: ['schedules'] });
          void qc.invalidateQueries({ queryKey: ['dashboard'] });
          break;
      }
      listeners.forEach((fn) => fn(e));
    }, setConnected);
    return off;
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
