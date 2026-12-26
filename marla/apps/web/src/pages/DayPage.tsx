import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, Newspaper, Sparkles } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Briefing, Dashboard, Task } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Markdown, Notice, PageHeader, Spinner } from '../components/ui.tsx';
import { ApprovalRow, StatusBadge, When } from '../components/common.tsx';

/** The day: what is due, what waits and the summary that Juanita writes every morning. */
export default function DayPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/api/dashboard'), refetchInterval: 120_000 });
  const gen = useMutation({
    mutationFn: (kind: 'daily' | 'weekly') => api<Briefing>('/api/briefings/generate', { body: { kind } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['dashboard'] }),
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data!;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('nav.day')}
        subtitle={new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: d.user.timezone }).format(new Date())}
        actions={
          <>
            <Button variant="primary" loading={gen.isPending && gen.variables === 'daily'} onClick={() => gen.mutate('daily')} icon={<Newspaper className="h-4 w-4" />}>
              {t('home.generate')}
            </Button>
            <Button loading={gen.isPending && gen.variables === 'weekly'} onClick={() => gen.mutate('weekly')}>
              {t('home.generateWeekly')}
            </Button>
          </>
        }
      />
      {gen.isError && <ErrorState error={gen.error} />}

      {d.setup.failingSchedules > 0 && (
        <div className="mb-4">
          <Notice tone="red" icon={<AlertTriangle className="h-4 w-4" />}>
            <Link to="/schedules" className="underline">
              {t('home.failing', { n: d.setup.failingSchedules })}
            </Link>
          </Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card title={t('home.briefing')} actions={d.briefing && <span className="text-xs text-slate-500"><When date={d.briefing.createdAt} /></span>}>
            {d.briefing ? <BriefingView b={d.briefing} /> : <EmptyState icon={<Newspaper className="h-6 w-6" />}>{t('home.briefingNone')}</EmptyState>}
          </Card>
          {d.approvals.length > 0 && (
            <Card title={t('home.approvals')}>
              <ul className="flex flex-col">{d.approvals.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul>
            </Card>
          )}
          <Card title={t('home.priorities')} actions={<Link to="/tasks" className="text-sm text-brand-600 hover:underline">{t('nav.tasks')}</Link>}>
            <TaskList tasks={d.priorities} />
          </Card>
          <Card title={t('home.upcoming')}>
            <TaskList tasks={d.upcoming} />
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          {d.alerts.length > 0 && (
            <Card title={t('home.alerts')}>
              <ul className="flex flex-col gap-2">
                {d.alerts.map((n) => (
                  <li key={n.id} className="text-sm">
                    <div className="font-medium">{n.title}</div>
                    <div className="text-slate-500">{n.body}</div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title={t('home.nextSchedule')}>
            {d.nextSchedule ? (
              <Link to="/schedules" className="flex items-start gap-2 text-sm">
                <CalendarClock className="mt-0.5 h-4 w-4 text-brand-600" />
                <div>
                  <div className="font-medium">{d.nextSchedule.name}</div>
                  <div className="text-slate-500">
                    <When date={d.nextSchedule.nextRunAt} /> · {d.nextSchedule.description}
                  </div>
                </div>
              </Link>
            ) : (
              <p className="text-sm text-slate-500">{t('common.none')}</p>
            )}
            <p className="mt-2 text-xs text-slate-500">{t('sched.serverNote')}</p>
          </Card>
        </div>
      </div>
    </div>
  );
}

function TaskList({ tasks }: { tasks: Task[] }) {
  const { t } = useI18n();
  if (!tasks.length) return <p className="text-sm text-slate-500">{t('common.none')}</p>;
  return (
    <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
      {tasks.map((task) => (
        <li key={task.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
          <StatusBadge status={task.status} />
          {(task.priority === 'urgent' || task.priority === 'high') && <Badge tone={task.priority === 'urgent' ? 'red' : 'amber'}>{t(`priority.${task.priority}`)}</Badge>}
          <span className="min-w-0 flex-1 truncate">{task.title}</span>
          {task.dueAt && (
            <span className="text-xs text-slate-500">
              <When date={task.dueAt} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function BriefingView({ b }: { b: Briefing }) {
  const { t } = useI18n();
  const sections = b.data?.sections ?? [];
  return (
    <div className="flex flex-col gap-3">
      {b.aiSummary && (
        <div className="rounded-lg bg-brand-50 p-3 dark:bg-brand-600/10">
          <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-brand-700 dark:text-brand-100">
            <Sparkles className="h-3 w-3" /> {t('home.aiPriorities')}
          </div>
          <Markdown text={b.aiSummary} />
        </div>
      )}
      {sections.length > 0 ? (
        sections.map((s, i) => (
          <div key={i}>
            <h3 className="text-sm font-semibold">{s.title}</h3>
            {s.lines.length ? (
              <ul className="mt-1 list-disc pl-5 text-sm text-slate-700 dark:text-slate-300">
                {s.lines.map((l, j) => (
                  <li key={j}>{l}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">{t('common.none')}</p>
            )}
          </div>
        ))
      ) : (
        <Markdown text={b.content} />
      )}
    </div>
  );
}
