import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Activity, Approval, AuditEntry, Run } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, PageHeader, Spinner, Tabs } from '../components/ui.tsx';
import { ActivityItem, ApprovalRow, StatusBadge, When } from '../components/common.tsx';

type Tab = 'timeline' | 'approvals' | 'audit' | 'runs';

export default function ActivityPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const runId = params.get('run');
  const tab = (params.get('tab') as Tab) || (runId ? 'runs' : 'timeline');
  const setTab = (v: Tab) => setParams({ tab: v });
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('nav.activity')} />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'timeline', label: t('act.timeline') },
          { value: 'approvals', label: t('act.approvals') },
          { value: 'runs', label: t('act.runs') },
          { value: 'audit', label: t('act.audit') },
        ]}
      />
      {tab === 'timeline' && <Timeline />}
      {tab === 'approvals' && <Approvals />}
      {tab === 'runs' && (runId ? <RunDetail id={runId} /> : <Runs />)}
      {tab === 'audit' && <Audit />}
    </div>
  );
}

function Timeline() {
  const { t } = useI18n();
  const q = useInfiniteQuery({
    queryKey: ['activity'],
    queryFn: ({ pageParam }) => api<Activity[]>(`/api/activity${pageParam ? `?before=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: '',
    getNextPageParam: (last) => (last.length === 100 ? last[last.length - 1]!.createdAt : undefined),
  });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const items = q.data!.pages.flat();
  if (!items.length) return <EmptyState>{t('common.none')}</EmptyState>;
  return (
    <Card>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">{items.map((a) => <ActivityItem key={a.id} a={a} />)}</ul>
      {q.hasNextPage && (
        <Button className="mt-3" onClick={() => void q.fetchNextPage()} loading={q.isFetchingNextPage}>
          …
        </Button>
      )}
    </Card>
  );
}

function Approvals() {
  const { t } = useI18n();
  const [status, setStatus] = useState('');
  const q = useQuery({ queryKey: ['approvals', status || 'all'], queryFn: () => api<Approval[]>(`/api/approvals${status ? `?status=${status}` : ''}`) });
  return (
    <div className="flex flex-col gap-3">
      <select aria-label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value)} className="self-start">
        <option value="">{t('common.all')}</option>
        {['pending', 'executed', 'rejected', 'failed', 'expired'].map((s) => (
          <option key={s} value={s}>
            {t(`appr.status.${s}` as never)}
          </option>
        ))}
      </select>
      {q.isLoading && <Spinner />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data?.length === 0 && <EmptyState>{t('common.none')}</EmptyState>}
      {q.data && q.data.length > 0 && (
        <Card>
          <ul className="flex flex-col">{q.data.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul>
        </Card>
      )}
    </div>
  );
}

function Runs() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['runs'], queryFn: () => api<Run[]>('/api/runs') });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data!.length) return <EmptyState>{t('common.none')}</EmptyState>;
  return (
    <Card>
      <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
        {q.data!.map((r) => (
          <li key={r.id}>
            <Link to={`/activity?tab=runs&run=${r.id}`} className="flex flex-wrap items-center gap-2 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
              <StatusBadge status={r.status} />
              <Badge>{r.trigger}</Badge>
              <span className="min-w-0 flex-1 truncate">{r.input}</span>
              <span className="text-xs text-slate-500">
                <When date={r.createdAt} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RunDetail({ id }: { id: string }) {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['run', id], queryFn: () => api<{ run: Run; activity: Activity[]; approvals: Approval[] }>(`/api/runs/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const { run, activity, approvals } = q.data!;
  return (
    <div className="flex flex-col gap-3">
      <Link to="/activity?tab=runs" className="text-sm text-brand-600 hover:underline">
        ← {t('common.back')}
      </Link>
      <Card
        title={
          <span className="flex items-center gap-2">
            <StatusBadge status={run.status} /> {run.trigger}
          </span>
        }
      >
        {run.input && <p className="text-sm whitespace-pre-wrap">{run.input}</p>}
        {run.output && <pre className="mt-2 max-h-80 overflow-auto rounded bg-slate-100 p-2 text-xs whitespace-pre-wrap dark:bg-slate-800">{run.output}</pre>}
        {run.error && <p className="mt-2 text-sm text-red-600">{run.error}</p>}
        <p className="mt-2 text-xs text-slate-500">
          {run.iterations} it. · {run.inputTokens}/{run.outputTokens} tokens · <When date={run.createdAt} relative={false} />
        </p>
      </Card>
      {approvals.length > 0 && (
        <Card title={t('act.approvals')}>
          <ul>{approvals.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul>
        </Card>
      )}
      <Card title={t('act.timeline')}>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">{activity.map((a) => <ActivityItem key={a.id} a={a} />)}</ul>
      </Card>
    </div>
  );
}

function Audit() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<AuditEntry[]>('/api/audit') });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data!.length) return <EmptyState>{t('common.none')}</EmptyState>;
  const tone = { success: 'green', failure: 'red', denied: 'amber' } as const;
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Fecha</th>
              <th className="py-2 pr-3 font-medium">Actor</th>
              <th className="py-2 pr-3 font-medium">{t('appr.action')}</th>
              <th className="py-2 pr-3 font-medium">{t('common.status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {q.data!.map((a) => (
              <tr key={a.id}>
                <td className="py-2 pr-3 text-xs whitespace-nowrap">
                  <When date={a.createdAt} relative={false} />
                </td>
                <td className="py-2 pr-3">{a.actor}</td>
                <td className="py-2 pr-3">
                  <code className="text-xs">{a.action}</code> {a.connector && <Badge>{a.connector}</Badge>}
                </td>
                <td className="py-2 pr-3">
                  <Badge tone={tone[a.result as keyof typeof tone] ?? 'slate'}>{a.result}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
