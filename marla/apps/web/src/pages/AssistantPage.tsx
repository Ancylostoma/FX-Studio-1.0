import { useEffect, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, ChevronDown, ChevronRight, FileText, Mic, MicOff, Paperclip, Pencil, Plus, Send, Square, Trash2, User as UserIcon, Wrench, X } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import { createRecognizer, speechSupported } from '../lib/speech.ts';
import { FILE_ACCEPT, sendFile } from '../lib/media.ts';
import type { Activity, Approval, Conversation, Message, Provider, Publication, Run } from '../lib/types.ts';
import { Button, EmptyState, ErrorState, Notice, Spinner } from '../components/ui.tsx';
import { ApprovalCard } from '../components/approval.tsx';
import { PhotoButtons, PhotoStrip, PhotoTray, usePhotos } from '../components/photos.tsx';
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
  const photos = usePhotos();
  const files = useFiles();

  const conv = useQuery({
    queryKey: ['conversation', id],
    queryFn: () => api<ConversationDetail>(`/api/conversations/${id}`),
    // Poll as a fallback while a run is active (SSE invalidates sooner when connected).
    refetchInterval: (q) => (q.state.data?.runs.some((r) => ACTIVE.includes(r.status)) || q.state.data?.approvals?.some((a) => a.status === 'executing') ? 2500 : false),
  });
  const activeRun = conv.data?.runs.find((r) => ACTIVE.includes(r.status) || r.status === 'awaiting_approval');
  const latestRun = conv.data?.runs[0];

  const send = useMutation({
    mutationFn: (content: string) => api<{ runId: string }>(`/api/conversations/${id}/messages`, { body: { content, mediaIds: photos.ready.map((x) => x.media!.id), documentIds: files.ready.map((f) => f.id) } }),
    onSuccess: () => {
      setText('');
      photos.reset();
      files.clear();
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

  useEffect(() => () => recRef.current?.stop(), []);

  const uploading = photos.busy || files.busy;
  const nothing = !text.trim() && !photos.ready.length && !files.ready.length;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const content = text.trim();
    if (nothing || uploading || send.isPending || (activeRun && ACTIVE.includes(activeRun.status))) return;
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
  const { messages, publications = [] } = conv.data!;
  // The request to publish is answered on the publication itself, with its photos.
  const approvals = (conv.data!.approvals ?? []).filter((a) => !publications.some((p) => p.id === publicationIdOf(a)));
  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    photos.add(e.dataTransfer.files);
    files.add([...e.dataTransfer.files].filter((f) => !f.type.startsWith('image/')));
  };
  const working = activeRun && ACTIVE.includes(activeRun.status);

  return (
    <>
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <h1 className="truncate font-semibold">{conv.data!.conversation.title}</h1>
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
      <form onSubmit={submit} onDragOver={(e) => e.preventDefault()} onDrop={onDrop} className="flex flex-col gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
        {send.isError && <p role="alert" className="text-sm text-red-600">{errMsg(send.error)}</p>}
        {voiceError && <p role="alert" className="text-sm text-amber-700">{voiceError}</p>}
        <PhotoTray photos={photos} />
        <FileChips files={files} />
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('assistant.attachments')}>
          <PhotoButtons photos={photos} disabled={send.isPending} compact />
          {files.input}
          <Button size="sm" variant="ghost" disabled={send.isPending} onClick={files.pick} icon={<Paperclip className="h-4 w-4" />}>
            {t('assistant.file')}
          </Button>
          {uploading && <span role="status" className="text-xs text-slate-500">{t('photo.wait')}</span>}
        </div>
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
            onPaste={(e) => {
              if (![...e.clipboardData.files].some((f) => f.type.startsWith('image/'))) return;
              e.preventDefault();
              photos.add(e.clipboardData.files);
            }}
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
            <Button type="submit" variant="primary" loading={send.isPending} disabled={nothing || uploading} aria-label={t('assistant.send')} icon={<Send className="h-4 w-4" />}>
              <span className="hidden sm:inline">{t('assistant.send')}</span>
            </Button>
          )}
        </div>
      </form>
    </>
  );
}

interface Attached {
  key: number;
  name: string;
  id?: string;
  part: number;
  error?: string;
  stop: AbortController;
}
const MAX_FILES = 5;

/** Documents that go with the next message. They stay in "Documentos y archivos". */
function useFiles() {
  const { t } = useI18n();
  const [items, setItems] = useState<Attached[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  const next = useRef(0);
  const patch = (key: number, p: Partial<Attached>) => setItems((list) => list.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const add = (files: Iterable<File>) => {
    for (const file of [...files].slice(0, MAX_FILES - items.length)) {
      const item: Attached = { key: ++next.current, name: file.name, part: 0, stop: new AbortController() };
      setItems((list) => [...list, item]);
      sendFile<{ id: string }>('/api/documents', file, (part) => patch(item.key, { part }), item.stop.signal).then(
        (d) => patch(item.key, { id: d.id, part: 1 }),
        (err) => err.name !== 'AbortError' && patch(item.key, { error: errMsg(err) }),
      );
    }
  };
  return {
    items,
    add,
    ready: items.filter((x): x is Attached & { id: string } => Boolean(x.id)),
    busy: items.some((x) => !x.id && !x.error),
    remove: (key: number) => {
      items.find((x) => x.key === key)?.stop.abort();
      setItems((list) => list.filter((x) => x.key !== key));
    },
    clear: () => setItems([]),
    pick: () => ref.current?.click(),
    input: (
      <input
        ref={ref}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        aria-label={t('assistant.fileChoose')}
        onChange={(e) => {
          add(e.target.files ?? []);
          e.target.value = '';
        }}
      />
    ),
  };
}

function FileChips({ files }: { files: ReturnType<typeof useFiles> }) {
  const { t } = useI18n();
  if (!files.items.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {files.items.map((f) => (
        <li key={f.key} className={`flex items-center gap-2 rounded-lg border px-2 py-1 text-xs ${f.error ? 'border-red-400 text-red-600' : 'border-slate-300 dark:border-slate-700'}`}>
          <FileText className="h-3.5 w-3.5" aria-hidden />
          <span className="max-w-48 truncate">{f.name}</span>
          {f.error ? <span role="alert">{f.error}</span> : !f.id && <span>{Math.round(f.part * 100)} %</span>}
          <button type="button" aria-label={t(f.id || f.error ? 'photo.remove' : 'photo.cancel', { name: f.name })} onClick={() => files.remove(f.key)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </li>
      ))}
    </ul>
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
        {!!m.media?.length && <div className="mb-1"><PhotoStrip media={m.media} /></div>}
        {m.documents?.map((d) => (
          <p key={d.id} className="mb-1 flex items-center gap-1 text-xs">
            <FileText className="h-3.5 w-3.5" aria-hidden /> {d.name}
          </p>
        ))}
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
