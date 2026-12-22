import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck, X } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval } from '../lib/types.ts';
import { Button } from './ui.tsx';
import { ApprovalStatusBadge } from './common.tsx';

/** Extracts human-readable text fields from the exact payload, so the person sees precisely what will be sent. */
export function textFields(payload: unknown): [string, string][] {
  if (!payload || typeof payload !== 'object') return [];
  // MCP calls nest what will be sent under "arguments".
  const { arguments: args, ...own } = payload as Record<string, unknown>;
  return Object.entries({ ...own, ...(args && typeof args === 'object' ? args : {}) }).filter(
    (e): e is [string, string] => typeof e[1] === 'string' && ['message', 'body', 'content', 'text', 'comment', 'title', 'brief'].includes(e[0]),
  );
}

export function ApprovalButtons({ id }: { id: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const onSettled = () => {
    for (const key of ['approval', 'approvals', 'conversation', 'run', 'dashboard', 'drafts']) void qc.invalidateQueries({ queryKey: [key] });
  };
  const approve = useMutation({ mutationFn: () => api(`/api/approvals/${id}/approve`, { method: 'POST' }), onSettled });
  const reject = useMutation({ mutationFn: () => api(`/api/approvals/${id}/reject`, { method: 'POST' }), onSettled });
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="success" loading={approve.isPending} disabled={reject.isPending} onClick={() => approve.mutate()} icon={<Check className="h-4 w-4" />}>
          {t('appr.approve')}
        </Button>
        <Button variant="danger" loading={reject.isPending} disabled={approve.isPending} onClick={() => reject.mutate()} icon={<X className="h-4 w-4" />}>
          {t('appr.reject')}
        </Button>
      </div>
      {approve.isPending && <p role="status" className="mt-2 text-sm text-slate-600 dark:text-slate-300">{t('appr.running')}</p>}
      {(approve.isError || reject.isError) && <p role="alert" className="mt-2 text-sm text-red-600">{errMsg(approve.error ?? reject.error)}</p>}
    </>
  );
}

/** An action waiting for the person's decision, offered inside the conversation that asked for it. */
export function ApprovalCard({ a }: { a: Approval }) {
  const { t } = useI18n();
  return (
    <section aria-label={a.title} className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 dark:border-amber-600 dark:bg-slate-800">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-amber-700 dark:text-amber-300" aria-hidden />
        <h2 className="flex-1 text-sm font-semibold">{a.title}</h2>
        <ApprovalStatusBadge status={a.status} />
      </div>
      {textFields(a.payload).map(([k, v]) => (
        <blockquote key={k} className="mb-2 max-h-48 overflow-auto rounded-lg border-l-4 border-brand-500 bg-white p-2 text-sm whitespace-pre-wrap dark:bg-slate-900">{v}</blockquote>
      ))}
      <p className="mb-2 text-xs text-slate-600 dark:text-slate-300">{a.consequences}</p>
      {a.status === 'executing' ? <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{t('appr.running')}</p> : <ApprovalButtons id={a.id} />}
      <Link to={`/approvals/${a.id}`} className="mt-2 inline-block text-xs text-brand-600 hover:underline">
        {t('appr.details')}
      </Link>
    </section>
  );
}
