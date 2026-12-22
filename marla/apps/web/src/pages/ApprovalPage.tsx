import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, ExternalLink, Info, X } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { resultLinks } from '../lib/links.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval } from '../lib/types.ts';
import { Button, Card, ErrorState, Notice, PageHeader, Spinner } from '../components/ui.tsx';
import { ApprovalStatusBadge, KV, When } from '../components/common.tsx';

/** Extracts human-readable text fields from the exact payload, so the person sees precisely what will be sent. */
function textFields(payload: unknown): [string, string][] {
  if (!payload || typeof payload !== 'object') return [];
  // MCP calls nest what will be sent under "arguments".
  const { arguments: args, ...own } = payload as Record<string, unknown>;
  return Object.entries({ ...own, ...(args && typeof args === 'object' ? args : {}) }).filter(
    (e): e is [string, string] => typeof e[1] === 'string' && ['message', 'body', 'content', 'text', 'comment', 'title', 'brief'].includes(e[0]),
  );
}

export default function ApprovalPage() {
  const { t } = useI18n();
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['approval', id], queryFn: () => api<Approval>(`/api/approvals/${id}`), refetchInterval: (s) => (s.state.data?.status === 'executing' ? 2000 : false) });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['approval', id] });
    void qc.invalidateQueries({ queryKey: ['approvals'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['drafts'] });
  };
  const approve = useMutation({ mutationFn: () => api(`/api/approvals/${id}/approve`, { method: 'POST' }), onSettled: invalidate });
  const reject = useMutation({ mutationFn: () => api(`/api/approvals/${id}/reject`, { method: 'POST' }), onSettled: invalidate });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data!;
  const texts = textFields(a.payload);
  const pending = a.status === 'pending';
  const expired = a.expiresAt ? new Date(a.expiresAt) < new Date() : false;

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/activity?tab=approvals" className="text-sm text-brand-600 hover:underline">
        ← {t('act.approvals')}
      </Link>
      <PageHeader title={t('appr.title')} subtitle={a.title} actions={<ApprovalStatusBadge status={a.status} />} />
      <Card>
        <dl className="divide-y divide-slate-100 dark:divide-slate-800">
          <KV k={t('appr.action')}>
            <code>{a.action}</code>
          </KV>
          <KV k={t('appr.account')}>{a.targetAccount}</KV>
          <KV k={t('appr.destination')}>{a.destination}</KV>
          <KV k={t('appr.consequences')}>
            <span className="flex items-start gap-1 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {a.consequences}
            </span>
          </KV>
          {a.expiresAt && (
            <KV k={t('appr.expires')}>
              <When date={a.expiresAt} relative={false} />
            </KV>
          )}
        </dl>
        <h2 className="mt-4 mb-2 text-sm font-semibold">{t('appr.content')}</h2>
        {texts.map(([k, v]) => (
          <div key={k} className="mb-2">
            <div className="text-xs text-slate-500">{k}</div>
            <blockquote className="rounded-lg border-l-4 border-brand-500 bg-slate-50 p-3 text-sm whitespace-pre-wrap dark:bg-slate-800">{v}</blockquote>
          </div>
        ))}
        <details open={texts.length === 0}>
          <summary className="cursor-pointer text-xs text-slate-500">JSON</summary>
          <pre className="mt-1 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(a.payload, null, 2)}</pre>
        </details>

        {pending && !expired && (
          <>
            <div className="mt-4">
              <Notice tone="blue" icon={<Info className="h-4 w-4" />}>
                {t('appr.once')}
              </Notice>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="success" loading={approve.isPending} disabled={reject.isPending} onClick={() => approve.mutate()} icon={<Check className="h-4 w-4" />}>
                {t('appr.approve')}
              </Button>
              <Button variant="danger" loading={reject.isPending} disabled={approve.isPending} onClick={() => reject.mutate()} icon={<X className="h-4 w-4" />}>
                {t('appr.reject')}
              </Button>
            </div>
          </>
        )}
        {(approve.isError || reject.isError) && <p role="alert" className="mt-3 text-sm text-red-600">{errMsg(approve.error ?? reject.error)}</p>}
        {a.error && (
          <div className="mt-4">
            <Notice tone="red">{a.error}</Notice>
          </div>
        )}
        {a.result != null && (
          <div className="mt-4">
            <h2 className="mb-1 text-sm font-semibold">{t('appr.result')}</h2>
            {resultLinks(a.result).map((u) => (
              <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="mb-2 flex items-center gap-1 text-sm break-all text-brand-600 hover:underline">
                <ExternalLink className="h-4 w-4 shrink-0" /> {u}
              </a>
            ))}
            <pre className="max-h-60 overflow-auto rounded-lg bg-slate-100 p-3 text-xs dark:bg-slate-800">{JSON.stringify(a.result, null, 2)}</pre>
          </div>
        )}
      </Card>
    </div>
  );
}
