import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ClipboardCopy, ExternalLink, FileUp, MessageSquareReply, Plug, Plus, Sparkles, Trash2, Users, XCircle } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { connectExtension, hasExtension } from '../lib/extension.ts';
import { isNative } from '../lib/platform.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Connector, Draft } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Markdown, Notice, PageHeader, Spinner, Tabs } from '../components/ui.tsx';
import { When } from '../components/common.tsx';

interface Capability {
  status: 'available' | 'not_supported';
  reason: string;
}
const MEMBERSHIPS = ['member', 'requested', 'to_join'] as const;
type Membership = (typeof MEMBERSHIPS)[number];
interface Group {
  id: string;
  name: string;
  url: string;
  mode: string;
  notes: string | null;
  monitor: boolean;
  membership: Membership;
  lastReviewAt: string | null;
  stats: { total: number; openQuestions: number; urgent: number };
  capabilities: { official: Capability; assisted: Capability; import: Capability };
}
interface Item {
  id: string;
  kind: string;
  author: string | null;
  content: string;
  url: string | null;
  postedAt: string | null;
  source: string;
  category: string | null;
  isQuestion: boolean;
  answered: boolean;
  urgent: boolean;
  flagged: boolean;
  flagReason: string | null;
  repeatOf: string | null;
  createdAt: string;
}

type Filter = 'all' | 'unanswered' | 'urgent' | 'flagged';

/** Parses pasted text: posts separated by blank lines, optional "Author: text" prefix. */
export function parsePasted(text: string) {
  return text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .slice(0, 200)
    .map((block) => {
      const m = /^([^:\n]{2,60}):\s+([\s\S]+)$/.exec(block);
      return m && !/^https?$/i.test(m[1]!) ? { author: m[1]!.trim(), content: m[2]!.trim() } : { content: block };
    });
}

export default function FacebookPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const groups = useQuery({ queryKey: ['fb-groups'], queryFn: () => api<Group[]>('/api/facebook/groups') });
  const [selected, setSelected] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [membership, setMembership] = useState<Membership>('member');
  const add = useMutation({
    mutationFn: () => api<Group>('/api/facebook/groups', { body: { name, url, membership } }),
    onSuccess: (g) => {
      setName('');
      setUrl('');
      setSelected(g.id);
      void qc.invalidateQueries({ queryKey: ['fb-groups'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/facebook/groups/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setSelected(null);
      void qc.invalidateQueries({ queryKey: ['fb-groups'] });
    },
  });
  const current = groups.data?.find((g) => g.id === selected) ?? groups.data?.[0];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('nav.facebook')} />
      <div className="mb-4">
        <Notice tone="amber" icon={<AlertTriangle className="h-4 w-4" />}>
          {t('fb.honest')}
        </Notice>
      </div>
      {!isNative && <ExtensionCard />}
      <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
        <div className="flex flex-col gap-4">
          <FindGroups />
          <Card title={t('fb.groups')}>
            {groups.isLoading && <Spinner />}
            {groups.isError && <ErrorState error={groups.error} onRetry={() => void groups.refetch()} />}
            <ul className="flex flex-col gap-1">
              {groups.data?.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(g.id)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm ${current?.id === g.id ? 'bg-brand-50 dark:bg-brand-600/20' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                  >
                    <div className="font-medium">{g.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {g.membership === 'member' ? <Badge tone="blue">{t('fb.capAssisted')}</Badge> : <Badge>{t(`fb.member.${g.membership}`)}</Badge>}
                      {g.stats.openQuestions > 0 && <Badge tone="amber">{g.stats.openQuestions} ?</Badge>}
                      {g.stats.urgent > 0 && <Badge tone="red">{g.stats.urgent} !</Badge>}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
            <form
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                add.mutate();
              }}
              className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800"
            >
              <Field label={t('common.name')}>{(id) => <input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}</Field>
              <Field label={t('fb.groupUrl')}>{(id) => <input id={id} type="url" required placeholder="https://facebook.com/groups/…" value={url} onChange={(e) => setUrl(e.target.value)} />}</Field>
              <MembershipSelect value={membership} onChange={setMembership} />
              {add.isError && <p className="text-xs text-red-600">{errMsg(add.error)}</p>}
              <Button type="submit" loading={add.isPending} icon={<Plus className="h-4 w-4" />}>
                {t('fb.addGroup')}
              </Button>
            </form>
          </Card>
          <PagesCard />
        </div>
        <div className="min-w-0">
          {current ? (
            <GroupView key={current.id} group={current} onDelete={() => window.confirm(t('common.confirm')) && remove.mutate(current.id)} />
          ) : (
            !groups.isLoading && <EmptyState icon={<Users className="h-6 w-6" />}>{t('common.none')}</EmptyState>
          )}
        </div>
      </div>
    </div>
  );
}

/** The panel of the Chrome extension works next to Facebook, with a key that only opens that panel. */
function ExtensionCard() {
  const { t } = useI18n();
  const connect = useMutation({ mutationFn: async () => connectExtension((await api<{ token: string }>('/api/extension/connect', { method: 'POST' })).token) });
  return (
    <div className="mb-4">
      <Card title={t('fb.ext')}>
        <p className="text-sm text-slate-600 dark:text-slate-400">{t('fb.extWhat')}</p>
        {hasExtension() ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="primary" loading={connect.isPending} onClick={() => connect.mutate()} icon={<Plug className="h-4 w-4" />}>
              {t('fb.extConnect')}
            </Button>
            <p role="status" className={`text-sm ${connect.data ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
              {connect.isError ? errMsg(connect.error) : connect.data === true ? t('fb.extDone') : connect.data === false ? t('fb.extOld') : ''}
            </p>
          </div>
        ) : (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-medium">{t('fb.extInstall')}</summary>
            <p className="mt-1 text-slate-600 dark:text-slate-400">{t('ads.extensionHow')}</p>
          </details>
        )}
        <p className="mt-3 text-xs text-slate-500">{t('fb.extRisk')}</p>
      </Card>
    </div>
  );
}

/** Facebook has no official group search either: this opens its own, with the person's account. */
function FindGroups() {
  const { t } = useI18n();
  const [topic, setTopic] = useState('');
  return (
    <Card title={t('fb.find')}>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          window.open(`https://www.facebook.com/search/groups/?q=${encodeURIComponent(topic.trim())}`, '_blank', 'noopener,noreferrer');
        }}
      >
        <Field label={t('fb.findTopic')} hint={t('fb.findHint')}>
          {(id) => <input id={id} required value={topic} onChange={(e) => setTopic(e.target.value)} />}
        </Field>
        <Button type="submit" icon={<ExternalLink className="h-4 w-4" />}>
          {t('fb.findOpen')}
        </Button>
      </form>
    </Card>
  );
}

function MembershipSelect({ value, onChange }: { value: Membership; onChange: (m: Membership) => void }) {
  const { t } = useI18n();
  return (
    <Field label={t('fb.membership')}>
      {(id) => (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value as Membership)}>
          {MEMBERSHIPS.map((m) => (
            <option key={m} value={m}>
              {t(`fb.member.${m}`)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** The way into a group: the person asks to join and Juanita writes the answers it needs. */
function JoinCard({ group }: { group: Group }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [questions, setQuestions] = useState('');
  const [about, setAbout] = useState('');
  const [copied, setCopied] = useState<number | null>(null);
  const save = useMutation({ mutationFn: (membership: Membership) => api(`/api/facebook/groups/${group.id}`, { method: 'PATCH', body: { membership } }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['fb-groups'] }) });
  const write = useMutation({ mutationFn: () => api<{ answers: { question: string; answer: string }[] }>(`/api/facebook/groups/${group.id}/join-answers`, { body: { questions, about } }) });
  return (
    <Card title={t('fb.join')}>
      <ol className="flex list-decimal flex-col gap-4 pl-5 text-sm">
        <li>
          <p>{t('fb.join1')}</p>
          <a href={group.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-brand-600 hover:underline">
            <ExternalLink className="h-4 w-4" /> {t('fb.openGroup')}
          </a>
        </li>
        <li>
          <p>{t('fb.join2')}</p>
          <form
            className="mt-2 flex flex-col gap-3"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              write.mutate();
            }}
          >
            <Field label={t('fb.questions')}>{(id) => <textarea id={id} rows={3} required minLength={3} value={questions} onChange={(e) => setQuestions(e.target.value)} />}</Field>
            <Field label={t('fb.about')} hint={t('fb.aboutHint')}>
              {(id) => <textarea id={id} rows={2} value={about} onChange={(e) => setAbout(e.target.value)} />}
            </Field>
            <div>
              <Button type="submit" loading={write.isPending} icon={<Sparkles className="h-4 w-4" />}>
                {t('fb.writeAnswers')}
              </Button>
            </div>
          </form>
          {write.isError && <p className="mt-2 text-red-600">{errMsg(write.error)}</p>}
          {write.data && (
            <div className="mt-3 flex flex-col gap-3">
              <p className="text-xs text-slate-500">{t('fb.answersCheck')}</p>
              {write.data.answers.map((a, i) => (
                <div key={i} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  {a.question && <p className="font-medium">{a.question}</p>}
                  <p className="mt-1 whitespace-pre-wrap">{a.answer}</p>
                  <Button size="sm" className="mt-2" icon={<ClipboardCopy className="h-3.5 w-3.5" />} onClick={() => void navigator.clipboard.writeText(a.answer).then(() => setCopied(i))}>
                    {copied === i ? t('common.copied') : t('fb.copyAnswer')}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </li>
        <li>
          <p>{t('fb.join3')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {group.membership === 'to_join' && (
              <Button size="sm" loading={save.isPending && save.variables === 'requested'} onClick={() => save.mutate('requested')}>
                {t('fb.member.requested')}
              </Button>
            )}
            <Button size="sm" variant="primary" loading={save.isPending && save.variables === 'member'} onClick={() => save.mutate('member')}>
              {t('fb.member.member')}
            </Button>
          </div>
          {save.isError && <p className="mt-2 text-red-600">{errMsg(save.error)}</p>}
        </li>
      </ol>
    </Card>
  );
}

function CapabilityRow({ label, cap }: { label: string; cap: Capability }) {
  const { t } = useI18n();
  const ok = cap.status === 'available';
  return (
    <li className="flex items-start gap-2 text-sm">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />}
      <div>
        <span className="font-medium">{label}: </span>
        <span className={ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>{ok ? t('fb.available') : t('fb.notSupported')}</span>
        <p className="text-xs text-slate-500">{cap.reason}</p>
      </div>
    </li>
  );
}

function GroupView({ group, onDelete }: { group: Group; onDelete: () => void }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'items' | 'paste' | 'import' | 'drafts' | 'summary'>('items');
  return (
    <div className="flex flex-col gap-4">
      <Card
        title={group.name}
        actions={
          <>
            <a href={group.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline">
              <ExternalLink className="h-4 w-4" /> {t('fb.openGroup')}
            </a>
            <Button size="sm" variant="ghost" onClick={onDelete} aria-label={t('common.delete')} icon={<Trash2 className="h-4 w-4" />} />
          </>
        }
      >
        <ul className="grid gap-2 sm:grid-cols-3">
          <CapabilityRow label={t('fb.capOfficial')} cap={group.capabilities.official} />
          <CapabilityRow label={t('fb.capAssisted')} cap={group.capabilities.assisted} />
          <CapabilityRow label={t('fb.capImport')} cap={group.capabilities.import} />
        </ul>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <span>
            {t('fb.total')}: <strong>{group.stats.total}</strong>
          </span>
          <span>
            {t('fb.openQuestions')}: <strong>{group.stats.openQuestions}</strong>
          </span>
          <span>
            {t('fb.urgent')}: <strong>{group.stats.urgent}</strong>
          </span>
        </div>
      </Card>
      {group.membership !== 'member' && <JoinCard key={group.id} group={group} />}
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'items', label: t('fb.total') },
          { value: 'paste', label: t('fb.paste') },
          { value: 'import', label: t('fb.import') },
          { value: 'drafts', label: t('fb.drafts') },
          { value: 'summary', label: t('fb.summary') },
        ]}
      />
      {tab === 'items' && <ItemsView group={group} />}
      {tab === 'paste' && <PasteView group={group} onDone={() => setTab('items')} />}
      {tab === 'import' && <ImportView group={group} onDone={() => setTab('items')} />}
      {tab === 'drafts' && <GroupDrafts group={group} />}
      {tab === 'summary' && <SummaryView group={group} />}
    </div>
  );
}

function ItemsView({ group }: { group: Group }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<Filter>('unanswered');
  const items = useQuery({ queryKey: ['fb-items', group.id, filter], queryFn: () => api<Item[]>(`/api/facebook/groups/${group.id}/items?filter=${filter}`) });
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['fb-items', group.id] });
    void qc.invalidateQueries({ queryKey: ['fb-groups'] });
  };
  const patch = useMutation({ mutationFn: ({ id, data }: { id: string; data: Partial<Item> }) => api(`/api/facebook/items/${id}`, { method: 'PATCH', body: data }), onSuccess: invalidate });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/facebook/items/${id}`, { method: 'DELETE' }), onSuccess: invalidate });
  const drafts = useMutation({
    mutationFn: (id: string) => api<Draft[]>(`/api/facebook/items/${id}/reply-drafts`, { body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['drafts'] }),
  });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtro">
        {(['all', 'unanswered', 'urgent', 'flagged'] as Filter[]).map((f) => (
          <Button key={f} size="sm" variant={filter === f ? 'primary' : 'secondary'} onClick={() => setFilter(f)} aria-pressed={filter === f}>
            {t(`fb.filter.${f}`)}
          </Button>
        ))}
      </div>
      {drafts.isError && <ErrorState error={drafts.error} />}
      {drafts.isSuccess && <Notice tone="green">{t('fb.drafts')}: {drafts.data.length} ✓</Notice>}
      {items.isLoading && <Spinner />}
      {items.isError && <ErrorState error={items.error} onRetry={() => void items.refetch()} />}
      {items.data?.length === 0 && <EmptyState>{t('common.none')}</EmptyState>}
      <ul className="flex flex-col gap-2">
        {items.data?.map((i) => (
          <li key={i.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium">{i.author ?? '—'}</span>
              {i.category && <Badge>{i.category}</Badge>}
              {i.isQuestion && <Badge tone="blue">{t('fb.question')}</Badge>}
              {i.urgent && <Badge tone="red">{t('fb.urgent')}</Badge>}
              {i.repeatOf && <Badge tone="violet">{t('fb.repeat')}</Badge>}
              {i.flagged && <Badge tone="amber" title={i.flagReason ?? undefined}>{t('fb.flagged')}</Badge>}
              {i.answered && <Badge tone="green">{t('fb.answered')}</Badge>}
              <Badge>{i.source}</Badge>
              <span className="text-slate-500">
                <When date={i.postedAt ?? i.createdAt} />
              </span>
            </div>
            <p className="text-sm whitespace-pre-wrap">{i.content}</p>
            {i.flagReason && <p className="mt-1 text-xs text-amber-700">{i.flagReason}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" loading={drafts.isPending && drafts.variables === i.id} onClick={() => drafts.mutate(i.id)} icon={<Sparkles className="h-3.5 w-3.5" />}>
                {t('fb.drafts')}
              </Button>
              {!i.answered && (
                <Button size="sm" onClick={() => patch.mutate({ id: i.id, data: { answered: true } })} icon={<CheckCircle2 className="h-3.5 w-3.5" />}>
                  {t('fb.markAnswered')}
                </Button>
              )}
              {i.url && (
                <a href={i.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-600 hover:underline">
                  <ExternalLink className="h-3.5 w-3.5" /> {t('common.open')}
                </a>
              )}
              <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => del.mutate(i.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PasteView({ group, onDone }: { group: Group; onDone: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const parsed = parsePasted(text);
  const send = useMutation({
    mutationFn: () => api<{ created: number; duplicates: number }>(`/api/facebook/groups/${group.id}/items`, { body: { items: parsed } }),
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: ['fb-items', group.id] });
      void qc.invalidateQueries({ queryKey: ['fb-groups'] });
      onDone();
    },
  });
  return (
    <Card>
      <Field label={t('fb.paste')} hint={t('fb.pasteHint')}>
        {(id) => <textarea id={id} rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Ana: ¿Alguien sabe a qué hora abre la oficina?\n\nLuis: Perdí mi perro cerca del parque, es urgente'} />}
      </Field>
      {send.isError && <p className="mt-2 text-sm text-red-600">{errMsg(send.error)}</p>}
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-xs text-slate-500">{parsed.length} {t('fb.total').toLowerCase()}</span>
        <Button variant="primary" disabled={!parsed.length} loading={send.isPending} onClick={() => send.mutate()}>
          {t('fb.analyze')}
        </Button>
      </div>
    </Card>
  );
}

function ImportView({ group, onDone }: { group: Group; onDone: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const send = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('authorized', String(authorized)); // must precede the file part
      form.append('file', file!);
      return api<{ created: number; duplicates: number; parsed: number }>(`/api/facebook/groups/${group.id}/import`, { form });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fb-items', group.id] });
      void qc.invalidateQueries({ queryKey: ['fb-groups'] });
    },
  });
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <Field label={t('fb.import')} hint={t('fb.importHint')}>
          {(id) => <input id={id} type="file" accept=".json,.csv,.txt,.md,application/json,text/csv,text/plain" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
        </Field>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} className="mt-0.5" />
          <span>{t('fb.authorized')}</span>
        </label>
        {send.isError && <p className="text-sm text-red-600">{errMsg(send.error)}</p>}
        {send.isSuccess && (
          <Notice tone="green">
            {send.data.parsed} → {send.data.created} ✓ ({send.data.duplicates} dup.)
            <button type="button" className="ml-2 underline" onClick={onDone}>
              {t('fb.total')}
            </button>
          </Notice>
        )}
        <Button variant="primary" disabled={!file || !authorized} loading={send.isPending} onClick={() => send.mutate()} icon={<FileUp className="h-4 w-4" />}>
          {t('fb.import')}
        </Button>
      </div>
    </Card>
  );
}

function GroupDrafts({ group }: { group: Group }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const drafts = useQuery({ queryKey: ['drafts', 'facebook'], queryFn: () => api<Draft[]>('/api/drafts') });
  const items = useQuery({ queryKey: ['fb-items', group.id, 'all'], queryFn: () => api<Item[]>(`/api/facebook/groups/${group.id}/items?filter=all`) });
  const ids = new Set(items.data?.map((i) => i.id));
  const mine = (drafts.data ?? []).filter((d) => d.kind === 'facebook_reply' && d.targetId && ids.has(d.targetId));
  const [copied, setCopied] = useState<string | null>(null);
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['drafts'] });
    void qc.invalidateQueries({ queryKey: ['fb-items', group.id] });
    void qc.invalidateQueries({ queryKey: ['fb-groups'] });
  };
  const save = useMutation({ mutationFn: ({ id, content }: { id: string; content: string }) => api(`/api/drafts/${id}`, { method: 'PATCH', body: { content } }), onSuccess: invalidate });
  const published = useMutation({ mutationFn: (id: string) => api(`/api/drafts/${id}/mark-published`, { body: {} }), onSuccess: invalidate });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/drafts/${id}`, { method: 'DELETE' }), onSuccess: invalidate });

  const copyAndOpen = async (d: Draft) => {
    try {
      await navigator.clipboard.writeText(d.content);
      setCopied(d.id);
    } catch {
      /* clipboard may be unavailable; the user can still select the text */
    }
    const target = items.data?.find((i) => i.id === d.targetId)?.url ?? group.url;
    window.open(target, '_blank', 'noopener,noreferrer');
  };

  if (drafts.isLoading || items.isLoading) return <Spinner />;
  if (drafts.isError) return <ErrorState error={drafts.error} />;
  return (
    <div className="flex flex-col gap-3">
      <Notice>{t('fb.copyAndOpen')}</Notice>
      {mine.length === 0 && <EmptyState icon={<MessageSquareReply className="h-6 w-6" />}>{t('common.none')}</EmptyState>}
      {mine.map((d) => (
        <DraftEditor
          key={d.id}
          draft={d}
          onSave={(content) => save.mutate({ id: d.id, content })}
          saving={save.isPending && save.variables?.id === d.id}
          extra={
            <>
              <Button size="sm" onClick={() => void copyAndOpen(d)} icon={<ClipboardCopy className="h-3.5 w-3.5" />}>
                {copied === d.id ? t('common.copied') : `${t('common.copy')} + ${t('fb.openGroup')}`}
              </Button>
              {d.status !== 'published_manually' ? (
                <Button size="sm" variant="success" loading={published.isPending && published.variables === d.id} onClick={() => published.mutate(d.id)}>
                  {t('fb.publishManual')}
                </Button>
              ) : (
                <Badge tone="green">{t('fb.answered')}</Badge>
              )}
              <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => del.mutate(d.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
            </>
          }
        />
      ))}
    </div>
  );
}

export function DraftEditor({ draft, onSave, saving, extra }: { draft: Draft; onSave: (content: string) => void; saving?: boolean; extra?: ReactNode }) {
  const { t } = useI18n();
  const [content, setContent] = useState(draft.content);
  const dirty = content !== draft.content;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{draft.title}</span>
        <Badge>{draft.status}</Badge>
        {draft.createdBy === 'agent' && <Badge tone="violet">IA</Badge>}
      </div>
      <label className="sr-only" htmlFor={`draft-${draft.id}`}>
        {draft.title}
      </label>
      <textarea id={`draft-${draft.id}`} rows={4} className="w-full" value={content} onChange={(e) => setContent(e.target.value)} disabled={draft.status === 'pending_approval'} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {dirty && (
          <Button size="sm" variant="primary" loading={saving} onClick={() => onSave(content)}>
            {t('common.save')}
          </Button>
        )}
        {extra}
      </div>
    </div>
  );
}

function SummaryView({ group }: { group: Group }) {
  const { t } = useI18n();
  const sum = useMutation({
    mutationFn: () => api<{ stats: Record<string, unknown> & { byCategory: Record<string, number> }; aiSummary: string | null; aiError: string | null }>(`/api/facebook/groups/${group.id}/summary`, { body: {} }),
  });
  return (
    <Card actions={<Button variant="primary" loading={sum.isPending} onClick={() => sum.mutate()} icon={<Sparkles className="h-4 w-4" />}>{t('fb.summary')}</Button>}>
      {sum.isError && <ErrorState error={sum.error} />}
      {sum.data && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2 text-sm">
            {Object.entries(sum.data.stats)
              .filter(([k]) => k !== 'byCategory')
              .map(([k, v]) => (
                <Badge key={k}>
                  {k}: {String(v)}
                </Badge>
              ))}
            {Object.entries(sum.data.stats.byCategory).map(([k, v]) => (
              <Badge key={k} tone="blue">
                {k}: {v}
              </Badge>
            ))}
          </div>
          {sum.data.aiSummary && <Markdown text={sum.data.aiSummary} />}
          {sum.data.aiError && <Notice tone="amber">{sum.data.aiError}</Notice>}
        </div>
      )}
      {!sum.data && !sum.isPending && <p className="text-sm text-slate-500">{t('fb.summary')}…</p>}
    </Card>
  );
}

/** Facebook Pages (official Graph API): compose → draft → approval. Groups never get here. */
function PagesCard() {
  const { t } = useI18n();
  const nav = useNavigate();
  const connectors = useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });
  const pagesConnectors = (connectors.data ?? []).filter((c) => c.type === 'facebook_pages' && c.status === 'connected');
  const [connectorId, setConnectorId] = useState('');
  const cid = connectorId || pagesConnectors[0]?.id || '';
  const pages = useQuery({ queryKey: ['fb-pages', cid], queryFn: () => api<{ id: string; name: string; canPublish: boolean }[]>(`/api/facebook-pages/${cid}/pages`), enabled: Boolean(cid) });
  const [pageId, setPageId] = useState('');
  const [text, setText] = useState('');
  const propose = useMutation({
    mutationFn: async () => {
      const page = pages.data?.find((p) => p.id === pageId);
      const draft = await api<Draft>('/api/drafts', { body: { kind: 'page_post', title: `Página: ${page?.name ?? pageId}`, content: text, targetType: 'facebook_page', targetId: pageId } });
      return api<{ approvalId: string }>(`/api/drafts/${draft.id}/request-approval`, { body: { connectorId: cid, pageId, pageName: page?.name } });
    },
    onSuccess: (r) => void nav(`/approvals/${r.approvalId}`),
  });
  return (
    <Card title={t('fb.pages')}>
      <p className="mb-2 text-xs text-slate-500">{t('fb.pagesHint')}</p>
      {pagesConnectors.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          {pagesConnectors.length > 1 && (
            <select aria-label={t('nav.connectors')} value={cid} onChange={(e) => setConnectorId(e.target.value)}>
              {pagesConnectors.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )}
          {pages.isError && <ErrorState error={pages.error} />}
          <select aria-label="Página" value={pageId} onChange={(e) => setPageId(e.target.value)}>
            <option value="">—</option>
            {pages.data?.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.canPublish}>
                {p.name}
              </option>
            ))}
          </select>
          <textarea rows={3} aria-label={t('appr.content')} value={text} onChange={(e) => setText(e.target.value)} />
          {propose.isError && <p className="text-xs text-red-600">{errMsg(propose.error)}</p>}
          <Button variant="primary" disabled={!pageId || !text.trim()} loading={propose.isPending} onClick={() => propose.mutate()}>
            {t('appr.title')}
          </Button>
        </div>
      )}
    </Card>
  );
}
