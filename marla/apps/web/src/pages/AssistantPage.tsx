import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bot, ChevronDown, ChevronRight, FileText, Pencil, Plus, Trash2, User as UserIcon, Wrench } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Activity, Approval, Conversation, Message, Provider, Publication, Run } from '../lib/types.ts';
import { Button, EmptyState, ErrorState, Notice, Spinner } from '../components/ui.tsx';
import { ApprovalCard } from '../components/approval.tsx';
import { Composer, type Order } from '../components/composer.tsx';
import { PhotoStrip } from '../components/photos.tsx';
import { publicationIdOf, PublicationCard } from '../components/publication.tsx';
import { ActivityItem, ApprovalRow, ProvenanceLegend, ProvenanceText, StatusBadge, When } from '../components/common.tsx';

interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  runs: Run[];
  /** Actions of this conversation waiting for the person, or being executed. */
  approvals?: Approval[];
  /** What Juanita prepared here to be published. */
  publications?: Publication[];
}

const ACTIVE = ['pending', 'running'];

export default function AssistantPage() {
  const { t } = useI18n();
  const { conversationId } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const convs = useQuery({ queryKey: ['conversations'], queryFn: () => api<Conversation[]>('/api/conversations') });
  const providers = useQuery({ queryKey: ['providers'], queryFn: () => api<Provider[]>('/api/providers') });

  const create = useMutation({
    mutationFn: () => api<Conversation>('/api/conversations', { body: {} }),
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      void nav(`/assistant/${c.id}`);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/conversations/${id}`, { method: 'DELETE' }),
    onSuccess: (_d, id) => {
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      if (id === conversationId) void nav('/assistant');
    },
  });
  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => api(`/api/conversations/${id}`, { method: 'PATCH', body: { title } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['conversations'] }),
  });

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-3 lg:flex-row">
      <aside className={`shrink-0 flex-col gap-2 lg:flex lg:w-64 ${conversationId ? 'hidden' : 'flex'}`}>
        <Button variant="primary" onClick={() => create.mutate()} loading={create.isPending} icon={<Plus className="h-4 w-4" />}>
          {t('assistant.new')}
        </Button>
        <h2 className="mt-2 px-1 text-sm font-semibold text-slate-500">{t('assistant.conversations')}</h2>
        {convs.isLoading && <Spinner />}
        {convs.isError && <ErrorState error={convs.error} onRetry={() => void convs.refetch()} />}
        <ul className="flex flex-col gap-0.5 lg:overflow-y-auto">
          {convs.data?.map((c) => (
            <li key={c.id} className={`group flex items-center rounded-lg ${c.id === conversationId ? 'bg-brand-50 dark:bg-brand-600/20' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
              <Link to={`/assistant/${c.id}`} className="min-w-0 flex-1 truncate px-3 py-2 text-sm">
                {c.title}
              </Link>
              <button
                type="button"
                className="p-2 text-slate-400 hover:text-slate-700 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                aria-label={t('assistant.rename')}
                onClick={() => {
                  const title = window.prompt(t('assistant.rename'), c.title);
                  if (title?.trim()) rename.mutate({ id: c.id, title: title.trim() });
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className="p-2 text-slate-400 hover:text-red-600 focus:opacity-100 lg:opacity-0 lg:group-hover:opacity-100"
                aria-label={t('common.delete')}
                onClick={() => window.confirm(t('common.confirm')) && remove.mutate(c.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <section className={`min-h-0 min-w-0 flex-1 flex-col rounded-2xl border border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900 ${conversationId ? 'flex' : 'hidden'}`}>
        {providers.data && providers.data.length === 0 && (
          <div className="p-3">
            <Notice tone="amber">
              <Link to="/settings#providers" className="underline">
                {t('assistant.noProvider')}
              </Link>
            </Notice>
          </div>
        )}
        {conversationId ? (
          <ChatView key={conversationId} id={conversationId} />
        ) : (
          <div className="flex flex-1 items-center justify-center p-6">
            <EmptyState icon={<Bot className="h-8 w-8 text-brand-600" />} action={<Button variant="primary" onClick={() => create.mutate()}>{t('assistant.new')}</Button>}>
              {t('assistant.empty')}
            </EmptyState>
          </div>
        )}
      </section>
    </div>
  );
}

function ChatView({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  const conv = useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api<ConversationDetail>(`/api/conversations/${id}`),
    // Poll as a fallback while a run is active (SSE invalidates sooner when connected).
    refetchInterval: (q) => (q.state.data?.runs.some((r) => ACTIVE.includes(r.status)) || q.state.data?.approvals?.some((a) => a.status === 'executing') ? 2500 : false),
  });
  const activeRun = conv.data?.runs.find((r) => ACTIVE.includes(r.status) || r.status === 'awaiting_approval');
  const latestRun = conv.data?.runs[0];

  const send = useMutation({
    mutationFn: (order: Order) => api<{ runId: string }>(`/api/conversations/${id}/messages`, { body: order }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['conversation', id] });
      void qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
  const cancel = useMutation({
    mutationFn: (runId: string) => api(`/api/runs/${runId}/cancel`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['conversation', id] }),
  });

  const lastPost = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A publication is read from its beginning: what goes out, before the button.
    if (lastPost.current) lastPost.current.scrollIntoView({ block: 'start' });
    else bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [conv.data?.messages.length, conv.data?.approvals?.length, conv.data?.publications?.length, activeRun?.status]);

  if (conv.isLoading) return <Spinner />;
  if (conv.isError) return <ErrorState error={conv.error} onRetry={() => void conv.refetch()} />;
  const { messages, publications = [] } = conv.data!;
  // The request to publish is answered on the publication itself, with its photos.
  const approvals = (conv.data!.approvals ?? []).filter((a) => !publications.some((p) => p.id === publicationIdOf(a)));
  const working = activeRun && ACTIVE.includes(activeRun.status);

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <Link to="/assistant" aria-label={t('assistant.back')} className="-ml-2 rounded-lg p-2 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{conv.data!.conversation.title}</h1>
        <div className="hidden sm:block">
          <ProvenanceLegend />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5" aria-live="polite">
        {messages.length === 0 && <p className="mx-auto max-w-md text-center text-sm text-slate-500">{t('assistant.empty')}</p>}
        <ol className="flex flex-col gap-3">
          {messages.map((m) => (
            <MessageItem key={m.id} m={m} />
          ))}
        </ol>
        {latestRun && <RunPanel key={latestRun.id} run={latestRun} />}
        {/* Last, so the decision is what the person sees when the chat scrolls to the end. */}
        {approvals.map((a) => (
          <ApprovalCard key={a.id} a={a} />
        ))}
        {[...publications].reverse().map((p, i) => (
          <div key={p.id} ref={i === publications.length - 1 ? lastPost : undefined} className="mt-3">
            <PublicationCard first={p} approval={conv.data!.approvals?.find((a) => publicationIdOf(a) === p.id)} />
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="p-3">
        <Composer id="chat-input" text={text} onText={setText} onSend={send.mutateAsync} sending={send.isPending} error={send.error} onStop={working ? () => cancel.mutate(activeRun.id) : undefined} stopping={cancel.isPending} />
      </div>
    </>
  );
}

function MessageItem({ m }: { m: Message }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (m.role === 'tool') {
    return (
      <li className="ml-10">
        <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200" aria-expanded={open}>
          {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          <Wrench className="h-3 w-3" /> {t('assistant.toolResult')}: {m.toolName}
        </button>
        {open && <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-slate-100 p-2 text-xs whitespace-pre-wrap dark:bg-slate-800">{m.content}</pre>}
      </li>
    );
  }
  if (m.role === 'system') return null;
  const calls = m.toolCalls?.map((c) => (
    <details key={c.id} className="text-xs text-slate-500">
      <summary className="cursor-pointer">
        <Wrench className="mr-1 inline h-3 w-3" />
        {t('assistant.toolCall')}: {c.name}
      </summary>
      <pre className="mt-1 max-h-48 overflow-auto rounded-lg bg-slate-100 p-2 whitespace-pre-wrap dark:bg-slate-800">{JSON.stringify(c.input, null, 2)}</pre>
    </details>
  ));
  if (calls?.length && !m.content) return <li className="ml-10 flex flex-col gap-1">{calls}</li>;
  const isUser = m.role === 'user';
  return (
    <li className={`flex gap-2 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isUser ? 'bg-slate-200 dark:bg-slate-700' : 'bg-brand-600 text-white'}`} aria-hidden>
        {isUser ? <UserIcon className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>
      <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${isUser ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
        <span className="sr-only">{isUser ? 'Tú' : 'Juanita'}: </span>
        {!!m.media?.length && <div className="mb-1"><PhotoStrip media={m.media} /></div>}
        {m.documents?.map((d) => (
          <p key={d.id} className="mb-1 flex items-center gap-1 text-xs">
            <FileText className="h-3.5 w-3.5" aria-hidden /> {d.name}
          </p>
        ))}
        {isUser ? <div className="text-sm whitespace-pre-wrap">{m.content}</div> : m.content ? <ProvenanceText text={m.content} /> : null}
        {calls}
        <div className={`mt-1 text-[10px] ${isUser ? 'text-white/70' : 'text-slate-400'}`}>
          <When date={m.createdAt} />
        </div>
      </div>
    </li>
  );
}

/** Live view of the latest run: status, timeline of steps and approvals it requested. */
function RunPanel({ run }: { run: Run }) {
  const { t } = useI18n();
  const active = ACTIVE.includes(run.status) || run.status === 'awaiting_approval';
  // Open while Juanita works; folded afterwards so the log does not push the answer out of view.
  const [chosen, setOpen] = useState<boolean | null>(null);
  const open = chosen ?? ACTIVE.includes(run.status);
  const detail = useQuery({
    queryKey: ['run', run.id],
    queryFn: () => api<{ run: Run; activity: Activity[]; approvals: Approval[] }>(`/api/runs/${run.id}`),
    enabled: open,
    refetchInterval: active ? 3000 : false,
  });
  if (!active && run.status === 'completed' && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 flex items-center gap-1 text-xs text-slate-500 hover:underline">
        <ChevronRight className="h-3 w-3" /> {t('act.timeline')}
      </button>
    );
  }
  return (
    <div className="mt-4 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-sm" aria-expanded={open}>
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <StatusBadge status={run.status} />
        {ACTIVE.includes(run.status) && <span className="animate-pulse text-slate-500">{t('assistant.working')}</span>}
        {run.error && <span className="truncate text-red-600">{run.error}</span>}
      </button>
      {open && detail.data && (
        <div className="mt-2">
          {detail.data.approvals.length > 0 && <ul className="mb-2">{detail.data.approvals.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul>}
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{detail.data.activity.map((a) => <ActivityItem key={a.id} a={a} />)}</ul>
        </div>
      )}
    </div>
  );
}
