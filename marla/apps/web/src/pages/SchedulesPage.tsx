import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Pause, Play, Plus, Power, Trash2, Zap } from 'lucide-react';
import { SCHEDULE_KINDS } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import type { Connector, JobRun, Schedule } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, Notice, PageHeader, Spinner } from '../components/ui.tsx';
import { useAutomation } from '../components/StopButton.tsx';
import { When } from '../components/common.tsx';

type Freq = 'interval' | 'daily' | 'weekdays' | 'weekly' | 'custom';
const KINDS = [...SCHEDULE_KINDS, 'reminder'] as const;
const INTERVALS = [1, 2, 4, 6, 12];

/** Builds the cron/interval payload from the friendly form. Exported for tests. */
export function buildTiming(freq: Freq, opts: { hours: number; time: string; weekday: number; cron: string }) {
  const [hh, mm] = opts.time.split(':').map((n) => Number(n));
  switch (freq) {
    case 'interval':
      return { intervalMinutes: opts.hours * 60, cron: null };
    case 'daily':
      return { cron: `${mm ?? 0} ${hh ?? 8} * * *`, intervalMinutes: null };
    case 'weekdays':
      return { cron: `${mm ?? 0} ${hh ?? 8} * * 1-5`, intervalMinutes: null };
    case 'weekly':
      return { cron: `${mm ?? 0} ${hh ?? 8} * * ${opts.weekday}`, intervalMinutes: null };
    case 'custom':
      return { cron: opts.cron.trim(), intervalMinutes: null };
  }
}

export default function SchedulesPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const schedules = useQuery({ queryKey: ['schedules'], queryFn: () => api<Schedule[]>('/api/schedules'), refetchInterval: 60_000 });
  const automation = useAutomation();
  const [creating, setCreating] = useState(false);
  const [runsFor, setRunsFor] = useState<Schedule | null>(null);
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['schedules'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const act = useMutation({ mutationFn: ({ id, action }: { id: string; action: 'pause' | 'resume' | 'disable' | 'run' }) => api(`/api/schedules/${id}/${action}`, { method: 'POST' }), onSuccess: invalidate });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/schedules/${id}`, { method: 'DELETE' }), onSuccess: invalidate });

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={t('nav.schedules')} subtitle={t('sched.serverNote')} actions={<Button variant="primary" onClick={() => setCreating(true)} icon={<Plus className="h-4 w-4" />}>{t('sched.new')}</Button>} />
      {automation.data?.stopped && (
        <div className="mb-4">
          <Notice tone="red">{t('stop.active')}</Notice>
        </div>
      )}
      {act.isError && <ErrorState error={act.error} />}
      {schedules.isLoading && <Spinner />}
      {schedules.isError && <ErrorState error={schedules.error} onRetry={() => void schedules.refetch()} />}
      {schedules.data?.length === 0 && <EmptyState icon={<CalendarClock className="h-6 w-6" />}>{t('common.none')}</EmptyState>}
      <ul className="flex flex-col gap-3">
        {schedules.data?.map((s) => {
          const state = !s.enabled ? 'disabled' : s.paused ? 'paused' : s.lastStatus === 'failed' ? 'failed' : 'active';
          return (
            <li key={s.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold">{s.name}</h3>
                    <p className="text-sm text-slate-500">
                      {t(`sched.kind.${s.kind}` as MessageKey)} · {s.description} · {s.timezone}
                    </p>
                    {s.connector && (
                      <p className="text-xs text-slate-500">
                        {t('sched.connector')}: {s.connector.label} <Badge tone={s.connector.status === 'connected' || s.connector.status === 'demo' ? 'green' : 'red'}>{t(`conn.status.${s.connector.status}` as MessageKey)}</Badge>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {state === 'disabled' && <Badge>{t('sched.disabled')}</Badge>}
                    {state === 'paused' && <Badge tone="violet">{t('sched.paused')}</Badge>}
                    {state === 'failed' && <Badge tone="red">{t('status.failed')}</Badge>}
                    {state === 'active' && <Badge tone="green">{t('status.running')}</Badge>}
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-slate-500">{t('sched.next')}</dt>
                    <dd>{s.enabled && !s.paused ? <When date={s.nextRunAt} /> : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">{t('sched.lastSuccess')}</dt>
                    <dd>
                      <When date={s.lastSuccessAt} />
                    </dd>
                  </div>
                  {s.consecutiveFailures > 0 && (
                    <div>
                      <dt className="text-xs text-slate-500">{t('sched.lastError')}</dt>
                      <dd className="text-red-600">{t('sched.failures', { n: s.consecutiveFailures })}</dd>
                    </div>
                  )}
                </dl>
                {s.lastError && <p className="mt-1 text-sm break-words text-red-600">{s.lastError}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => act.mutate({ id: s.id, action: 'run' })} disabled={automation.data?.stopped} icon={<Zap className="h-3.5 w-3.5" />}>
                    {t('sched.runNow')}
                  </Button>
                  {s.enabled && !s.paused ? (
                    <Button size="sm" onClick={() => act.mutate({ id: s.id, action: 'pause' })} icon={<Pause className="h-3.5 w-3.5" />}>
                      {t('sched.pause')}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => act.mutate({ id: s.id, action: 'resume' })} icon={<Play className="h-3.5 w-3.5" />}>
                      {s.enabled ? t('sched.resume') : t('sched.enable')}
                    </Button>
                  )}
                  {s.enabled && (
                    <Button size="sm" onClick={() => act.mutate({ id: s.id, action: 'disable' })} icon={<Power className="h-3.5 w-3.5" />}>
                      {t('sched.disable')}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setRunsFor(s)}>
                    {t('sched.runs')}
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && del.mutate(s.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {creating && <CreateSchedule onClose={() => setCreating(false)} onCreated={invalidate} />}
      {runsFor && <RunsModal schedule={runsFor} onClose={() => setRunsFor(null)} />}
    </div>
  );
}

function RunsModal({ schedule, onClose }: { schedule: Schedule; onClose: () => void }) {
  const { t } = useI18n();
  const runs = useQuery({ queryKey: ['job-runs', schedule.id], queryFn: () => api<JobRun[]>(`/api/job-runs?scheduleId=${schedule.id}`), refetchInterval: 5000 });
  const tone = { completed: 'green', failed: 'red', running: 'blue', queued: 'slate', skipped: 'amber' } as const;
  return (
    <Modal open onClose={onClose} title={`${t('sched.runs')}: ${schedule.name}`} wide>
      {runs.isLoading && <Spinner />}
      {runs.isError && <ErrorState error={runs.error} />}
      {runs.data?.length === 0 && <p className="text-sm text-slate-500">{t('common.none')}</p>}
      <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
        {runs.data?.map((r) => (
          <li key={r.id} className="py-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone[r.status as keyof typeof tone] ?? 'slate'}>{r.status}</Badge>
              <When date={r.scheduledFor} relative={false} />
              {r.attempts > 1 && <span className="text-xs text-slate-500">×{r.attempts}</span>}
            </div>
            {r.error && <p className="text-xs text-red-600">{r.error}</p>}
            {r.output != null && <pre className="mt-1 overflow-x-auto rounded bg-slate-100 p-2 text-xs dark:bg-slate-800">{JSON.stringify(r.output)}</pre>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function CreateSchedule({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { t, locale } = useI18n();
  const connectors = useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });
  const [kind, setKind] = useState<(typeof KINDS)[number]>('daily_briefing');
  const [name, setName] = useState('');
  const [freq, setFreq] = useState<Freq>('daily');
  const [hours, setHours] = useState(4);
  const [time, setTime] = useState('08:00');
  const [weekday, setWeekday] = useState(1);
  const [cron, setCron] = useState('0 8 * * *');
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [connectorId, setConnectorId] = useState('');
  const [prompt, setPrompt] = useState('');
  const [aheadHours, setAheadHours] = useState(48);
  const [reminderBody, setReminderBody] = useState('');

  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [timezone];

  const create = useMutation({
    mutationFn: () => {
      const config: Record<string, unknown> = {};
      if (kind === 'agent_prompt') config.prompt = prompt;
      if (kind === 'deadline_monitor') config.hours = aheadHours;
      if (kind === 'reminder') {
        config.title = name;
        config.body = reminderBody;
      }
      return api('/api/schedules', {
        body: {
          name: name || t(`sched.kind.${kind}` as MessageKey),
          kind,
          timezone,
          connectorId: kind === 'connector_check' ? connectorId : null,
          config,
          ...buildTiming(freq, { hours, time, weekday, cron }),
        },
      });
    },
    onSuccess: () => {
      onCreated();
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  // 2024-01-07 was a Sunday: index 0..6 matches cron day-of-week.
  const days = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2024, 0, 7 + i)));

  return (
    <Modal open onClose={onClose} title={t('sched.new')}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label={t('sched.kind')}>
          {(id) => (
            <select id={id} value={kind} onChange={(e) => setKind(e.target.value as (typeof KINDS)[number])}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`sched.kind.${k}` as MessageKey)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('common.name')}>{(id) => <input id={id} value={name} required={kind === 'reminder'} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={t(`sched.kind.${kind}` as MessageKey)} />}</Field>
        {kind === 'connector_check' && (
          <Field label={t('sched.connector')}>
            {(id) => (
              <select id={id} required value={connectorId} onChange={(e) => setConnectorId(e.target.value)}>
                <option value="">—</option>
                {connectors.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({t(`conn.status.${c.status}` as MessageKey)})
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {kind === 'agent_prompt' && <Field label={t('sched.prompt')}>{(id) => <textarea id={id} rows={3} required value={prompt} onChange={(e) => setPrompt(e.target.value)} />}</Field>}
        {kind === 'deadline_monitor' && (
          <Field label={t('sched.hours')}>{(id) => <input id={id} type="number" min={1} max={720} value={aheadHours} onChange={(e) => setAheadHours(Number(e.target.value))} />}</Field>
        )}
        {kind === 'reminder' && <Field label={t('tasks.description')}>{(id) => <textarea id={id} rows={2} value={reminderBody} onChange={(e) => setReminderBody(e.target.value)} />}</Field>}
        <Field label={t('sched.when')}>
          {(id) => (
            <select id={id} value={freq} onChange={(e) => setFreq(e.target.value as Freq)}>
              <option value="interval">{t('sched.every', { h: '1–12' })}</option>
              <option value="daily">{t('sched.daily')}</option>
              <option value="weekdays">{t('sched.weekdays')}</option>
              <option value="weekly">{t('sched.weekly')}</option>
              <option value="custom">{t('sched.custom')}</option>
            </select>
          )}
        </Field>
        {freq === 'interval' && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('sched.when')}>
            {INTERVALS.map((h) => (
              <Button key={h} size="sm" variant={hours === h ? 'primary' : 'secondary'} aria-pressed={hours === h} onClick={() => setHours(h)}>
                {t('sched.every', { h })}
              </Button>
            ))}
          </div>
        )}
        {(freq === 'daily' || freq === 'weekdays' || freq === 'weekly') && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('sched.time')}>{(id) => <input id={id} type="time" required value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
            {freq === 'weekly' && (
              <Field label={t('sched.weekly')}>
                {(id) => (
                  <select id={id} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                    {days.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
          </div>
        )}
        {freq === 'custom' && <Field label="Cron" hint="min hora día mes día-semana — ej. 0 7,19 * * *">{(id) => <input id={id} required value={cron} onChange={(e) => setCron(e.target.value)} spellCheck={false} />}</Field>}
        <Field label={t('sched.timezone')}>
          {(id) => (
            <select id={id} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          )}
        </Field>
        {create.isError && <p role="alert" className="text-sm text-red-600">{errMsg(create.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={create.isPending}>
            {t('common.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
