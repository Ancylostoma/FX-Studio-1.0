import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, ChevronDown, ChevronRight, Mic, MicOff, Pencil, Plus, Send, Square, Trash2, User as UserIcon, Wrench } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import { createRecognizer, speechSupported } from '../lib/speech.ts';
import type { Activity, Approval, Conversation, Message, Provider, Run } from '../lib/types.ts';
import { Button, EmptyState, ErrorState, Notice, Spinner } from '../components/ui.tsx';
import { ApprovalCard } from '../components/approval.tsx';
import { ActivityItem, ApprovalRow, ProvenanceLegend, ProvenanceText, StatusBadge, When } from '../components/common.tsx';

interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  runs: Run[];
  /** Actions of this conversation waiting for the person, or being executed. */
  approvals?: Approval[];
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
      <aside className="flex shrink-0 flex-col gap-2 lg:w-64">
        <Button variant="primary" onClick={() => create.mutate()} loading={create.isPending} icon={<Plus className="h-4 w-4" />}>
          {t('assistant.new')}
        </Button>
        <h2 className="sr-only">{t('assistant.conversations')}</h2>
        {convs.isLoading && <Spinner />}
        {convs.isError && <ErrorState error={convs.error} onRetry={() => void convs.refetch()} />}
        <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto lg:max-h-none">
          {convs.data?.map((c) => (
            <li key={c.id} className={`group flex items-center rounded-lg ${c.id === conversationId ? 'bg-brand-50 dark:bg-brand-600/20' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
              <Link to={`/assistant/${c.id}`} className="min-w-0 flex-1 truncate px-3 py-2 text-sm">
                {c.title}
              </Link>
              <button
                type="button"
                className="p-1 text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-slate-700"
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
                className="p-1 pr-2 text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-600"
                aria-label={t('common.delete')}
                onClick={() => window.confirm(t('common.confirm')) && remove.mutate(c.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <section className="flex min-h-[60vh] min-w-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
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
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recRef = useRef<ReturnType<typeof createRecognizer>>(null);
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
    mutationFn: (content: string) => api<{ runId: string }>(`/api/conversations/${id}/messages`, { body: { content } }),
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: ['conversation', id] });
      void qc.invalidateQueries({ queryKey: ['conversations'] });
    },
  });
  const cancel = useMutation({
    mutationFn: (runId: string) => api(`/api/runs/${runId}/cancel`, { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['conversation', id] }),
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [conv.data?.messages.length, conv.data?.approvals?.length, activeRun?.status]);

  useEffect(() => () => recRef.current?.stop(), []);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const content = text.trim();
    if (!content || send.isPending || (activeRun && ACTIVE.includes(activeRun.status))) return;
    recRef.current?.stop();
    send.mutate(content);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const toggleVoice = () => {
    setVoiceError(null);
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = createRecognizer(locale);
    if (!rec) {
      setVoiceError(t('assistant.voiceUnsupported'));
      return;
    }
    const base = text ? `${text.trimEnd()} ` : '';
    rec.onresult = (ev) => {
      let transcript = '';
      for (let i = 0; i < ev.results.length; i++) transcript += ev.results[i]![0].transcript;
      setText(base + transcript);
    };
    rec.onend = () => setListening(false);
    rec.onerror = (ev) => {
      setVoiceError(ev.error);
      setListening(false);
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  if (conv.isLoading) return <Spinner />;
  if (conv.isError) return <ErrorState error={conv.error} onRetry={() => void conv.refetch()} />;
  const { messages, approvals = [] } = conv.data!;
  const working = activeRun && ACTIVE.includes(activeRun.status);

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <h1 className="truncate font-semibold">{conv.data!.conversation.title}</h1>
        <ProvenanceLegend />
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
        <div ref={bottomRef} />
      </div>
      <form onSubmit={submit} className="border-t border-slate-200 p-3 dark:border-slate-800">
        {send.isError && <p role="alert" className="mb-2 text-sm text-red-600">{errMsg(send.error)}</p>}
        {voiceError && <p role="alert" className="mb-2 text-sm text-amber-700">{voiceError}</p>}
        <div className="flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">
            {t('assistant.placeholder')}
          </label>
          <textarea
            id="chat-input"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            placeholder={t('assistant.placeholder')}
            className="max-h-48 min-h-[2.75rem] flex-1 resize-y"
          />
          <Button
            variant={listening ? 'danger' : 'secondary'}
            onClick={toggleVoice}
            aria-pressed={listening}
            aria-label={listening ? t('assistant.voiceStop') : t('assistant.voice')}
            title={speechSupported() ? t('assistant.voice') : t('assistant.voiceUnsupported')}
            icon={listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          />
          {working ? (
            <Button variant="danger" onClick={() => cancel.mutate(activeRun.id)} loading={cancel.isPending} icon={<Square className="h-4 w-4" />}>
              {t('assistant.cancel')}
            </Button>
          ) : (
            <Button type="submit" variant="primary" loading={send.isPending} disabled={!text.trim()} icon={<Send className="h-4 w-4" />}>
              <span className="hidden sm:inline">{t('assistant.send')}</span>
            </Button>
          )}
        </div>
      </form>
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
  const isUser = m.role === 'user';
  return (
    <li className={`flex gap-2 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isUser ? 'bg-slate-200 dark:bg-slate-700' : 'bg-brand-600 text-white'}`} aria-hidden>
        {isUser ? <UserIcon className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
      </div>
      <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${isUser ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
        <span className="sr-only">{isUser ? 'Tú' : 'Juanita'}: </span>
        {isUser ? <div className="text-sm whitespace-pre-wrap">{m.content}</div> : m.content ? <ProvenanceText text={m.content} /> : null}
        {m.toolCalls && m.toolCalls.length > 0 && (
          <div className="mt-1 flex flex-col gap-1">
            {m.toolCalls.map((c) => (
              <details key={c.id} className="text-xs text-slate-600 dark:text-slate-300">
                <summary className="cursor-pointer">
                  <Wrench className="mr-1 inline h-3 w-3" />
                  {t('assistant.toolCall')}: <code>{c.name}</code>
                </summary>
                <pre className="mt-1 max-h-48 overflow-auto rounded bg-white/60 p-2 whitespace-pre-wrap dark:bg-slate-900/60">{JSON.stringify(c.input, null, 2)}</pre>
              </details>
            ))}
          </div>
        )}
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
