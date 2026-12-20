import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { OctagonX, Play } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import { Button } from './ui.tsx';

interface AutomationState {
  stopped: boolean;
  stoppedAt: string | null;
}

export function useAutomation() {
  return useQuery({ queryKey: ['automation'], queryFn: () => api<AutomationState>('/api/automation'), refetchInterval: 60_000 });
}

/** Always-visible emergency STOP: pauses every schedule, halts agent runs and blocks approved actions. */
export function StopButton({ compact }: { compact?: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data } = useAutomation();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['automation'] });
    void qc.invalidateQueries({ queryKey: ['schedules'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const stop = useMutation({ mutationFn: () => api('/api/automation/stop', { method: 'POST' }), onSuccess: invalidate });
  const resume = useMutation({ mutationFn: () => api('/api/automation/resume', { method: 'POST' }), onSuccess: invalidate });

  if (data?.stopped) {
    return (
      <Button variant="success" size={compact ? 'sm' : 'md'} loading={resume.isPending} onClick={() => resume.mutate()} icon={<Play className="h-4 w-4" aria-hidden />}>
        {t('stop.resume')}
      </Button>
    );
  }
  return (
    <Button
      variant="danger"
      size={compact ? 'sm' : 'md'}
      loading={stop.isPending}
      aria-label={t('stop.button')}
      onClick={() => {
        if (window.confirm(t('stop.confirm'))) stop.mutate();
      }}
      icon={<OctagonX className="h-4 w-4" aria-hidden />}
    >
      <span className={compact ? 'hidden sm:inline' : ''}>{t('stop.button')}</span>
    </Button>
  );
}

export function StopBanner() {
  const { t } = useI18n();
  const { data } = useAutomation();
  if (!data?.stopped) return null;
  return (
    <div role="alert" className="flex items-center gap-2 bg-red-600 px-4 py-2 text-sm font-medium text-white">
      <OctagonX className="h-4 w-4" aria-hidden />
      {t('stop.active')}
    </div>
  );
}
