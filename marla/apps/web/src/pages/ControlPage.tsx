import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, Lightbulb, MonitorCheck, Send } from 'lucide-react';
import { SITE_LEVELS, type SiteLevel } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { lostConnection } from '../lib/extension.ts';
import { isNative } from '../lib/platform.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import type { Activity, Approval, BrowserDevice, ControlOverview, Mission, Suggestion } from '../lib/types.ts';
import { ApprovalCard } from '../components/approval.tsx';
import { ConnectBrowser } from '../components/browser.tsx';
import { ActivityItem, When } from '../components/common.tsx';
import { FacebookAutoCard } from '../components/facebookAuto.tsx';
import { MessengerCard, WhatsappCard } from '../components/messenger.tsx';
import { TelegramCard } from '../components/telegram.tsx';
import { isOver, MissionBadge, MissionCard, useControl } from '../components/mission.tsx';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Fold, PageHeader, Spinner, Tabs } from '../components/ui.tsx';

/** Only tells one request from another: it is not a secret (and randomUUID is missing on plain HTTP). */
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Everything Juanita is doing, what it needs from the person, and how far it may go. The same in the web and in Android. */
export default function ControlPage() {
  const { missionId } = useParams();
  return missionId ? <OneMission key={missionId} id={missionId} /> : <Overview />;
}

function OneMission({ id }: { id: string }) {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['control', id], queryFn: () => api<Mission & { activity: Activity[]; approvals: Approval[] }>(`/api/control/missions/${id}`), refetchInterval: 30_000 });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const m = q.data!;
  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/control" className="text-sm text-brand-600 hover:underline">
        ← {t('nav.control')}
      </Link>
      <div className="mt-3 flex flex-col gap-4">
        <MissionCard m={m} approvals={m.approvals.filter((a) => a.status === 'pending' || a.status === 'executing')} full />
        <Card title={t('ctl.asked')}>
          <p className="text-sm whitespace-pre-wrap">{m.goal}</p>
        </Card>
        <Card title={t('ctl.history')}>
          {m.activity.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {m.activity.map((a) => (
                <ActivityItem key={a.id} a={a} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">{t('common.none')}</p>
          )}
        </Card>
      </div>
    </div>
  );
}

type Tab = 'now' | 'ideas' | 'perms';

function Overview() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const q = useQuery({ queryKey: ['control'], queryFn: () => api<ControlOverview>('/api/control'), refetchInterval: 30_000 });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data!;
  const tab = (['ideas', 'perms'] as const).find((x) => x === params.get('tab')) ?? 'now';
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t('nav.control')} subtitle={t('ctl.subtitle')} />
      <Tabs<Tab>
        value={tab}
        onChange={(x) => setParams(x === 'now' ? {} : { tab: x })}
        items={[
          { value: 'now', label: t('ctl.tab.now') },
          { value: 'ideas', label: d.suggestions.length ? `${t('ctl.ideas')} (${d.suggestions.length})` : t('ctl.ideas') },
          { value: 'perms', label: t('ctl.tab.perms') },
        ]}
      />
      <div className="flex flex-col gap-4">
        {tab === 'now' && <Now d={d} />}
        {tab === 'ideas' && <Ideas ideas={d.suggestions} muted={d.mutedSuggestions} />}
        {tab === 'perms' && (
          <>
            <FacebookAutoCard />
            <MessengerCard />
            <WhatsappCard w={d.whatsapp} />
            {d.telegram && <TelegramCard a={d.telegram} />}
            <Browsers devices={d.devices} />
            <Sites d={d} />
            <Authorizations d={d} />
            <LastJobs d={d} />
          </>
        )}
      </div>
    </div>
  );
}

function Now({ d }: { d: ControlOverview }) {
  const { t } = useI18n();
  // Without a browser she can hardly do anything, so connecting it goes first, and stays to say that it worked.
  // The next time it is only in the permissions.
  const [connecting] = useState((!d.devices.length && !isNative) || lostConnection(d.devices));
  const active = d.missions.filter((m) => !isOver(m));
  const [last, ...older] = d.missions.filter(isOver);
  return (
    <>
      <NewMission />
      {connecting && <Browsers devices={d.devices} />}
      {d.approvals.filter((a) => !a.missionId).map((a) => (
        <ApprovalCard key={a.id} a={a} facts />
      ))}
      <h2 className="font-semibold">{t('ctl.active')}</h2>
      {active.length ? active.map((m) => <MissionCard key={m.id} m={m} approvals={d.approvals.filter((a) => a.missionId === m.id)} />) : <EmptyState icon={<MonitorCheck className="h-6 w-6" />}>{t('ctl.noActive')}</EmptyState>}
      {last && (
        <>
          <h2 className="font-semibold">{t('ctl.past')}</h2>
          <MissionCard m={last} approvals={[]} />
          {older.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {older.map((m) => (
                <li key={m.id}>
                  <Link to={`/control/${m.id}`} className="flex items-center gap-2 py-3 text-sm hover:underline">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{m.title}</span>
                      <span className="block truncate text-xs text-slate-500">
                        <When date={m.finishedAt ?? m.createdAt} />
                        {(m.error ?? m.result) && ` · ${m.error ?? m.result}`}
                      </span>
                    </span>
                    <MissionBadge status={m.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/** What the browser was asked for lately, and how it went. */
function LastJobs({ d }: { d: ControlOverview }) {
  const { t } = useI18n();
  return (
    <Fold title={t('ctl.recent')}>
      {d.browser.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {d.browser.map((j) => (
            <li key={j.id}>
              {t(`ctl.job.${j.kind}` as MessageKey)} · {j.site} <span className={`text-xs ${j.status === 'failed' ? 'text-red-600' : 'text-slate-500'}`}>{t(`ctl.jobStatus.${j.status}` as MessageKey)} · <When date={j.createdAt} /></span>
              {j.error && <p className="text-xs text-slate-500">{j.error}</p>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">{t('ctl.noRecent')}</p>
      )}
    </Fold>
  );
}

function NewMission() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [goal, setGoal] = useState('');
  const [key, setKey] = useState(newKey);
  const create = useMutation({
    // The same key if it has to be sent again: a lost answer does not make two missions.
    mutationFn: () => api('/api/control/missions', { body: { goal: goal.trim(), key } }),
    onSuccess: () => {
      setGoal('');
      setKey(newKey());
      void qc.invalidateQueries({ queryKey: ['control'] });
    },
  });
  return (
    <Card>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label={t('ctl.ask')} hint={t('ctl.askHint')}>
          {(id) => <textarea id={id} rows={3} required minLength={5} maxLength={4000} placeholder={t('ctl.askExample')} value={goal} onChange={(e) => setGoal(e.target.value)} />}
        </Field>
        {create.isError && <p role="alert" className="text-sm text-red-600">{errMsg(create.error)}</p>}
        <Button type="submit" variant="primary" className="self-start" loading={create.isPending} icon={<Send className="h-4 w-4" />}>
          {t('ctl.plan')}
        </Button>
      </form>
    </Card>
  );
}

function Ideas({ ideas, muted }: { ideas: Suggestion[]; muted: ControlOverview['mutedSuggestions'] }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const act = useControl();
  const accept = (id: string) => act.mutate({ path: `suggestions/${id}/accept` }, { onSuccess: (r) => void nav((r as { link: string }).link) });
  return (
    <Card title={t('ctl.ideas')}>
      <p className="mb-3 text-xs text-slate-500">{t('ctl.ideasHint')}</p>
      {!ideas.length && <p className="text-sm text-slate-500">{t('ctl.noIdeas')}</p>}
      <ul className="flex flex-col gap-3">
        {ideas.map((s) => (
          <li key={s.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
            <p className="flex items-start gap-1.5 font-medium">
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden /> {s.title}
            </p>
            <p>{s.reason}</p>
            {s.context && <p className="text-xs text-slate-500">{s.context}</p>}
            {s.benefit && <p className="text-xs text-emerald-700 dark:text-emerald-400">{s.benefit}</p>}
            {s.permissions.length > 0 && <p className="text-xs text-slate-500">{t('ctl.needs', { what: s.permissions.join(', ') })}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="primary" disabled={act.isPending} onClick={() => accept(s.id)}>
                {t(`ctl.accept.${s.action.kind}`)}
              </Button>
              <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: `suggestions/${s.id}/postpone`, body: { days: 3 } })}>
                {t('ctl.later')}
              </Button>
              <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: `suggestions/${s.id}/reject` })}>
                {t('ctl.no')}
              </Button>
              <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => act.mutate({ path: 'suggestions/muted', method: 'PUT', body: { type: s.type, muted: true } })}>
                {t('ctl.mute')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {muted.map((type) => (
        <p key={type} className="mt-2 text-xs text-slate-500">
          {t('ctl.muted', { type: t(`ctl.idea.${type}`) })}{' '}
          <button type="button" className="text-brand-600 underline" onClick={() => act.mutate({ path: 'suggestions/muted', method: 'PUT', body: { type, muted: false } })}>
            {t('ctl.unmute')}
          </button>
        </p>
      ))}
      {act.isError && <p role="alert" className="mt-2 text-sm text-red-600">{errMsg(act.error)}</p>}
    </Card>
  );
}

function Browsers({ devices }: { devices: BrowserDevice[] }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [first] = useState(!devices.length || lostConnection(devices)); // it stays open to say that it worked
  const remove = useMutation({ mutationFn: (id: string) => api(`/api/extension/devices/${id}`, { method: 'DELETE' }), onSettled: () => void qc.invalidateQueries({ queryKey: ['control'] }) });
  return (
    <Card title={t('ctl.browsers')}>
      {!devices.length && <p className="mb-3 text-sm text-slate-500">{t('ctl.noBrowser')}</p>}
      {devices.length > 0 && lostConnection(devices) && <p className="mb-3 text-sm text-amber-800 dark:text-amber-300">{t('ctl.lost')}</p>}
      <ul className="flex flex-col gap-3">
        {devices.map((d) => (
          <li key={d.id} className="text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{d.name}</span>
              <Badge tone={d.paused ? 'violet' : d.online ? 'green' : 'slate'}>{t(d.paused ? 'ctl.browserPaused' : d.online ? 'ctl.online' : 'ctl.offline')}</Badge>
            </div>
            <p className="text-xs text-slate-500">
              {d.online ? (d.currentSite ? t('ctl.at', { site: d.currentSite }) : t('ctl.atUnknown')) : <>{t('ctl.seen')} <When date={d.lastSeenAt} /></>}
            </p>
            <Button size="sm" className="mt-1" loading={remove.isPending && remove.variables === d.id} onClick={() => window.confirm(t('ctl.disconnectSure')) && remove.mutate(d.id)}>
              {t('ctl.disconnect')}
            </Button>
          </li>
        ))}
      </ul>
      {remove.isError && <p role="alert" className="text-sm text-red-600">{errMsg(remove.error)}</p>}
      <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
        {isNative ? (
          <p className="text-sm text-slate-500">{t('ctl.onPc')}</p>
        ) : first ? (
          <ConnectBrowser />
        ) : (
          <details className="text-sm">
            <summary className="mb-2 cursor-pointer text-slate-500">{t('ctl.another')}</summary>
            <ConnectBrowser />
          </details>
        )}
      </div>
    </Card>
  );
}

function Sites({ d }: { d: ControlOverview }) {
  const { t } = useI18n();
  const act = useControl();
  const [site, setSite] = useState('');
  const [level, setLevel] = useState<SiteLevel>('read');
  const mine = d.sites.filter((s) => s.site !== 'facebook.com');
  return (
    <Fold title={t('ctl.sites')} badge={<Badge>{mine.length}</Badge>}>
      <p className="mb-3 text-xs text-slate-500">{t('ctl.sitesHint')}</p>
      <ul className="mb-3 flex flex-col gap-2">
        {mine.map((s) => (
          <li key={s.id} className="flex items-start gap-2 text-sm">
            <Globe className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <div className="min-w-0 flex-1">
              <span className="font-medium break-words">{s.site}</span> <span className="text-xs text-slate-500">{[t(`mis.level.${s.level}`), s.account].filter(Boolean).join(' · ')}</span>
              {!s.inChrome && <p className="text-xs text-amber-800 dark:text-amber-300">{t('ctl.notInChrome')}</p>}
            </div>
            <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: `sites/${s.id}`, method: 'DELETE' })}>
              {t('ctl.remove')}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          act.mutate({ path: 'sites', body: { site: site.trim(), level } }, { onSuccess: () => setSite('') });
        }}
      >
        <Field label={t('ctl.site')}>{(id) => <input id={id} required placeholder="tienda.com" value={site} onChange={(e) => setSite(e.target.value)} />}</Field>
        <Field label={t('ctl.howFar')}>
          {(id) => (
            <select id={id} value={level} onChange={(e) => setLevel(e.target.value as SiteLevel)}>
              {SITE_LEVELS.map((l) => (
                <option key={l} value={l}>
                  {t(`mis.level.${l}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button type="submit" className="self-start" loading={act.isPending}>
          {t('ctl.allow')}
        </Button>
      </form>
      {act.isError && <p role="alert" className="mt-2 text-sm text-red-600">{errMsg(act.error)}</p>}
    </Fold>
  );
}

function Authorizations({ d }: { d: ControlOverview }) {
  const { t } = useI18n();
  const act = useControl();
  return (
    <Fold title={t('ctl.rules')} badge={<Badge>{d.authorizations.length}</Badge>}>
      {!d.authorizations.length && <p className="text-sm text-slate-500">{t('ctl.noRules')}</p>}
      <ul className="flex flex-col gap-2">
        {d.authorizations.map((a) => (
          <li key={a.id} className="text-sm">
            <p className="font-medium">{a.title}</p>
            <p className="text-xs break-words text-slate-500">
              {a.account} · {a.target}
            </p>
            <p className="text-xs text-slate-500">
              {t('ctl.used', { used: a.usedCount, max: a.maxCount, day: a.perDay })} <When date={a.expiresAt} relative={false} />
              {a.conditions.contains && ` · «${a.conditions.contains}»`}
              {a.conditions.category && ` · ${t(`pub.category.${a.conditions.category}`)}`}
              {a.conditions.maxPhotos !== undefined && ` · ${t('ctl.photos', { n: a.conditions.maxPhotos })}`}
              {a.conditions.fromHour !== undefined && ` · ${a.conditions.fromHour}:00–${a.conditions.toHour ?? 24}:00`}
            </p>
            <Button size="sm" className="mt-1" disabled={act.isPending} onClick={() => act.mutate({ path: `authorizations/${a.id}`, method: 'DELETE' })}>
              {t('ctl.remove')}
            </Button>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
