import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Info } from 'lucide-react';
import { api } from '../lib/api.ts';
import { resultLinks } from '../lib/links.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval } from '../lib/types.ts';
import { Card, ErrorState, Notice, PageHeader, Spinner } from '../components/ui.tsx';
import { ApprovalStatusBadge, KV, When } from '../components/common.tsx';
import { ApprovalDecision, ApprovalFacts, contents } from '../components/approval.tsx';
import { CampaignCard, isCampaign } from '../components/campaign.tsx';
import { publicationIdOf, PublicationOf } from '../components/publication.tsx';

export default function ApprovalPage() {
  const { t } = useI18n();
  const { id } = useParams();
  const q = useQuery({ queryKey: ['approval', id], queryFn: () => api<Approval>(`/api/approvals/${id}`), refetchInterval: (s) => (s.state.data?.status === 'executing' ? 2000 : false) });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const a = q.data!;
  const parts = contents(a.payload);
  const pending = a.status === 'pending';
  const expired = a.expiresAt ? new Date(a.expiresAt) < new Date() : false;

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/activity?tab=approvals" className="text-sm text-brand-600 hover:underline">
        ← {t('act.approvals')}
      </Link>
      <PageHeader title={t('appr.title')} subtitle={a.title} actions={<ApprovalStatusBadge status={a.status} />} />
      <Card>
        <ApprovalFacts a={a} />
        <dl className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          <KV k={t('appr.action')}>
            <code>{a.action}</code>
          </KV>
          {a.expiresAt && (
            <KV k={t('appr.expires')}>
              <When date={a.expiresAt} relative={false} />
            </KV>
          )}
        </dl>
        <h2 className="mt-4 mb-2 text-sm font-semibold">{t('appr.content')}</h2>
        {pending && !expired ? (
          publicationIdOf(a) ? <PublicationOf approval={a} instead={<ApprovalDecision key={a.version} a={a} />} /> : isCampaign(a) ? <CampaignCard key={a.version} a={a} /> : <ApprovalDecision key={a.version} a={a} />
        ) : (
          parts.map((p) => (
            <div key={p.key} className="mb-2">
              <div className="text-xs text-slate-500">{p.name}</div>
              <blockquote className="rounded-lg border-l-4 border-brand-500 bg-slate-50 p-3 text-sm whitespace-pre-wrap dark:bg-slate-800">{p.value}</blockquote>
            </div>
          ))
        )}
        <details className="mt-4" open={parts.length === 0}>
          <summary className="cursor-pointer text-xs text-slate-500">JSON</summary>
          <pre className="mt-1 max-h-80 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(a.payload, null, 2)}</pre>
        </details>

        {pending && !expired && (
          <div className="mt-4">
            <Notice tone="blue" icon={<Info className="h-4 w-4" />}>
              {t('appr.once')}
            </Notice>
          </div>
        )}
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
