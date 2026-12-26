import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { useRealtime } from '../lib/realtime.tsx';
import { useI18n } from '../i18n/index.tsx';
import { StopButton, useAutomation } from './StopButton.tsx';

const LOOK = {
  on: { dot: 'bg-emerald-500', key: 'agent.on', about: 'agent.onAbout' },
  stopped: { dot: 'bg-red-500', key: 'agent.stopped', about: 'stop.active' },
  offline: { dot: 'bg-amber-400', key: 'agent.offline', about: 'common.realtimeOff' },
} as const;

/** What is true now about Juanita. Losing the line for a moment, as when the page opens, is not news. */
export function useAgent() {
  const { connected } = useRealtime();
  const { data } = useAutomation();
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (connected) return setLost(false);
    const timer = setTimeout(() => setLost(true), 4000);
    return () => clearTimeout(timer);
  }, [connected]);
  return LOOK[data?.stopped ? 'stopped' : lost ? 'offline' : 'on'];
}

/** The state of Juanita, always in view, and under it the emergency stop: one touch away from any page. */
export function AgentPill() {
  const { t } = useI18n();
  const state = useAgent();
  return (
    <>
      <button type="button" popoverTarget="agent-menu" className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium whitespace-nowrap hover:border-brand-500 sm:text-sm dark:border-slate-700 dark:bg-slate-900">
        <span className={`h-2.5 w-2.5 rounded-full ${state.dot}`} aria-hidden />
        {t(state.key)}
        <ChevronDown className="h-3.5 w-3.5 text-slate-500" aria-hidden />
      </button>
      <div id="agent-menu" popover="auto" className="menu top-[calc(env(safe-area-inset-top)+3.75rem)] right-3 w-72">
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t(state.about)}</p>
          <StopButton />
          <Link to="/control" className="text-sm text-brand-600 hover:underline">
            {t('agent.see')}
          </Link>
        </div>
      </div>
    </>
  );
}
