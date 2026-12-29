import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Flag, Phone, Send, Sparkles, User, Users, X, type LucideIcon } from 'lucide-react';
import { MAX_PLACES, type CampaignPlace } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { wakeExtension } from '../lib/extension.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import type { Approval, Destination, Media } from '../lib/types.ts';
import { ApprovalStatusBadge } from './common.tsx';
import { PhotoButtons, PhotoStrip, PhotoTray, usePhotos } from './photos.tsx';
import { useDestinations } from './publication.tsx';
import { Button, Card, ErrorState, Field, Spinner } from './ui.tsx';

interface Payload {
  form: { ref: string; name: string; value: string; max?: number }[];
  places?: { ref: string; type: string }[];
  media?: { id: string; name: string }[];
}
const ICON: Record<string, LucideIcon> = { telegram: Send, page: Flag, group: Users, profile: User, status: Phone };

export const isCampaign = (a: Approval) => a.action === 'campaign.publish';

/** One yes for several places: the text of each one, to correct it or to leave that place out. What is on the screen is what goes out. */
export function CampaignCard({ a }: { a: Approval }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { form, places = [], media = [] } = a.payload as Payload;
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(form.map((f) => [f.ref, f.value])));
  const [out, setOut] = useState<string[]>([]);
  const photos = useQuery({ queryKey: ['media'], queryFn: () => api<{ media: Media[] }>('/api/media'), enabled: media.length > 0 });
  const onSettled = () => {
    for (const key of ['approval', 'approvals', 'conversation', 'run', 'dashboard', 'control', 'publications']) void qc.invalidateQueries({ queryKey: [key] });
  };
  const goes = form.filter((f) => !out.includes(f.ref) && texts[f.ref]!.trim());
  const long = goes.find((f) => f.max && texts[f.ref]!.trim().length > f.max);
  const approve = useMutation({
    mutationFn: async () => {
      const fields = Object.fromEntries(form.map((f) => [f.ref, goes.includes(f) ? texts[f.ref]! : '']).filter(([ref, text]) => text !== form.find((f) => f.ref === ref)!.value));
      const version = Object.keys(fields).length ? (await api<Approval>(`/api/control/approvals/${a.id}`, { method: 'PATCH', body: { version: a.version, fields } })).version : a.version;
      return api(`/api/control/approvals/${a.id}/approve`, { body: { version } });
    },
    onSuccess: wakeExtension,
    onSettled,
  });
  const reject = useMutation({ mutationFn: () => api(`/api/control/approvals/${a.id}/reject`, { method: 'POST' }), onSettled });
  const busy = approve.isPending || reject.isPending || a.status !== 'pending';
  const error = approve.error ?? reject.error;
  return (
    <section aria-label={a.title} className="mt-3 flex flex-col gap-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 dark:border-amber-600 dark:bg-slate-800">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">{a.title}</h2>
        <ApprovalStatusBadge status={a.status} />
      </header>
      {a.why && <p className="text-sm text-amber-900 dark:text-amber-200">{a.why}</p>}
      <PhotoStrip media={media.flatMap((m) => photos.data?.media.find((x) => x.id === m.id) ?? [])} />
      <ul className="flex flex-col gap-3">
        {form.map((f) => {
          const Icon = ICON[places.find((p) => p.ref === f.ref)?.type ?? ''] ?? Send;
          const text = texts[f.ref]!;
          const off = out.includes(f.ref);
          const n = text.trim().length;
          return (
            <li key={f.ref} className={`flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 ${off ? 'opacity-60' : ''}`}>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" checked={!off} disabled={busy} onChange={(e) => setOut(e.target.checked ? out.filter((x) => x !== f.ref) : [...out, f.ref])} />
                <Icon className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />
                <span className="min-w-0 break-words">{f.name}</span>
              </label>
              {!off && (
                <>
                  <textarea aria-label={t('camp.textFor', { place: f.name })} rows={Math.min(12, 1 + text.split('\n').reduce((sum, l) => sum + Math.max(1, Math.ceil(l.length / 55)), 0))} disabled={busy} value={text} onChange={(e) => setTexts({ ...texts, [f.ref]: e.target.value })} />
                  {f.max && <span className={`self-end text-xs ${n > f.max ? 'text-red-600' : 'text-slate-500'}`}>{t('camp.length', { n, max: f.max })}</span>}
                </>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-600 dark:text-slate-300">{t('camp.once')}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="success" loading={approve.isPending} disabled={busy || !goes.length || Boolean(long)} onClick={() => approve.mutate()} icon={<Check className="h-4 w-4" />}>
          {t(goes.length === 1 ? 'camp.publishOne' : 'camp.publish', { n: goes.length })}
        </Button>
        <Button loading={reject.isPending} disabled={busy} onClick={() => reject.mutate()} icon={<X className="h-4 w-4" />}>
          {t('camp.no')}
        </Button>
      </div>
      {long && <p className="text-xs text-red-600">{t('camp.tooLong', { place: long.name })}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {errMsg(error)}
        </p>
      )}
    </section>
  );
}

interface Choice {
  type: CampaignPlace;
  id: string | null;
  name: string;
  no?: string;
}
const keyOf = (c: Pick<Choice, 'type' | 'id'>) => `${c.type}:${c.id ?? ''}`;

/** What it is about, the photos and the places. Juanita writes a text for each one, and shows them before anything goes out. */
export function NewCampaign({ onCancel }: { onCancel: () => void }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const known = useDestinations();
  const photos = usePhotos();
  const [about, setAbout] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  // The same key if it has to be sent again: a lost answer does not make two campaigns.
  const [key] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const d = known.data;
  const of = (type: CampaignPlace, list: (Destination & { missing?: string[] })[] = []): Choice[] => list.map((x) => ({ type, id: x.id, name: x.name ?? x.url ?? '', no: x.missing?.length ? t('camp.cannot') : undefined }));
  const kinds: [MessageKey, Choice[]][] = d
    ? [
        ['pub.telegram', of('telegram_channel', d.telegram)],
        ['pub.pages', of('facebook_page', d.pages)],
        ['camp.yours', [{ type: 'whatsapp_status', id: null, name: t('camp.status') }, { type: 'facebook_profile', id: null, name: t('camp.profile') }]],
        ['pub.groups', of('facebook_group', d.groups)],
      ]
    : [];
  const all = kinds.flatMap(([, list]) => list);
  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/api/control/campaigns', {
        body: { about: about.trim(), photos: photos.ready.map((x) => x.media!.id), places: all.filter((c) => picked.includes(keyOf(c))).map(({ type, id }) => ({ type, ...(id ? { id } : {}) })), key },
      }),
    onSuccess: ({ id }) => {
      wakeExtension();
      void qc.invalidateQueries({ queryKey: ['control'] });
      void nav(`/control/${id}`);
    },
  });
  const full = picked.length >= MAX_PLACES;
  return (
    <Card title={t('camp.new')} actions={<Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label={t('camp.about')} hint={t('camp.aboutHint')}>
          {(id) => <textarea id={id} rows={4} required minLength={3} maxLength={4000} className="w-full" placeholder={t('camp.example')} value={about} onChange={(e) => setAbout(e.target.value)} />}
        </Field>
        <PhotoTray photos={photos} disabled={create.isPending} />
        <div className="flex flex-wrap items-center gap-2">
          <PhotoButtons photos={photos} disabled={create.isPending} compact />
        </div>
        {known.isLoading && <Spinner />}
        {known.isError && <ErrorState error={known.error} onRetry={() => void known.refetch()} />}
        {d && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">
              {t('camp.where')} <span className="font-normal text-slate-500">{t('camp.count', { n: picked.length, max: MAX_PLACES })}</span>
            </p>
            {kinds.map(([label, list]) =>
              list.length ? (
                <fieldset key={label} className="text-sm">
                  <legend className="mb-1 text-xs text-slate-500">{t(label)}</legend>
                  <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                    {list.map((c) => {
                      const on = picked.includes(keyOf(c));
                      return (
                        <label key={keyOf(c)} className="flex items-start gap-2">
                          <input type="checkbox" className="mt-0.5" checked={on} disabled={create.isPending || Boolean(c.no) || (full && !on)} onChange={() => setPicked(on ? picked.filter((x) => x !== keyOf(c)) : [...picked, keyOf(c)])} />
                          <span className="min-w-0 break-words">
                            {c.name} {c.no && <span className="text-xs text-amber-800 dark:text-amber-300">{c.no}</span>}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              ) : null,
            )}
            {(!d.telegram?.length || !d.pages.length || !d.groups.length) && (
              <p className="text-xs text-slate-500">
                {t('camp.more')}{' '}
                <Link to="/connectors" className="underline">
                  {t('nav.connectors')}
                </Link>
                {' · '}
                <Link to="/facebook" className="underline">
                  {t('nav.facebook')}
                </Link>
              </p>
            )}
            {picked.filter((x) => x.startsWith('facebook_group')).length > 3 && <p className="text-xs text-amber-800 dark:text-amber-300">{t('camp.many')}</p>}
          </div>
        )}
        <Button type="submit" variant="primary" className="self-start" loading={create.isPending} disabled={photos.busy || !picked.length || about.trim().length < 3} icon={<Sparkles className="h-4 w-4" />}>
          {t('camp.write')}
        </Button>
        <p className="text-xs text-slate-500">{t('camp.first')}</p>
        {create.isError && (
          <p role="alert" className="text-sm text-red-600">
            {errMsg(create.error)}
          </p>
        )}
      </form>
    </Card>
  );
}
