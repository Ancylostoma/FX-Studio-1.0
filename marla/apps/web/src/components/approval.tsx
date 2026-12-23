import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Pencil, ShieldCheck, X } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval } from '../lib/types.ts';
import { Button, Field } from './ui.tsx';
import { ApprovalStatusBadge, KV } from './common.tsx';

interface Part {
  key: string;
  name: string;
  value: string;
}

/** The readable parts of the exact payload, so the person sees precisely what will be sent, and can correct it. */
export function contents(payload: unknown): Part[] {
  if (!payload || typeof payload !== 'object') return [];
  // MCP calls nest what will be sent under "arguments"; web forms list their boxes under "form".
  const { arguments: args, form, ...own } = payload as Record<string, unknown>;
  if (Array.isArray(form)) return form.map((f: { ref: string; name: string; value: string }) => ({ key: f.ref, name: f.name, value: f.value }));
  return Object.entries({ ...own, ...(args && typeof args === 'object' ? args : {}) })
    .filter((e): e is [string, string] => typeof e[1] === 'string' && ['message', 'body', 'content', 'text', 'comment', 'title', 'brief'].includes(e[0]))
    .map(([key, value]) => ({ key, name: key, value }));
}

/** What will be sent and the decision about it: once, corrected, with limits for the next times, or no. */
export function ApprovalDecision({ a }: { a: Approval }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const parts = contents(a.payload);
  const [edits, setEdits] = useState<Record<string, string> | null>(null);
  const [limits, setLimits] = useState({ maxCount: 5, perDay: 1, days: 7, contains: '' });
  const changed = Object.fromEntries(parts.filter((p) => edits && edits[p.key] !== undefined && edits[p.key] !== p.value).map((p) => [p.key, edits![p.key]!]));
  const onSettled = () => {
    for (const key of ['approval', 'approvals', 'conversation', 'run', 'dashboard', 'drafts', 'control']) void qc.invalidateQueries({ queryKey: [key] });
  };
  /** What is approved is always the version on the screen: if it was corrected, the corrected one. */
  const approve = useMutation({
    mutationFn: async (how: 'approve' | 'authorize') => {
      const version = Object.keys(changed).length ? (await api<Approval>(`/api/control/approvals/${a.id}`, { method: 'PATCH', body: { version: a.version, fields: changed } })).version : a.version;
      const { contains, ...rest } = limits;
      return api(`/api/control/approvals/${a.id}/${how}`, { body: how === 'approve' ? { version } : { version, ...rest, conditions: contains.trim() ? { contains: contains.trim() } : {} } });
    },
    onSettled,
  });
  const reject = useMutation({ mutationFn: () => api(`/api/control/approvals/${a.id}/reject`, { method: 'POST' }), onSettled });
  const number = (key: 'maxCount' | 'perDay' | 'days', max: number, label: string) => (
    <Field label={label}>{(id) => <input id={id} type="number" min={1} max={max} className="w-24" value={limits[key]} onChange={(e) => setLimits({ ...limits, [key]: Number(e.target.value) })} />}</Field>
  );

  return (
    <div className="flex flex-col gap-3">
      {parts.map((p) =>
        edits ? (
          <Field key={p.key} label={p.name}>
            {(id) => <textarea id={id} rows={Math.min(10, 2 + p.value.split('\n').length)} value={edits[p.key] ?? p.value} onChange={(e) => setEdits({ ...edits, [p.key]: e.target.value })} />}
          </Field>
        ) : (
          <div key={p.key}>
            <div className="text-xs text-slate-500">{p.name}</div>
            <blockquote className="max-h-48 overflow-auto rounded-lg border-l-4 border-brand-500 bg-white p-2 text-sm whitespace-pre-wrap dark:bg-slate-900">{p.value}</blockquote>
          </div>
        ),
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="success" loading={approve.isPending} disabled={reject.isPending} onClick={() => approve.mutate('approve')} icon={<Check className="h-4 w-4" />}>
          {t('appr.approve')}
        </Button>
        {parts.length > 0 && !edits && (
          <Button disabled={approve.isPending || reject.isPending} onClick={() => setEdits({})} icon={<Pencil className="h-4 w-4" />}>
            {t('appr.edit')}
          </Button>
        )}
        <Button variant="danger" loading={reject.isPending} disabled={approve.isPending} onClick={() => reject.mutate()} icon={<X className="h-4 w-4" />}>
          {t('appr.reject')}
        </Button>
      </div>
      {a.risk === 'sensitive' ? (
        <p className="text-xs text-slate-600 dark:text-slate-300">{t('appr.sensitive')}</p>
      ) : (
        <details className="text-sm">
          <summary className="cursor-pointer">{t('appr.limits')}</summary>
          <form
            className="mt-2 flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              approve.mutate('authorize');
            }}
          >
            <p className="text-xs text-slate-600 dark:text-slate-300">{t('appr.limitsWhat')}</p>
            <div className="flex flex-wrap gap-3">
              {number('maxCount', 200, t('appr.maxCount'))}
              {number('perDay', 200, t('appr.perDay'))}
              {number('days', 90, t('appr.days'))}
            </div>
            <Field label={t('appr.contains')}>{(id) => <input id={id} maxLength={200} value={limits.contains} onChange={(e) => setLimits({ ...limits, contains: e.target.value })} />}</Field>
            <Button type="submit" loading={approve.isPending} disabled={reject.isPending}>
              {t('appr.authorize')}
            </Button>
          </form>
        </details>
      )}
      {approve.isPending && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{t('appr.running')}</p>}
      {(approve.isError || reject.isError) && <p role="alert" className="text-sm text-red-600">{errMsg(approve.error ?? reject.error)}</p>}
    </div>
  );
}

/** Where it goes, what for and how sure it is. */
export function ApprovalFacts({ a }: { a: Approval }) {
  const { t } = useI18n();
  return (
    <dl className="divide-y divide-slate-100 dark:divide-slate-800">
      <KV k={t('appr.destination')}>{a.destination}</KV>
      <KV k={t('appr.account')}>{a.targetAccount}</KV>
      {a.why && <KV k={t('appr.why')}>{a.why}</KV>}
      <KV k={t('appr.consequences')}>{a.consequences}</KV>
      {!!a.permissions?.length && <KV k={t('appr.permissions')}>{a.permissions.join(', ')}</KV>}
      <KV k={t('appr.way')}>
        {t(a.supported === false ? 'appr.byPage' : 'appr.official')} {t(a.verifiable === false ? 'appr.notVerifiable' : 'appr.isVerifiable')}
      </KV>
    </dl>
  );
}

/** An action waiting for the person's decision, offered inside the conversation or the mission that asked for it. */
export function ApprovalCard({ a, facts }: { a: Approval; facts?: boolean }) {
  const { t } = useI18n();
  return (
    <section aria-label={a.title} className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 dark:border-amber-600 dark:bg-slate-800">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-amber-700 dark:text-amber-300" aria-hidden />
        <h2 className="flex-1 text-sm font-semibold">{a.title}</h2>
        <ApprovalStatusBadge status={a.status} />
      </div>
      <div className="mb-3">{facts ? <ApprovalFacts a={a} /> : <p className="text-xs text-slate-600 dark:text-slate-300">{a.consequences}</p>}</div>
      {a.status === 'executing' ? <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{t('appr.running')}</p> : <ApprovalDecision key={a.version} a={a} />}
      <Link to={`/approvals/${a.id}`} className="mt-2 inline-block text-xs text-brand-600 hover:underline">
        {t('appr.details')}
      </Link>
    </section>
  );
}
