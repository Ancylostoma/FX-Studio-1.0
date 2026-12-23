import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ImagePlus, Images, Info, Replace, RotateCcw, Trash2, X } from 'lucide-react';
import { MAX_PHOTOS } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { mediaAddress, PHOTO_ACCEPT, photosFromPhone, uploadPhoto } from '../lib/media.ts';
import { isNative } from '../lib/platform.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Media, PublicationPhoto } from '../lib/types.ts';
import { Button, ErrorState, Field, Spinner } from './ui.tsx';

/** A photo that is going up, or that is already in Juanita. */
export interface Photo {
  key: string;
  name: string;
  media?: Media;
  caption: string;
  altText: string;
  /** How much has gone up, from 0 to 1. */
  part: number;
  error?: string;
  file?: File;
  stop?: AbortController;
}

let last = 0;
const newKey = () => `photo-${++last}`;
const stored = (m: Media & Partial<PublicationPhoto>): Photo => ({ key: newKey(), name: m.name, media: m, caption: m.caption ?? '', altText: m.altText ?? '', part: 1 });

/** The photos of one message or publication: each goes up on its own, and can be cancelled or sent again alone. */
export function usePhotos(initial: (Media & Partial<PublicationPhoto>)[] = []) {
  const [items, setItems] = useState<Photo[]>(() => initial.map(stored));
  const [tooMany, setTooMany] = useState(false);
  const now = useRef(items);
  const change = useCallback((f: (list: Photo[]) => Photo[]) => {
    now.current = f(now.current);
    setItems(now.current);
  }, []);
  const patch = useCallback((key: string, p: Partial<Photo>) => change((list) => list.map((x) => (x.key === key ? { ...x, ...p } : x))), [change]);

  const send = useCallback(
    async (item: Photo) => {
      const stop = new AbortController();
      patch(item.key, { stop, error: undefined, part: 0 });
      try {
        patch(item.key, { media: await uploadPhoto(item.file!, (part) => patch(item.key, { part }), stop.signal), stop: undefined, part: 1 });
      } catch (err) {
        if ((err as Error).name !== 'AbortError') patch(item.key, { error: errMsg(err), stop: undefined });
      }
    },
    [patch],
  );
  const put = useCallback(
    (fresh: Photo[], instead?: string) => {
      if (!fresh.length) return;
      const room = instead ? 1 : MAX_PHOTOS - now.current.length;
      const mine = fresh.slice(0, room);
      setTooMany(!instead && fresh.length > room);
      change((list) => (instead ? list.flatMap((x) => (x.key === instead ? mine : [x])) : [...list, ...mine]));
      for (const item of mine) if (item.file) void send(item);
    },
    [change, send],
  );

  return {
    items,
    tooMany,
    room: MAX_PHOTOS - items.length,
    /** The ones that are already in Juanita, in order. */
    ready: items.filter((x) => x.media),
    busy: items.some((x) => !x.media && !x.error),
    add: (files: Iterable<File>, instead?: string) => put([...files].filter((f) => f.type.startsWith('image/')).map((file) => ({ key: newKey(), name: file.name, file, caption: '', altText: '', part: 0 })), instead),
    addStored: (list: Media[]) => put(list.filter((m) => !now.current.some((x) => x.media?.id === m.id)).map(stored)),
    retry: (item: Photo) => void send(item),
    describe: (key: string, words: Partial<Pick<Photo, 'caption' | 'altText'>>) => patch(key, words),
    move: (key: string, step: number) =>
      change((list) => {
        const at = list.findIndex((x) => x.key === key);
        const next = [...list];
        next.splice(at + step, 0, ...next.splice(at, 1));
        return next;
      }),
    remove: (key: string) => {
      now.current.find((x) => x.key === key)?.stop?.abort();
      setTooMany(false);
      change((list) => list.filter((x) => x.key !== key));
    },
    reset: useCallback((list: (Media & Partial<PublicationPhoto>)[] = []) => change(() => list.map(stored)), [change]),
  };
}
export type Photos = ReturnType<typeof usePhotos>;

const mb = (bytes: number) => (bytes / 1048576).toFixed(bytes < 10485760 ? 1 : 0);

/** Opens the phone's own photo picker, or the computer's window. */
function usePicker(photos: Photos) {
  const input = useRef<HTMLInputElement>(null);
  const instead = useRef<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const pick = async (key?: string) => {
    setError(null);
    instead.current = key;
    if (!isNative) return input.current?.click();
    try {
      const files = await photosFromPhone(key ? 1 : photos.room);
      if (files) photos.add(files, key);
    } catch (err) {
      setError(errMsg(err));
    }
  };
  const { t } = useI18n();
  const node = (
    <input
      ref={input}
      type="file"
      accept={PHOTO_ACCEPT}
      multiple
      hidden
      aria-label={t('photo.choose')}
      onChange={(e) => {
        photos.add(e.target.files ?? [], instead.current);
        e.target.value = '';
      }}
    />
  );
  return { pick, node, error };
}

/** "Adjuntar fotografías" and the photos that are already in Juanita. */
export function PhotoButtons({ photos, disabled, compact }: { photos: Photos; disabled?: boolean; compact?: boolean }) {
  const { t } = useI18n();
  const picker = usePicker(photos);
  const [library, setLibrary] = useState(false);
  const full = photos.room <= 0;
  return (
    <>
      {picker.node}
      <Button size={compact ? 'sm' : 'md'} disabled={disabled || full} onClick={() => void picker.pick()} icon={<ImagePlus className="h-4 w-4" />}>
        {t('photo.attach')}
      </Button>
      <Button size={compact ? 'sm' : 'md'} variant="ghost" disabled={disabled || full} onClick={() => setLibrary(true)} icon={<Images className="h-4 w-4" />}>
        {t('photo.mine')}
      </Button>
      {picker.error && <p role="alert" className="text-xs text-red-600">{picker.error}</p>}
      {library && <PhotoLibrary room={photos.room} onClose={() => setLibrary(false)} onChoose={photos.addStored} />}
    </>
  );
}

function Tool({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className="rounded p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-700">
      {children}
    </button>
  );
}

/**
 * The photos in the order in which they will go out. `about` are the notes of the place about each one, and
 * `describe` lets the person write a caption and a description.
 */
export function PhotoTray({ photos, about = [], describe, checked, disabled }: { photos: Photos; about?: PublicationPhoto[]; describe?: boolean; checked?: boolean; disabled?: boolean }) {
  const { t } = useI18n();
  const picker = usePicker(photos);
  const [openKey, setOpen] = useState<string | null>(null);
  const open = photos.items.find((x) => x.key === openKey && x.media);
  if (!photos.items.length) return null;
  const sent = (x: Photo) => about.find((m) => m.id === x.media?.id);
  const state = (x: Photo) => {
    const m = sent(x);
    if (m?.error) return { tone: 'text-red-600', text: m.error };
    if (m?.uploaded) return { tone: 'text-emerald-700 dark:text-emerald-400', text: t('photo.there') };
    if (m?.warnings.length) return { tone: 'text-amber-700 dark:text-amber-300', text: t('photo.look') };
    return { tone: 'text-emerald-700 dark:text-emerald-400', text: t(checked ? 'photo.readyFor' : 'photo.uploaded') };
  };
  return (
    <div className="flex flex-col gap-2">
      {picker.node}
      <ul aria-label={t('photo.list')} className="flex flex-wrap gap-2">
        {photos.items.map((x, i) => (
          <li key={x.key} className={`flex w-32 flex-col rounded-lg border bg-white p-1 dark:bg-slate-900 ${x.error ? 'border-red-400' : 'border-slate-200 dark:border-slate-700'}`}>
            {x.media ? (
              <button type="button" onClick={() => setOpen(openKey === x.key ? null : x.key)} aria-label={t('photo.see', { name: x.name })} aria-expanded={openKey === x.key} className="overflow-hidden rounded">
                <img src={mediaAddress(x.media.thumbUrl)} alt={x.altText || x.name} className="h-24 w-full object-cover" />
              </button>
            ) : (
              <div className="flex h-24 flex-col items-center justify-center gap-1 overflow-hidden px-1 text-center text-xs">
                {x.error ? (
                  <span role="alert" className="text-red-600">{x.error}</span>
                ) : (
                  <>
                    <progress className="w-full" max={1} value={x.part} aria-label={t('photo.uploading', { name: x.name })} />
                    <span className="text-slate-500">{Math.round(x.part * 100)} %</span>
                  </>
                )}
              </div>
            )}
            {x.media && <span className={`truncate px-1 pt-1 text-[11px] ${state(x).tone}`} title={state(x).text}>{state(x).text}</span>}
            <div className="flex justify-between">
              {x.media ? (
                <>
                  <Tool label={t('photo.before', { name: x.name })} disabled={disabled || i === 0} onClick={() => photos.move(x.key, -1)}><ArrowLeft className="h-3.5 w-3.5" /></Tool>
                  <Tool label={t('photo.after', { name: x.name })} disabled={disabled || i === photos.items.length - 1} onClick={() => photos.move(x.key, 1)}><ArrowRight className="h-3.5 w-3.5" /></Tool>
                  <Tool label={t('photo.replace', { name: x.name })} disabled={disabled} onClick={() => void picker.pick(x.key)}><Replace className="h-3.5 w-3.5" /></Tool>
                  <Tool label={t('photo.remove', { name: x.name })} disabled={disabled} onClick={() => photos.remove(x.key)}><Trash2 className="h-3.5 w-3.5" /></Tool>
                </>
              ) : (
                <>
                  {x.error && x.file && <Tool label={t('photo.retry', { name: x.name })} onClick={() => photos.retry(x)}><RotateCcw className="h-3.5 w-3.5" /></Tool>}
                  <Tool label={t(x.error ? 'photo.remove' : 'photo.cancel', { name: x.name })} onClick={() => photos.remove(x.key)}><X className="h-3.5 w-3.5" /></Tool>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {(picker.error || photos.tooMany) && <p role="alert" className="text-xs text-red-600">{picker.error ?? t('photo.tooMany', { n: MAX_PHOTOS })}</p>}
      {open && (
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row dark:border-slate-700">
          <a href={mediaAddress(open.media!.viewUrl)} target="_blank" rel="noopener noreferrer" className="shrink-0">
            <img src={mediaAddress(open.media!.viewUrl)} alt={open.altText || open.name} className="max-h-64 max-w-full rounded sm:max-w-64" />
          </a>
          <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
            <p className="truncate font-medium">{open.name}</p>
            <p className="text-xs text-slate-500">
              {open.media!.width} × {open.media!.height} px · {mb(open.media!.size)} MB · {open.media!.mimeType.split('/')[1]?.toUpperCase()}
              {open.media!.scanned && ` · ${t('photo.scanned')}`}
            </p>
            {sent(open)?.warnings.map((w) => (
              <p key={w} className="flex gap-1 text-xs text-amber-700 dark:text-amber-300"><Info className="h-3.5 w-3.5 shrink-0" aria-hidden /> {w}</p>
            ))}
            {describe && (
              <>
                <Field label={t('photo.caption')} hint={t('photo.captionHint')}>
                  {(id) => <input id={id} maxLength={500} disabled={disabled} value={open.caption} onChange={(e) => photos.describe(open.key, { caption: e.target.value })} />}
                </Field>
                <Field label={t('photo.alt')} hint={t('photo.altHint')}>
                  {(id) => <input id={id} maxLength={500} disabled={disabled} value={open.altText} onChange={(e) => photos.describe(open.key, { altText: e.target.value })} />}
                </Field>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The private photos that the person already gave Juanita. */
function PhotoLibrary({ room, onClose, onChoose }: { room: number; onClose: () => void; onChoose: (m: Media[]) => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['media'], queryFn: () => api<{ media: Media[]; used: number; quota: number; keepDays: number }>('/api/media'), staleTime: 0 });
  const [chosen, setChosen] = useState<string[]>([]);
  const del = useMutation({ mutationFn: (id: string) => api(`/api/media/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['media'] }) });
  const flip = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length < room ? [...c, id] : c));
  return (
    <div role="dialog" aria-modal="true" aria-label={t('photo.mine')} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col gap-3 rounded-xl bg-white p-4 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{t('photo.mine')}</h2>
          <Button size="sm" variant="ghost" autoFocus onClick={onClose} aria-label={t('common.close')} icon={<X className="h-4 w-4" />} />
        </div>
        {q.isLoading && <Spinner />}
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {q.data && <p className="text-xs text-slate-500">{t('photo.space', { used: mb(q.data.used), quota: mb(q.data.quota), days: q.data.keepDays })}</p>}
        {q.data?.media.length === 0 && <p className="text-sm text-slate-500">{t('photo.none')}</p>}
        <ul className="grid flex-1 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-5">
          {q.data?.media.map((m) => (
            <li key={m.id} className="relative">
              <button type="button" onClick={() => flip(m.id)} aria-pressed={chosen.includes(m.id)} aria-label={m.name} className={`block w-full overflow-hidden rounded-lg border-4 ${chosen.includes(m.id) ? 'border-brand-600' : 'border-transparent'}`}>
                <img src={mediaAddress(m.thumbUrl)} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              </button>
              <button type="button" aria-label={t('photo.delete', { name: m.name })} disabled={del.isPending} onClick={() => window.confirm(t('photo.deleteSure', { name: m.name })) && del.mutate(m.id)} className="absolute top-2 right-2 rounded bg-white/90 p-1 text-slate-700 hover:text-red-600">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        {del.isError && <p role="alert" className="text-sm text-red-600">{errMsg(del.error)}</p>}
        <div className="flex justify-end">
          <Button
            variant="primary"
            disabled={!chosen.length}
            onClick={() => {
              onChoose(chosen.map((id) => q.data!.media.find((m) => m.id === id)!).filter(Boolean));
              onClose();
            }}
          >
            {t('photo.add', { n: chosen.length })}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Photos that are only there to be seen, such as the ones of a sent message. */
export function PhotoStrip({ media }: { media: (Media & { altText?: string | null })[] }) {
  if (!media.length) return null;
  return (
    <ul className="flex flex-wrap gap-1">
      {media.map((m) => (
        <li key={m.id}>
          <a href={mediaAddress(m.viewUrl)} target="_blank" rel="noopener noreferrer">
            <img src={mediaAddress(m.thumbUrl)} alt={m.altText || m.name} className="h-20 w-20 rounded-lg object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}
