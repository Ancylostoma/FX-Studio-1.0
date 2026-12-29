import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCopy, CopyPlus, Eye, ExternalLink, Laptop, Megaphone, MonitorUp, Save, Send, Trash2 } from 'lucide-react';
import type { PublicationStatus } from '@marla/shared';
import { api, ApiError, errMsg } from '../lib/api.ts';
import { wakeExtension } from '../lib/extension.ts';
import { mediaAddress } from '../lib/media.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval, Destination, Destinations, Publication } from '../lib/types.ts';
import { When } from './common.tsx';
import { LimitsForm } from './limits.tsx';
import { PhotoButtons, PhotoTray, usePhotos } from './photos.tsx';
import { Badge, Button, ErrorState, Field, Notice, Spinner, type Tone } from './ui.tsx';

const TONE: Partial<Record<PublicationStatus, Tone>> = { published: 'green', failed: 'red', partially_completed: 'amber', user_assistance_required: 'amber', waiting_approval: 'amber', ready_to_publish: 'blue', publishing: 'blue', destination_checking: 'blue' };
/** Something is happening with it: nothing can be changed until it ends. */
const BUSY: PublicationStatus[] = ['destination_checking', 'ready_to_publish', 'publishing'];

export const keyOf = (d: Destination | null) => (d ? `${d.type}:${d.type === 'facebook_profile' ? '' : (d.id ?? d.url)}` : '');
const inTelegram = (p: Publication) => p.destination?.type === 'telegram_channel';
/** It was sent and nobody knows yet how it ended. */
const maybeOut = (p: Publication) => p.mode === 'publish' && (p.way === 'browser' || inTelegram(p)) && Boolean(p.attemptedAt) && ['user_assistance_required', 'partially_completed'].includes(p.status);

export function PublicationBadge({ p }: { p: Publication }) {
  const { t } = useI18n();
  const words = p.status === 'publishing' && p.mode === 'prepare' ? t('pub.preparing') : p.status === 'partially_completed' && maybeOut(p) ? t('pub.inReview') : t(`pub.status.${p.status}`);
  return <Badge tone={TONE[p.status] ?? 'slate'}>{words}</Badge>;
}

export const useDestinations = () => useQuery({ queryKey: ['destinations'], queryFn: () => api<Destinations>('/api/destinations'), staleTime: 60_000 });

export const placesOf = (d: Destinations): Destination[] => [...d.pages, ...d.groups, d.profile, ...(d.telegram ?? [])];

export function DestinationSelect({ value, current, onChange, disabled }: { value: string; current?: Destination | null; onChange: (d: Destination | null) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const q = useDestinations();
  const known = q.data ? placesOf(q.data) : [];
  const places = current && !known.some((d) => keyOf(d) === keyOf(current)) ? [current, ...known] : known;
  const kinds = [
    ['facebook_page', 'pub.pages'],
    ['facebook_group', 'pub.groups'],
    ['facebook_profile', 'pub.profile'],
    ['telegram_channel', 'pub.telegram'],
    ['other', 'pub.other'],
  ] as const;
  return (
    <Field label={t('pub.where')} hint={q.data && !q.data.groups.length && !q.data.pages.length ? <Link to="/facebook" className="underline">{t('pub.addPlaces')}</Link> : q.data?.errors[0]}>
      {(id) => (
        <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(places.find((d) => keyOf(d) === e.target.value) ?? null)} className="w-full">
          <option value="">{t('pub.choose')}</option>
          {kinds.map(([type, label]) => {
            const list = places.filter((d) => d.type === type);
            return list.length ? (
              <optgroup key={type} label={t(label)}>
                {list.map((d) => (
                  <option key={keyOf(d)} value={keyOf(d)}>
                    {d.name ?? d.url}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      )}
    </Field>
  );
}

/** How it will look: the text with its lines and the photos in their order. */
function Preview({ text, photos }: { text: string; photos: { id: string; url: string; alt: string }[] }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('pub.review')} className="overflow-hidden rounded-xl border border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-950">
      <p className="p-3 text-sm break-words whitespace-pre-wrap">{text || <span className="text-slate-500">{t('pub.noText')}</span>}</p>
      {photos.length > 0 && (
        <div className={`grid gap-0.5 ${photos.length > 1 ? 'grid-cols-2' : ''}`}>
          {photos.map((x) => (
            <img key={x.id} src={x.url} alt={x.alt} className={`w-full ${photos.length > 1 ? 'aspect-square object-cover' : 'max-h-96 object-contain'}`} />
          ))}
        </div>
      )}
    </div>
  );
}

const FIX = { connect_page: '/connectors', connect_telegram: '/connectors', page_actions: '/connectors', connect_extension: '/control', update_extension: '/control' } as const;

/**
 * One publication, with the things that can be done with it now. What the person has on the screen is what
 * goes out: it is saved before doing anything, and "Publish now" approves that version, once.
 */
export function PublicationCard({ first, approval, onDeleted }: { first: Publication; approval?: Approval; onDeleted?: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const key = ['publication', first.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api<Publication>(`/api/publications/${first.id}`),
    initialData: first,
    initialDataUpdatedAt: 0,
    refetchInterval: (s) => (s.state.data && BUSY.includes(s.state.data.status) ? 4000 : false),
  });
  const p = q.data;
  const busy = BUSY.includes(p.status);
  const over = p.status === 'published';
  const asked = maybeOut(p);
  const locked = busy || over || asked;

  // Asked again when it changes, and when the computer connects or goes.
  const checked = useQuery({
    queryKey: ['publication-check', p.id, p.version],
    queryFn: () => api<Publication>(`/api/publications/${p.id}/check`, { method: 'POST' }),
    enabled: Boolean(p.destination) && !locked,
    placeholderData: (old) => (old && keyOf(old.destination) === keyOf(p.destination) ? old : undefined),
  });
  const check = locked || !p.destination ? null : (checked.data?.check ?? null);

  const [text, setText] = useState<string | null>(null);
  const [place, setPlace] = useState<Destination | null | undefined>(undefined);
  const photos = usePhotos(first.media);
  const [preview, setPreview] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [notKept, setNotKept] = useState<unknown>(null);

  /* ---- What the person has on the screen, saved one change after another ---- */
  const screen = useRef({ text, place, photos: photos.ready });
  screen.current = { text, place, photos: photos.ready };
  const mine = useRef(first.version);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const invalidate = useCallback(() => {
    for (const k of ['publications', 'conversation', 'approvals', 'approval', 'control', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
  }, [qc]);
  const keep = useCallback(
    (next: Publication) => {
      mine.current = next.version;
      qc.setQueryData(key, next);
      return next;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, first.id],
  );
  const save = useCallback(() => {
    const run = saving.current
      .catch(() => undefined)
      .then(async () => {
        const now = qc.getQueryData<Publication>(['publication', first.id]) ?? first;
        const s = screen.current;
        const media = s.photos.map((x) => ({ id: x.media!.id, caption: x.caption || null, altText: x.altText || null }));
        const same = JSON.stringify(media) === JSON.stringify(now.media.map((m) => ({ id: m.id, caption: m.caption || null, altText: m.altText || null })));
        const body = {
          ...(s.text !== null && s.text.trim() !== now.text ? { text: s.text } : {}),
          ...(s.place !== undefined && keyOf(s.place) !== keyOf(now.destination) ? { destination: s.place } : {}),
          ...(same ? {} : { media }),
        };
        if (!Object.keys(body).length || BUSY.includes(now.status) || now.status === 'published') return now;
        const next = keep(await api<Publication>(`/api/publications/${first.id}`, { method: 'PATCH', body: { version: now.version, ...body } }));
        setText((x) => (x === s.text ? null : x));
        setPlace((x) => (x === s.place ? undefined : x));
        return next;
      });
    saving.current = run;
    return run;
  }, [qc, first, keep]);

  const autosave = () =>
    void save().then(
      () => {
        setNotKept(null);
        invalidate();
      },
      (err) => {
        setNotKept(err);
        void q.refetch();
      },
    );

  const act = useMutation({
    mutationFn: async ({ what, body }: { what: 'publish' | 'prepare' | 'cancel' | 'confirm' | 'save'; body?: object }) => {
      setSaid(null);
      setNotKept(null);
      if (photos.busy) throw new Error(t('photo.wait'));
      const now = await save();
      if (what === 'save') return now;
      return keep(await api<Publication>(`/api/publications/${first.id}/${what}`, { body: ['publish', 'prepare'].includes(what) ? { version: now.version, ...body } : (body ?? {}) }));
    },
    onSuccess: (_d, { what }) => {
      if (what === 'save') setSaid(t('pub.saved'));
      wakeExtension();
    },
    onSettled: (_d, err) => {
      invalidate();
      if (err) void q.refetch();
    },
  });
  const decide = useMutation({
    mutationFn: ({ how, body }: { how: 'reject' | 'authorize'; body?: object }) => api(`/api/control/approvals/${approval!.id}/${how}`, { body: body ?? {} }),
    onSettled: () => {
      void q.refetch();
      invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/publications/${p.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidate();
      onDeleted?.();
    },
  });
  /** The same words and photos for another place, as a new draft. */
  const another = useMutation({
    mutationFn: () => api<Publication>('/api/publications', { body: { text: p.text, category: p.category, conversationId: p.conversationId, media: p.media.map((m) => ({ id: m.id, caption: m.caption, altText: m.altText })) } }),
    onSuccess: () => {
      setSaid(t('pub.copied'));
      invalidate();
    },
  });

  // Photos and place are kept as soon as they change; the text, when leaving the box.
  const photosNow = photos.ready.map((x) => `${x.media!.id}|${x.caption}|${x.altText}`).join('\n');
  const started = useRef(false);
  const uploading = photos.busy;
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      return;
    }
    if (uploading || locked) return;
    const timer = setTimeout(autosave, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photosNow, uploading, place]);
  // Somebody else changed it (the assistant, the panel or another device): the screen follows, except for what is being written here.
  const { reset } = photos;
  useEffect(() => {
    if (p.version === mine.current) return;
    mine.current = p.version;
    reset(p.media);
    setPlace(undefined);
  }, [p.version, p.media, reset]);

  const error = act.error ?? decide.error ?? remove.error ?? another.error ?? notKept;
  const duplicate = act.error instanceof ApiError && act.error.code === 'duplicate';
  const shown = text ?? p.text;
  const chosen = place === undefined ? p.destination : place;
  const empty = !shown.trim() && !photos.items.length;
  const pending = act.isPending || decide.isPending;
  const doing = (what: string) => act.isPending && act.variables.what === what;
  const byHand = check?.way === 'by_hand';
  const can = Boolean(chosen) && !empty && !photos.busy && !pending && !byHand && (check?.way !== 'api' || check.ready);
  const waiting = p.status === 'waiting_approval' && approval?.status === 'pending' ? approval : null;

  let facts: ReactNode = null;
  if (over) facts = <Notice tone="green" icon={<CheckCircle2 className="h-4 w-4" />}>{t(p.verifiedBy === 'api' && inTelegram(p) ? 'pub.seen.telegram' : p.verifiedBy ? `pub.seen.${p.verifiedBy}` : 'pub.unseen')} {p.note}</Notice>;
  else if (p.status === 'ready_to_publish') facts = <Notice icon={<Laptop className="h-4 w-4" />}>{p.note ?? t('pub.queued')}</Notice>;
  else if (p.status === 'publishing') facts = <Notice>{p.note ?? t(p.mode === 'prepare' ? 'pub.preparingWhat' : p.way === 'api' ? 'pub.status.publishing' : 'pub.publishingWhat')}</Notice>;
  else if (p.error || p.note) facts = <Notice tone={p.error ? 'red' : 'amber'}>{p.error ?? p.note}</Notice>;

  return (
    <section aria-label={t('pub.one')} className={`flex flex-col gap-3 rounded-xl border-2 p-3 ${waiting ? 'border-amber-400 bg-amber-50 dark:border-amber-600 dark:bg-slate-800' : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50'}`}>
      <header className="flex flex-wrap items-center gap-2">
        <Megaphone className="h-4 w-4 text-brand-600" aria-hidden />
        <h2 className="flex-1 text-sm font-semibold">{over ? t('pub.publishedIn', { place: p.destination?.name ?? 'Facebook' }) : t('pub.one')}</h2>
        <PublicationBadge p={p} />
      </header>

      {facts}
      {waiting?.why && <p className="text-sm text-amber-900 dark:text-amber-200">{waiting.why}</p>}

      {locked ? (
        <Preview text={p.text} photos={p.media.map((m) => ({ id: m.id, url: mediaAddress(m.viewUrl), alt: m.altText || m.name }))} />
      ) : (
        <>
          <DestinationSelect value={keyOf(chosen)} current={chosen} disabled={pending} onChange={setPlace} />
          {check && (
            <Notice tone={byHand || (check.way === 'api' && !check.ready) ? 'amber' : 'blue'} icon={check.needsComputer ? <Laptop className="h-4 w-4" /> : undefined}>
              {check.needsComputer && !check.ready && <strong>{t('pub.computer')} </strong>}
              {check.reason}{' '}
              {check.fix && check.fix in FIX && (
                <Link to={FIX[check.fix as keyof typeof FIX]} className="font-medium underline">
                  {t(check.fix.startsWith('connect_ext') || check.fix.startsWith('update') ? 'pub.fixExtension' : 'pub.fixPage')}
                </Link>
              )}
            </Notice>
          )}
          {checked.isError && !check && <ErrorState error={checked.error} onRetry={() => void checked.refetch()} />}
          <Field label={t('pub.edit')}>
            {(id) => <textarea id={id} rows={Math.min(14, 2 + shown.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 60)), 0))} disabled={pending} value={shown} onChange={(e) => setText(e.target.value)} onBlur={() => text !== null && autosave()} className="w-full" />}
          </Field>
          <PhotoTray photos={photos} about={checked.data?.media ?? p.media} describe checked={Boolean(check) && !byHand} disabled={pending} />
          <div className="flex flex-wrap items-center gap-2">
            <PhotoButtons photos={photos} disabled={pending} compact />
            <Button size="sm" variant="ghost" aria-pressed={preview} onClick={() => setPreview(!preview)} icon={<Eye className="h-4 w-4" />}>
              {t('pub.review')}
            </Button>
          </div>
          {preview && <Preview text={shown} photos={photos.ready.map((x) => ({ id: x.key, url: mediaAddress(x.media!.viewUrl), alt: x.altText || x.name }))} />}
        </>
      )}

      <div className="flex flex-wrap gap-2">
        {asked && (
          <>
            <Button variant="success" loading={pending} onClick={() => act.mutate({ what: 'confirm', body: { published: true } })}>{t('pub.cameOut')}</Button>
            <Button disabled={pending} onClick={() => act.mutate({ what: 'confirm', body: { published: false } })}>{t('pub.didNot')}</Button>
          </>
        )}
        {p.status === 'ready_to_publish' && <Button loading={pending} onClick={() => act.mutate({ what: 'cancel' })}>{t('common.cancel')}</Button>}
        {!locked && (
          <>
            {byHand ? (
              <Button variant="success" disabled={pending || empty} onClick={() => window.confirm(t('pub.iDidSure')) && act.mutate({ what: 'confirm', body: { published: true } })} icon={<CheckCircle2 className="h-4 w-4" />}>
                {t('pub.iDid')}
              </Button>
            ) : (
              <Button variant="success" loading={doing('publish')} disabled={!can} onClick={() => act.mutate({ what: 'publish', body: duplicate ? { again: true } : {} })} icon={<Send className="h-4 w-4" />}>
                {t(duplicate ? 'pub.again' : 'pub.now')}
              </Button>
            )}
            {check?.way === 'browser' && (
              <Button loading={doing('prepare')} disabled={!can} onClick={() => act.mutate({ what: 'prepare' })} icon={<MonitorUp className="h-4 w-4" />}>
                {t('pub.prepare')}
              </Button>
            )}
            <Button loading={doing('save')} disabled={pending || empty} onClick={() => act.mutate({ what: 'save' })} icon={<Save className="h-4 w-4" />}>
              {t('pub.draft')}
            </Button>
            {waiting && (
              <Button loading={decide.isPending && decide.variables.how === 'reject'} disabled={pending} onClick={() => decide.mutate({ how: 'reject' })}>
                {t('pub.notNow')}
              </Button>
            )}
          </>
        )}
        {over && p.postUrl?.startsWith('https://') && (
          <a href={p.postUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm font-medium text-brand-700 underline dark:text-brand-500">
            <ExternalLink className="h-4 w-4" /> {t(inTelegram(p) ? 'pub.seeTelegram' : 'pub.see')}
          </a>
        )}
        {over && <Button size="sm" loading={another.isPending} onClick={() => another.mutate()} icon={<CopyPlus className="h-4 w-4" />}>{t('pub.another')}</Button>}
        {!over && <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(shown).then(() => setSaid(t('common.copied')))} icon={<ClipboardCopy className="h-4 w-4" />}>{t('common.copy')}</Button>}
        {!busy && (
          <Button variant="ghost" loading={remove.isPending} aria-label={t('common.delete')} title={t('common.delete')} onClick={() => window.confirm(t(over ? 'pub.deleteOut' : 'pub.deleteSure')) && remove.mutate()} icon={<Trash2 className="h-4 w-4" />} />
        )}
      </div>

      {doing('publish') && <p role="status" className="text-sm text-slate-600 dark:text-slate-300">{t('appr.running')}</p>}
      {said && !error && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{said}</p>}
      {Boolean(error) && <p role="alert" className="text-sm text-red-600">{errMsg(error)}</p>}
      {/* In groups and in the profile there is one permission for all of them, with its own card. */}
      {waiting && (check?.way === 'browser' || (check && inTelegram(p))) && (
        <Link to={inTelegram(p) ? '/connectors' : '/publications'} className="text-sm text-brand-600 underline">
          {t(inTelegram(p) ? 'tg.link' : 'auto.link')}
        </Link>
      )}
      {waiting && check && check.way !== 'browser' && !inTelegram(p) && text === null && (
        <LimitsForm publication={{ category: p.category, photos: p.media.length }} disabled={pending} onSubmit={(limits) => decide.mutate({ how: 'authorize', body: { version: waiting.version, ...limits } })} />
      )}
      {!over && <p className="text-xs text-slate-500">{t('pub.changed')} <When date={p.updatedAt} /></p>}
    </section>
  );
}

/** The publication of a request for approval. If it is no longer there, `instead` is shown. */
export function PublicationOf({ approval, instead }: { approval: Approval; instead: ReactNode }) {
  const id = publicationIdOf(approval)!;
  const q = useQuery({ queryKey: ['publication', id], queryFn: () => api<Publication>(`/api/publications/${id}`) });
  if (q.isLoading) return <Spinner />;
  return q.data ? <PublicationCard first={q.data} approval={approval} /> : instead;
}
export const publicationIdOf = (a: Approval) => (a.payload as { publicationId?: string } | null)?.publicationId;
