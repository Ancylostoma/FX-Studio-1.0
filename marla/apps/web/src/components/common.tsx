import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { TaskStatus } from '@marla/shared';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import { splitLinks } from '../lib/links.ts';
import { fmtDate, relTime, splitProvenance } from '../lib/format.ts';
import type { Activity, Approval } from '../lib/types.ts';
import { Badge, type Tone } from './ui.tsx';

const statusTone: Record<string, Tone> = {
  pending: 'slate',
  running: 'blue',
  awaiting_approval: 'amber',
  completed: 'green',
  failed: 'red',
  paused: 'violet',
};

export function StatusBadge({ status }: { status: TaskStatus | string }) {
  const { t } = useI18n();
  const key = `status.${status}` as MessageKey;
  return <Badge tone={statusTone[status] ?? 'slate'}>{t(key) === key ? status : t(key)}</Badge>;
}

const approvalTone: Record<string, Tone> = {
  pending: 'amber',
  approved: 'blue',
  executing: 'blue',
  executed: 'green',
  rejected: 'slate',
  failed: 'red',
  expired: 'slate',
};

export function ApprovalStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  const key = `appr.status.${status}` as MessageKey;
  return <Badge tone={approvalTone[status] ?? 'slate'}>{t(key) === key ? status : t(key)}</Badge>;
}

export function When({ date, relative = true }: { date: string | null | undefined; relative?: boolean }) {
  const { locale } = useI18n();
  if (!date) return <span>—</span>;
  return (
    <time dateTime={date} title={fmtDate(date, locale)}>
      {relative ? relTime(date, locale) : fmtDate(date, locale)}
    </time>
  );
}

const provTone: Record<string, Tone> = { verified: 'green', user: 'blue', assumption: 'amber', suggestion: 'violet' };
const provKey: Record<string, MessageKey> = { verified: 'prov.verified', user: 'prov.user', assumption: 'prov.assumption', suggestion: 'prov.suggestion' };

/** Renders assistant text with provenance labels as colored badges (verified / user-provided / assumption / suggestion). */
function Linkified({ text }: { text: string }) {
  return splitLinks(text).map((p, i) =>
    p.href ? (
      <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="break-all text-brand-600 underline">
        {p.text}
      </a>
    ) : (
      p.text
    ),
  );
}

export function ProvenanceText({ text }: { text: string }) {
  const { t } = useI18n();
  const segments = splitProvenance(text);
  return (
    <div className="text-sm leading-relaxed whitespace-pre-wrap">
      {segments.map((s, i) => {
        const showBadge = s.provenance && segments[i - 1]?.provenance !== s.provenance;
        return (
          <span key={i}>
            {showBadge && (
              <span className="mr-1 align-middle">
                <Badge tone={provTone[s.provenance!] ?? 'slate'}>{t(provKey[s.provenance!]!)}</Badge>
              </span>
            )}
            <Linkified text={s.text} />
          </span>
        );
      })}
    </div>
  );
}

export function ProvenanceLegend() {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
      <span>{t('assistant.legend')}:</span>
      {Object.keys(provKey).map((k) => (
        <Badge key={k} tone={provTone[k]}>
          {t(provKey[k]!)}
        </Badge>
      ))}
    </div>
  );
}

export function ActivityItem({ a }: { a: Activity }) {
  const { t } = useI18n();
  const tone: Tone = a.type.startsWith('error') || a.type.endsWith('.failed') ? 'red' : a.requiresApproval ? 'amber' : a.type.startsWith('tool') ? 'blue' : 'slate';
  return (
    <li className="flex gap-3 py-2">
      <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-500" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={tone}>{a.type}</Badge>
          {a.connector && <Badge>{a.connector}</Badge>}
          {a.requiresApproval && <Badge tone="amber">{t('act.requiresApproval')}</Badge>}
          <span className="text-xs text-slate-500">
            <When date={a.createdAt} />
          </span>
        </div>
        <p className="mt-0.5 text-sm break-words">{a.summary}</p>
        {a.dataAccessed && <p className="text-xs text-slate-500">{a.dataAccessed}</p>}
      </div>
    </li>
  );
}

export function ApprovalRow({ a }: { a: Approval }) {
  return (
    <li>
      <Link to={`/approvals/${a.id}`} className="flex flex-wrap items-center gap-2 rounded-lg p-2 hover:bg-slate-50 dark:hover:bg-slate-800">
        <ApprovalStatusBadge status={a.status} />
        <span className="flex-1 text-sm font-medium">{a.title}</span>
        <span className="text-xs text-slate-500">
          {a.targetAccount} · <When date={a.createdAt} />
        </span>
      </Link>
    </li>
  );
}

export function KV({ k, children }: { k: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-1 py-1.5 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm font-medium text-slate-500">{k}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}
