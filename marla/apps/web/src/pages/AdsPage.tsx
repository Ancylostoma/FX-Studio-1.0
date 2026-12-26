import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCopy, ExternalLink, Image, Megaphone, MessageSquareReply, MousePointerClick, RotateCcw, Sparkles, Tag, Trash2 } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { adForExtension, hasExtension, sendToExtension } from '../lib/extension.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Ad, Connector, Conversation, Publication } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Notice, PageHeader, Spinner, Tabs } from '../components/ui.tsx';

const REVOLICO = 'https://www.revolico.com/';
const FACEBOOK = 'https://www.facebook.com/groups/feed/';
/** Replies and reviews wait for the answer, and a model on a home PC can need more than five minutes. */
const SLOW_AI_MS = 20 * 60_000;
type Tab = 'create' | 'mine' | 'review';

export default function AdsPage() {
  const { t } = useI18n();
  // The Chrome extension opens this page with the selected text already in place.
  const [params, setParams] = useSearchParams();
  const wanted = params.get('tab');
  const tab: Tab = wanted === 'mine' || wanted === 'review' ? wanted : 'create';
  const setTab = (next: Tab) => setParams({ tab: next });
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <PageHeader title={t('nav.ads')} subtitle={t('ads.subtitle')} />
      <Notice>{t('ads.honest')}</Notice>
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'create', label: t('ads.create') },
          { value: 'mine', label: t('ads.mine') },
          { value: 'review', label: t('ads.review') },
        ]}
      />
      {tab === 'create' && <CreateAd onDone={() => setTab('mine')} />}
      {tab === 'mine' && <MyAds message={params.get('message') ?? ''} />}
      {tab === 'review' && <ReviewAd key={params.get('text')} initial={params.get('text') ?? ''} />}
    </div>
  );
}

function CreateAd({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [what, setWhat] = useState('');
  const [price, setPrice] = useState('');
  const [place, setPlace] = useState('');
  const [contact, setContact] = useState('');
  const create = useMutation({
    mutationFn: () => api<Ad>('/api/ads', { body: { what, price, place, contact } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['ads'] });
      onDone();
    },
  });
  return (
    <Card>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label={t('ads.what')} hint={t('ads.whatHint')}>
          {(id) => <textarea id={id} rows={5} className="w-full" value={what} onChange={(e) => setWhat(e.target.value)} placeholder={t('ads.whatExample')} />}
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t('ads.price')}>{(id) => <input id={id} className="w-full" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="120 USD" />}</Field>
          <Field label={t('ads.place')}>{(id) => <input id={id} className="w-full" value={place} onChange={(e) => setPlace(e.target.value)} />}</Field>
          <Field label={t('ads.contact')}>{(id) => <input id={id} className="w-full" value={contact} onChange={(e) => setContact(e.target.value)} />}</Field>
        </div>
        {create.isError && <p className="text-sm text-red-600">{errMsg(create.error)}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={what.trim().length < 3} loading={create.isPending} icon={<Sparkles className="h-4 w-4" />}>
            {t('ads.write')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function MyAds({ message }: { message: string }) {
  const { t } = useI18n();
  const ads = useQuery({ queryKey: ['ads'], queryFn: () => api<Ad[]>('/api/ads'), refetchInterval: (q) => (q.state.data?.some((a) => a.status === 'writing') ? 3000 : false) });
  const groups = useQuery({ queryKey: ['fb-groups'], queryFn: () => api<{ id: string; name: string; url: string; membership: string }[]>('/api/facebook/groups') });
  const mine = groups.data?.filter((g) => g.membership === 'member') ?? []; // nobody can post in a group before being accepted
  const connectors = useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });
  if (ads.isLoading) return <Spinner />;
  if (ads.isError) return <ErrorState error={ads.error} onRetry={() => void ads.refetch()} />;
  if (!ads.data?.length) return <EmptyState icon={<Tag className="h-6 w-6" />}>{t('ads.empty')}</EmptyState>;
  const canva = connectors.data?.some((c) => c.preset === 'canva' && c.status === 'connected') ?? false;
  return (
    <div className="flex flex-col gap-4">
      {ads.data.map((ad) =>
        ad.status === 'ready' ? (
          <AdCard key={`${ad.id}-${ad.updatedAt}`} ad={ad} groups={mine} canva={canva} message={message} />
        ) : (
          <UnfinishedAd key={ad.id} ad={ad} />
        ),
      )}
    </div>
  );
}

/** An ad that is still being written, or that could not be written, with the reason. */
function UnfinishedAd({ ad }: { ad: Ad }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['ads'] });
  const retry = useMutation({ mutationFn: () => api(`/api/ads/${ad.id}/retry`, { body: {} }), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api(`/api/ads/${ad.id}`, { method: 'DELETE' }), onSuccess: refresh });
  const [now, setNow] = useState(Date.now());
  const writing = ad.status === 'writing';
  useEffect(() => {
    if (!writing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [writing]);
  const seconds = Math.max(0, Math.round((now - new Date(ad.updatedAt).getTime()) / 1000));
  return (
    <Card title={ad.details.split('\n')[0]!.slice(0, 80)}>
      <div className="flex flex-col gap-3">
        {writing ? (
          <>
            <Spinner label={`${t('ads.writing')} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`} />
            <p className="text-sm text-slate-500">{t('ads.slow')}</p>
          </>
        ) : (
          <Notice tone="red">
            <div className="font-medium">{t('ads.failed')}</div>
            <p className="mt-1">{ad.error}</p>
          </Notice>
        )}
        <div className="flex gap-2">
          {!writing && (
            <Button size="sm" variant="primary" loading={retry.isPending} onClick={() => retry.mutate()} icon={<RotateCcw className="h-3.5 w-3.5" />}>
              {t('ads.retry')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => window.confirm(t('common.confirm')) && del.mutate()} icon={<Trash2 className="h-3.5 w-3.5" />}>
            {t('common.delete')}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed'); // no clipboard here: the text stays selectable in its box
    }
  };
  return (
    <Button size="sm" onClick={() => void copy()} icon={<ClipboardCopy className="h-3.5 w-3.5" />}>
      {state === 'copied' ? `${label}: ${t('common.copied').toLowerCase()}` : state === 'failed' ? t('ads.copyFailed') : label}
    </Button>
  );
}

const linkClass = 'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-700 underline dark:text-brand-500';

function AdCard({ ad, groups, canva, message }: { ad: Ad; groups: { id: string; name: string; url: string }[]; canva: boolean; message: string }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [title, setTitle] = useState(ad.title);
  const [description, setDescription] = useState(ad.description);
  const [facebookText, setFacebookText] = useState(ad.facebookText);
  const dirty = title !== ad.title || description !== ad.description || facebookText !== ad.facebookText;
  const refresh = () => qc.invalidateQueries({ queryKey: ['ads'] });
  const save = useMutation({ mutationFn: () => api(`/api/ads/${ad.id}`, { method: 'PATCH', body: { title, description, facebookText } }), onSuccess: refresh });
  const publish = useMutation({ mutationFn: (b: { site: 'revolico' | 'facebook'; published: boolean }) => api(`/api/ads/${ad.id}/published`, { body: b }), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api(`/api/ads/${ad.id}`, { method: 'DELETE' }), onSuccess: refresh });
  const picture = useMutation({
    mutationFn: async () => {
      const c = await api<Conversation>('/api/conversations', { body: {} });
      await api(`/api/conversations/${c.id}/messages`, {
        body: { content: `Crea en Canva una imagen cuadrada para este anuncio.\nTítulo: ${title}\nDatos:\n${ad.details}` },
      });
      return c.id;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      void nav(`/assistant/${id}`);
    },
  });
  /** The text goes to a publication, where the photos and the place are added and it comes out with one button. */
  const prepare = useMutation({
    mutationFn: () => api<Publication>('/api/publications', { body: { text: facebookText, category: 'promotion' } }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['publications'] });
      void nav(`/publications?id=${p.id}`);
    },
  });
  const fill = useMutation({ mutationFn: () => sendToExtension(adForExtension({ ...ad, title, description })) });
  const done = (site: 'revolico' | 'facebook', at: string | null) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={Boolean(at)} disabled={publish.isPending} onChange={(e) => publish.mutate({ site, published: e.target.checked })} />
      {t(site === 'revolico' ? 'ads.doneRevolico' : 'ads.doneFacebook')}
    </label>
  );
  const error = save.error ?? publish.error ?? del.error ?? picture.error ?? prepare.error;

  return (
    <Card
      title={ad.title}
      actions={<Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && del.mutate()} icon={<Trash2 className="h-3.5 w-3.5" />} />}
    >
      <div className="flex flex-col gap-4">
        {ad.checks.notGiven.length > 0 && (
          <Notice tone="amber">
            {t('ads.notGiven')} <strong>{ad.checks.notGiven.join(' · ')}</strong>
          </Notice>
        )}
        {ad.checks.similarTo && (
          <Notice tone="amber">
            {t('ads.similar')} <strong>{ad.checks.similarTo}</strong>
          </Notice>
        )}
        <section className="flex flex-col gap-2" aria-label="Revolico">
          <h3 className="flex flex-wrap items-center gap-2 font-medium">
            Revolico
            {ad.category && <Badge title={t('ads.categoryHint')}>{`${t('ads.category')}: ${ad.category}`}</Badge>}
          </h3>
          <Field label={t('ads.title')}>{(id) => <input id={id} className="w-full" value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <Field label={t('ads.description')}>{(id) => <textarea id={id} rows={7} className="w-full" value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
          {hasExtension() ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" loading={fill.isPending} onClick={() => fill.mutate()} icon={<MousePointerClick className="h-4 w-4" />}>
                {t('ads.fill')}
              </Button>
              {fill.data === false && <span className="text-sm text-red-600">{t('ads.fillFailed')}</span>}
            </div>
          ) : (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium">{t('ads.extension')}</summary>
              <p className="mt-1 text-slate-600 dark:text-slate-400">{t('ads.extensionHow')}</p>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton text={title} label={t('ads.copyTitle')} />
            <CopyButton text={description} label={t('ads.copyDescription')} />
            <a href={REVOLICO} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <ExternalLink className="h-3.5 w-3.5" /> {t('ads.openRevolico')}
            </a>
          </div>
          {done('revolico', ad.revolicoAt)}
        </section>
        <section className="flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800" aria-label="Facebook">
          <h3 className="font-medium">Facebook</h3>
          <Field label={t('ads.facebookText')}>{(id) => <textarea id={id} rows={6} className="w-full" value={facebookText} onChange={(e) => setFacebookText(e.target.value)} />}</Field>
          <div>
            <Button variant="primary" loading={prepare.isPending} disabled={!facebookText.trim()} onClick={() => prepare.mutate()} icon={<Megaphone className="h-4 w-4" />}>
              {t('pub.new')}
            </Button>
          </div>
          <details className="text-sm">
            <summary className="cursor-pointer">{t('ads.byHand')}</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <CopyButton text={facebookText} label={t('ads.copyText')} />
              {(groups.length ? groups : [{ id: 'all', name: t('ads.openGroups'), url: FACEBOOK }]).map((g) => (
                <a key={g.id} href={g.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
                  <ExternalLink className="h-3.5 w-3.5" /> {g.name}
                </a>
              ))}
            </div>
          </details>
          {done('facebook', ad.facebookAt)}
        </section>
        {dirty && (
          <div>
            <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate()}>
              {t('common.save')}
            </Button>
          </div>
        )}
        <section className="flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800" aria-label={t('ads.image')}>
          <h3 className="font-medium">{t('ads.image')}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('ads.imageHint')}</p>
          <div>
            {canva ? (
              <Button size="sm" loading={picture.isPending} onClick={() => picture.mutate()} icon={<Image className="h-3.5 w-3.5" />}>
                {t('ads.askCanva')}
              </Button>
            ) : (
              <Link to="/connectors" className={linkClass}>
                {t('ads.connectCanva')}
              </Link>
            )}
          </div>
        </section>
        <Replies ad={ad} initial={message} />
        {error && <p className="text-sm text-red-600">{errMsg(error)}</p>}
      </div>
    </Card>
  );
}

function Replies({ ad, initial }: { ad: Ad; initial: string }) {
  const { t } = useI18n();
  const [message, setMessage] = useState(initial);
  const reply = useMutation({ mutationFn: () => api<{ style: string; text: string; notGiven: string[] }[]>(`/api/ads/${ad.id}/reply`, { body: { message }, timeoutMs: SLOW_AI_MS }) });
  return (
    <section className="flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800" aria-label={t('ads.reply')}>
      <Field label={t('ads.reply')} hint={t('ads.replyHint')}>{(id) => <textarea id={id} rows={2} className="w-full" value={message} onChange={(e) => setMessage(e.target.value)} />}</Field>
      <div>
        <Button size="sm" disabled={!message.trim()} loading={reply.isPending} onClick={() => reply.mutate()} icon={<MessageSquareReply className="h-3.5 w-3.5" />}>
          {t('ads.suggestReplies')}
        </Button>
      </div>
      {reply.isError && <p className="text-sm text-red-600">{errMsg(reply.error)}</p>}
      {reply.data?.map((r, i) => (
        <div key={i} className="rounded-lg bg-slate-100 p-3 text-sm dark:bg-slate-800">
          <div className="mb-1 font-medium">{r.style}</div>
          <p className="whitespace-pre-wrap">{r.text}</p>
          {r.notGiven.length > 0 && (
            <p className="mt-1 text-amber-700 dark:text-amber-300">
              {t('ads.notGiven')} {r.notGiven.join(' · ')}
            </p>
          )}
          <div className="mt-2">
            <CopyButton text={r.text} label={t('common.copy')} />
          </div>
        </div>
      ))}
    </section>
  );
}

const LEVEL = { ok: 'green', caution: 'amber', danger: 'red' } as const;

function ReviewAd({ initial }: { initial: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(initial);
  const review = useMutation({ mutationFn: () => api<{ level: keyof typeof LEVEL; summary: string; signals: string[]; questions: string[] }>('/api/ads/review', { body: { text }, timeoutMs: SLOW_AI_MS }) });
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <Field label={t('ads.reviewPaste')} hint={t('ads.reviewHint')}>{(id) => <textarea id={id} rows={8} className="w-full" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={text.trim().length < 10} loading={review.isPending} onClick={() => review.mutate()} icon={<Sparkles className="h-4 w-4" />}>
            {t('ads.reviewRun')}
          </Button>
          {review.isPending && <span className="text-sm text-slate-500">{t('ads.slow')}</span>}
        </div>
        {review.isError && <p className="text-sm text-red-600">{errMsg(review.error)}</p>}
        {review.data && (
          <Notice tone={LEVEL[review.data.level]}>
            <div className="font-medium">{t(`ads.level.${review.data.level}`)}</div>
            <p className="mt-1 whitespace-pre-wrap">{review.data.summary}</p>
            {review.data.signals.length > 0 && (
              <>
                <h3 className="mt-3 font-medium">{t('ads.signals')}</h3>
                <ul className="list-disc pl-5">{review.data.signals.map((s, i) => <li key={i}>{s}</li>)}</ul>
              </>
            )}
            {review.data.questions.length > 0 && (
              <>
                <h3 className="mt-3 font-medium">{t('ads.questions')}</h3>
                <ul className="list-disc pl-5">{review.data.questions.map((s, i) => <li key={i}>{s}</li>)}</ul>
              </>
            )}
            <p className="mt-3 text-xs">{t('ads.reviewLimits')}</p>
          </Notice>
        )}
      </div>
    </Card>
  );
}
