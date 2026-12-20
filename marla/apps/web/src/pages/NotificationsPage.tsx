import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Notification } from '../lib/types.ts';
import { Badge, Button, EmptyState, ErrorState, PageHeader, Spinner, Toggle } from '../components/ui.tsx';
import { When } from '../components/common.tsx';

const kindTone = { alert: 'red', error: 'red', deadline: 'amber', approval: 'violet', info: 'blue' } as const;

export default function NotificationsPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const q = useQuery({ queryKey: ['notifications', unreadOnly], queryFn: () => api<{ items: Notification[]; unread: number }>(`/api/notifications${unreadOnly ? '?unread=true' : ''}`) });
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['notifications'] });
  const read = useMutation({ mutationFn: (id: string) => api(`/api/notifications/${id}/read`, { method: 'POST' }), onSuccess: invalidate });
  const readAll = useMutation({ mutationFn: () => api('/api/notifications/read-all', { method: 'POST' }), onSuccess: invalidate });

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={t('nav.notifications')}
        actions={
          <Button onClick={() => readAll.mutate()} loading={readAll.isPending} disabled={!q.data?.unread} icon={<CheckCheck className="h-4 w-4" />}>
            {t('notif.readAll')}
          </Button>
        }
      />
      <div className="mb-3">
        <Toggle checked={unreadOnly} onChange={setUnreadOnly} label={`${t('notif.unread')} (${q.data?.unread ?? 0})`} />
      </div>
      {q.isLoading && <Spinner />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data?.items.length === 0 && <EmptyState icon={<Bell className="h-6 w-6" />}>{t('common.none')}</EmptyState>}
      <ul className="flex flex-col gap-2">
        {q.data?.items.map((n) => {
          const internal = n.link?.startsWith('/') ? n.link : null;
          const body = (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {!n.readAt && <span className="h-2 w-2 rounded-full bg-brand-600" aria-label={t('notif.unread')} />}
                <Badge tone={kindTone[n.kind as keyof typeof kindTone] ?? 'slate'}>{n.kind}</Badge>
                {n.important && <Badge tone="red">!</Badge>}
                <span className="font-medium">{n.title}</span>
                <span className="ml-auto text-xs text-slate-500">
                  <When date={n.createdAt} />
                </span>
              </div>
              {n.body && <p className="mt-1 text-sm whitespace-pre-wrap text-slate-600 dark:text-slate-400">{n.body}</p>}
            </>
          );
          const cls = `block rounded-xl border p-3 ${n.readAt ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900' : 'border-brand-200 bg-brand-50/60 dark:border-brand-700 dark:bg-brand-600/10'}`;
          return (
            <li key={n.id}>
              {internal ? (
                <Link to={internal} className={cls} onClick={() => !n.readAt && read.mutate(n.id)}>
                  {body}
                </Link>
              ) : n.link && /^https:\/\//.test(n.link) ? (
                <a href={n.link} target="_blank" rel="noopener noreferrer" className={cls} onClick={() => !n.readAt && read.mutate(n.id)}>
                  {body}
                </a>
              ) : (
                <div className={cls}>
                  {body}
                  {!n.readAt && (
                    <button type="button" className="mt-1 text-xs text-brand-600 hover:underline" onClick={() => read.mutate(n.id)}>
                      ✓
                    </button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
