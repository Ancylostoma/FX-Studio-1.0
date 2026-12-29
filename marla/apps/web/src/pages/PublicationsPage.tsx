import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Megaphone, Plus, Save, Sparkles } from 'lucide-react';
import { CONTENT_CATEGORIES, type ContentCategory } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { mediaAddress } from '../lib/media.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval, Conversation, Destination, Publication } from '../lib/types.ts';
import { When } from '../components/common.tsx';
import { NewCampaign } from '../components/campaign.tsx';
import { FacebookAutoCard } from '../components/facebookAuto.tsx';
import { PhotoButtons, PhotoTray, usePhotos } from '../components/photos.tsx';
import { DestinationSelect, keyOf, placesOf, PublicationBadge, PublicationCard, publicationIdOf, useDestinations } from '../components/publication.tsx';
import { Button, Card, EmptyState, ErrorState, Field, PageHeader, Spinner, Tabs } from '../components/ui.tsx';

type Tab = 'open' | 'published';

export default function PublicationsPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const opened = params.get('id');
  const wanted = params.get('new');
  const campaign = params.has('campaign');
  const list = useQuery({ queryKey: ['publications'], queryFn: () => api<Publication[]>('/api/publications') });
  const approvals = useQuery({ queryKey: ['approvals', 'pending'], queryFn: () => api<Approval[]>('/api/approvals?status=pending') });
  const [chosen, setTab] = useState<Tab | null>(null);
  const tab = chosen ?? (list.data?.find((p) => p.id === opened)?.status === 'published' ? 'published' : 'open');
  // The one that is open stays in sight when it comes out.
  const shown = list.data?.filter((p) => p.id === opened || (p.status === 'published') === (tab === 'published')) ?? [];
  const waiting = list.data?.filter((p) => p.status !== 'published').length ?? 0;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4">
      <PageHeader
        title={t('nav.publications')}
        subtitle={t('pub.subtitle')}
        actions={
          wanted === null && !campaign ? (
            <>
              <Button variant="primary" onClick={() => setParams({ campaign: '' })} icon={<Megaphone className="h-4 w-4" />}>
                {t('camp.new')}
              </Button>
              <Button onClick={() => setParams({ new: '' })} icon={<Plus className="h-4 w-4" />}>
                {t('pub.new')}
              </Button>
            </>
          ) : undefined
        }
      />
      {wanted !== null && <NewPublication key={wanted} place={wanted} onDone={(id) => setParams(id ? { id } : {})} />}
      {campaign && wanted === null && <NewCampaign onCancel={() => setParams({})} />}
      {wanted === null && !campaign && !opened && <FacebookAutoCard />}
      <Tabs
        value={tab}
        onChange={(next) => {
          setTab(next);
          setParams({});
        }}
        items={[
          { value: 'open', label: waiting ? `${t('pub.open')} (${waiting})` : t('pub.open') },
          { value: 'published', label: t('pub.published') },
        ]}
      />
      {list.isLoading && <Spinner />}
      {list.isError && <ErrorState error={list.error} onRetry={() => void list.refetch()} />}
      {list.data && !shown.length && <EmptyState icon={<Megaphone className="h-6 w-6" />}>{t(tab === 'open' ? 'pub.empty' : 'common.none')}</EmptyState>}
      <ul className="flex flex-col gap-2">
        {shown.map((p) => {
          const open = p.id === opened;
          return (
            <li key={p.id} className="flex flex-col gap-2">
              <button type="button" aria-expanded={open} onClick={() => setParams(open ? {} : { id: p.id })} className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-brand-500 dark:border-slate-800 dark:bg-slate-900">
                {open ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
                {p.media[0] && <img src={mediaAddress(p.media[0].thumbUrl)} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{p.text.split('\n')[0] || t('pub.onlyPhotos', { n: p.media.length })}</span>
                  <span className="block truncate text-xs text-slate-500">
                    {p.destination?.name ?? t('pub.noPlace')} · <When date={p.publishedAt ?? p.updatedAt} />
                  </span>
                </span>
                <PublicationBadge p={p} />
              </button>
              {open && <PublicationCard first={p} approval={approvals.data?.find((a) => publicationIdOf(a) === p.id)} onDeleted={() => setParams({})} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Two ways to start: writing it, or telling Juanita what it should say. The photos and the place go with both. */
function NewPublication({ place, onDone }: { place: string; onDone: (id?: string) => void }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const places = useDestinations();
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Destination | null | undefined>(undefined);
  const [category, setCategory] = useState<ContentCategory>('promotion');
  const photos = usePhotos();
  const known = places.data && placesOf(places.data);
  const destination = picked === undefined ? (known?.find((d) => keyOf(d) === place) ?? null) : picked;
  const media = () => photos.ready.map((x) => ({ id: x.media!.id, caption: x.caption || null, altText: x.altText || null }));

  const draft = useMutation({
    mutationFn: () => api<Publication>('/api/publications', { body: { text, category, destination, media: media() } }),
    onSuccess: async (p) => {
      await qc.invalidateQueries({ queryKey: ['publications'] });
      onDone(p.id);
    },
  });
  const ask = useMutation({
    mutationFn: async () => {
      const c = await api<Conversation>('/api/conversations', { body: {} });
      const where = destination ? ` para ${{ facebook_page: 'mi Página', facebook_group: 'el grupo', facebook_profile: 'mi perfil', telegram_channel: 'mi canal de Telegram', other: '' }[destination.type]}${destination.type === 'facebook_profile' ? '' : ` «${destination.name ?? destination.url}»`}` : '';
      await api(`/api/conversations/${c.id}/messages`, { body: { content: `Escribe una publicación${where}. ${text}`, mediaIds: media().map((m) => m.id) } });
      return c.id;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      void nav(`/assistant/${id}`);
    },
  });
  const pending = draft.isPending || ask.isPending;
  const error = draft.error ?? ask.error;
  return (
    <Card title={t('pub.new')} actions={<Button size="sm" variant="ghost" onClick={() => onDone()}>{t('common.cancel')}</Button>}>
      <div className="flex flex-col gap-3">
        <DestinationSelect value={keyOf(destination)} current={destination} onChange={setPicked} disabled={pending} />
        <Field label={t('pub.text')} hint={t('pub.textHint')}>
          {(id) => <textarea id={id} rows={6} className="w-full" value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <Field label={t('appr.category')}>
          {(id) => (
            <select id={id} value={category} onChange={(e) => setCategory(e.target.value as ContentCategory)}>
              {CONTENT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`pub.category.${c}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <PhotoTray photos={photos} describe disabled={pending} />
        <div className="flex flex-wrap items-center gap-2">
          <PhotoButtons photos={photos} disabled={pending} compact />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" loading={draft.isPending} disabled={pending || photos.busy || (!text.trim() && !photos.ready.length)} onClick={() => draft.mutate()} icon={<Save className="h-4 w-4" />}>
            {t('pub.useThis')}
          </Button>
          <Button loading={ask.isPending} disabled={pending || photos.busy || !text.trim()} onClick={() => ask.mutate()} icon={<Sparkles className="h-4 w-4" />}>
            {t('pub.letHer')}
          </Button>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{errMsg(error)}</p>}
      </div>
    </Card>
  );
}
