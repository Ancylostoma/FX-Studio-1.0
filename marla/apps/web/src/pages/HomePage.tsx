import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CalendarDays, CheckCircle2, Circle, ClipboardList, GitBranch, GraduationCap, Lightbulb, Mail, Megaphone, MessagesSquare, Palette, PenLine, Plug, Plus, RefreshCcw, Search, ShieldCheck, Sparkles, TriangleAlert, Users, type LucideIcon } from 'lucide-react';
import juanita from '../assets/juanita.webp';
import { api, errMsg } from '../lib/api.ts';
import { lostConnection } from '../lib/extension.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import type { BrowserDevice, ControlOverview, Conversation, Dashboard, Mission, Recent } from '../lib/types.ts';
import { useAgent } from '../components/agent.tsx';
import { When } from '../components/common.tsx';
import { Composer, type Order } from '../components/composer.tsx';
import { isOver, MissionBadge, useControl } from '../components/mission.tsx';
import { Badge, Button, Card, ErrorState, Notice, Spinner, type Tone } from '../components/ui.tsx';

const BOX = 'home-order';

/** One box for everything, what Juanita has in hand, and nothing else in the way. All that is shown here is real. */
export function HomePage() {
  const { t } = useI18n();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const day = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/api/dashboard'), refetchInterval: 120_000 });
  const control = useQuery({ queryKey: ['control'], queryFn: () => api<ControlOverview>('/api/control'), refetchInterval: 30_000 });
  const send = useMutation({
    mutationFn: async (order: Order) => {
      const c = await api<Conversation>('/api/conversations', { body: {} });
      await api(`/api/conversations/${c.id}/messages`, { body: order });
      void qc.invalidateQueries({ queryKey: ['conversations'] });
      void nav(`/assistant/${c.id}`);
    },
  });
  /** Leaves the order written, so that the person can read it, change it and send it. */
  const write = (order: MessageKey) => () => {
    setText(t(order));
    const box = document.getElementById(BOX) as HTMLTextAreaElement | null;
    box?.focus();
  };

  if (day.isLoading || control.isLoading) return <Spinner />;
  if (day.isError || control.isError) return <ErrorState error={day.error ?? control.error} onRetry={() => void Promise.all([day.refetch(), control.refetch()])} />;
  const d = day.data!;
  const c = control.data!;
  const active = c.missions.filter((m) => !isOver(m));
  const waiting = c.approvals.length;
  const ready = d.setup.hasProvider && d.setup.hasConnector;

  return (
    <div className="mx-auto max-w-7xl">
      <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <div>
            <Hero name={d.user.name.split(' ')[0] ?? ''} />
            <div className="relative z-10 -mt-5 sm:-mt-10 sm:px-4">
              <Composer id={BOX} big text={text} onText={setText} onSend={send.mutateAsync} sending={send.isPending} error={send.error} />
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Quick icon={Users} title="home.review" about="home.reviewAbout" onClick={write('home.reviewOrder')} />
            <Quick icon={PenLine} title="home.write" about="home.writeAbout" onClick={() => void nav('/publications?new=')} />
            <Quick icon={Search} title="home.research" about="home.researchAbout" onClick={write('home.researchOrder')} />
            <Quick icon={RefreshCcw} title="home.repeat" about="home.repeatAbout" onClick={() => void nav('/schedules')} />
          </ul>
          {waiting > 0 && (
            <Notice tone="amber" icon={<ShieldCheck className="h-4 w-4" />}>
              <Link to="/control" className="font-medium underline">
                {t(waiting === 1 ? 'home.waitsOne' : 'home.waits', { n: waiting })}
              </Link>
            </Notice>
          )}
          {!ready && <Setup d={d} />}
          {active.length > 0 && (
            <div className="xl:hidden">
              <Active missions={active} />
            </div>
          )}
          <RecentCard items={d.recent} />
        </div>
        {/* On the phone all this is one touch away: the state in the button at the top, the ideas in Encargos. */}
        <div className="hidden flex-col gap-4 xl:flex">
          <AgentCard devices={c.devices} budget={c.budget} hasProvider={d.setup.hasProvider} />
          <Active missions={active} />
          <Ideas ideas={c.suggestions} />
        </div>
      </div>
      <Foot d={d} c={c} />
    </div>
  );
}

function Hero({ name }: { name: string }) {
  const { t } = useI18n();
  return (
    <section className="relative flex h-44 overflow-hidden rounded-3xl border border-slate-200 bg-[#01040f] text-white sm:h-96 dark:border-slate-800">
      <img src={juanita} alt="" className="absolute right-0 bottom-0 h-44 mask-[linear-gradient(to_right,transparent,#000_18%)] sm:right-auto sm:left-2 sm:h-[23.5rem] sm:mask-[linear-gradient(to_right,transparent,#000_8%,#000_88%,transparent)]" />
      <div className="relative flex w-3/5 flex-col justify-center gap-1 p-4 pb-8 sm:ml-auto sm:w-1/2 sm:items-center sm:gap-3 sm:p-6 sm:pb-14 sm:text-center">
        <p className="hidden bg-linear-to-r from-fuchsia-400 via-violet-400 to-sky-400 bg-clip-text text-5xl font-bold text-transparent sm:block lg:text-6xl">Juanita AI</p>
        <p className="hidden text-lg text-slate-300 sm:block">{t('home.what')}</p>
        <p className="hidden gap-2 text-sm font-medium sm:flex">
          <span className="text-fuchsia-300">{t('home.do1')}</span> · <span className="text-sky-300">{t('home.do2')}</span> · <span className="text-cyan-300">{t('home.do3')}</span> · <span className="text-violet-300">{t('home.do4')}</span>
        </p>
        <div className="sm:mt-2 sm:rounded-2xl sm:border sm:border-slate-700 sm:bg-slate-900/80 sm:px-6 sm:py-4">
          <h1 className="text-xl font-semibold">
            {t('home.greeting', { name })} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-1 text-sm text-slate-200">{t('home.ask')}</p>
        </div>
      </div>
    </section>
  );
}

function Quick({ icon: Icon, title, about, onClick }: { icon: LucideIcon; title: MessageKey; about: MessageKey; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <li>
      <button type="button" onClick={onClick} className="flex h-full w-full flex-col gap-0.5 rounded-2xl border border-slate-200 bg-white p-3 text-left hover:border-brand-500 sm:p-4 dark:border-slate-800 dark:bg-slate-900">
        <Icon className="mb-1 h-6 w-6 text-brand-600" aria-hidden />
        <span className="text-sm font-semibold">{t(title)}</span>
        <span className="text-xs text-slate-500">{t(about)}</span>
      </button>
    </li>
  );
}

/** What is missing before Juanita can work. It goes away by itself. */
function Setup({ d }: { d: Dashboard }) {
  const { t } = useI18n();
  const step = (done: boolean, to: string, label: MessageKey) => (
    <li className="flex items-center gap-2">
      {done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="✓" /> : <Circle className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />}
      <Link to={to} className={done ? 'text-slate-500 line-through' : 'text-brand-600 hover:underline'}>
        {t(label)}
      </Link>
    </li>
  );
  return (
    <Card title={t('home.setup')}>
      <ul className="flex flex-col gap-2 text-sm">
        {step(d.setup.hasProvider, '/settings#providers', 'home.setupProvider')}
        {step(d.user.aiConsent, '/settings#privacy', 'home.setupConsent')}
        {step(d.setup.hasConnector, '/connectors', 'home.setupConnector')}
      </ul>
    </Card>
  );
}

const KIND = { mission: ClipboardList, publication: Megaphone, chat: MessagesSquare, review: CalendarDays } as const;
const RECENT_TONE: Record<string, Tone> = { completed: 'green', published: 'green', failed: 'red', running: 'blue', publishing: 'blue', awaiting_approval: 'amber', user_assistance_required: 'amber', waiting_budget: 'amber' };

function RecentBadge({ r }: { r: Recent }) {
  const { t } = useI18n();
  if (r.kind === 'mission') return <MissionBadge status={r.status as Mission['status']} />;
  const words = (r.kind === 'publication' ? `pub.status.${r.status}` : `status.${r.status}`) as MessageKey;
  return <Badge tone={RECENT_TONE[r.status] ?? 'slate'}>{t(words) === words ? r.status : t(words)}</Badge>;
}

function RecentCard({ items }: { items: Recent[] }) {
  const { t } = useI18n();
  return (
    <Card title={t('home.activity')} actions={<More to="/activity" label="home.history" />}>
      {!items.length && <p className="text-sm text-slate-500">{t('home.nothingYet')}</p>}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((r, i) => {
          const Icon = KIND[r.kind];
          return (
            // The phone shows the last four.
            <li key={r.id} className={i > 3 ? 'hidden sm:block' : ''}>
              <Link to={r.link} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-600/20">
                  <Icon className="h-4.5 w-4.5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.title}</span>
                  <span className="block truncate text-xs text-slate-500">
                    <When date={r.at} />
                    {r.detail && ` · ${r.detail}`}
                  </span>
                </span>
                <RecentBadge r={r} />
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const More = ({ to, label }: { to: string; label: MessageKey }) => {
  const { t } = useI18n();
  return (
    <Link to={to} className="text-xs text-brand-600 hover:underline">
      {t(label)}
    </Link>
  );
};

/** What Juanita needs to work, checked now: the line with her, a browser, and an AI with money left. */
function AgentCard({ devices, budget, hasProvider }: { devices: BrowserDevice[]; budget: ControlOverview['budget']; hasProvider: boolean }) {
  const { t } = useI18n();
  const state = useAgent();
  const browser = devices.find((x) => x.online && !x.paused) ?? devices.find((x) => x.online) ?? devices[0];
  const spent = budget.spentUsd >= budget.limitUsd;
  const row = (ok: boolean, to: string, words: ReactNode) => (
    <li className="flex items-center gap-2">
      {ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />}
      {ok ? words : <Link to={to} className="underline">{words}</Link>}
    </li>
  );
  return (
    <Card title={t('home.agent')}>
      <div className="flex items-center gap-4">
        <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-2 border-brand-500 text-brand-600 shadow-[0_0_1.2rem_-0.3rem] shadow-brand-500">
          <Bot className="h-9 w-9" aria-hidden />
        </span>
        <ul className="flex min-w-0 flex-col gap-1.5 text-sm">
          <li className="flex items-center gap-2 font-medium">
            <span className={`mx-0.5 h-3 w-3 shrink-0 rounded-full ${state.dot}`} aria-hidden /> {t(state.key)}
          </li>
          {row(Boolean(browser?.online && !browser.paused), '/control?tab=perms', t(!browser ? 'home.noBrowser' : browser.paused ? 'home.browserPaused' : browser.online ? 'home.browserReady' : lostConnection(devices) ? 'home.browserLost' : 'home.browserOff'))}
          {browser?.online && row(true, '', t('home.extension', { v: browser.version }))}
          {row(hasProvider && !spent, hasProvider ? '/ai' : '/settings#providers', t(!hasProvider ? 'home.noAi' : spent ? 'home.aiSpent' : 'home.aiReady'))}
        </ul>
      </div>
    </Card>
  );
}

function Active({ missions }: { missions: Mission[] }) {
  const { t } = useI18n();
  return (
    <Card title={t('home.active')} actions={<More to="/control" label="home.all" />}>
      {!missions.length && <p className="text-sm text-slate-500">{t('home.noActive')}</p>}
      <ul className="flex flex-col gap-3">
        {missions.slice(0, 4).map((m) => {
          const done = m.steps.filter((s) => s.status === 'completed').length;
          return (
            <li key={m.id}>
              <Link to={`/control/${m.id}`} className="flex flex-col gap-1.5 rounded-xl hover:underline">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{m.title}</span>
                  <MissionBadge status={m.status} />
                </span>
                {m.steps.length > 0 && (
                  <span className="flex items-center gap-2 text-xs text-slate-500">
                    <progress className="bar" max={m.steps.length} value={done} aria-label={t('mis.progress', { done, all: m.steps.length })} />
                    {done}/{m.steps.length}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Ideas({ ideas }: { ideas: ControlOverview['suggestions'] }) {
  const { t } = useI18n();
  const nav = useNavigate();
  const act = useControl();
  if (!ideas.length) return null;
  return (
    <Card title={t('home.ideas')} actions={<More to="/control?tab=ideas" label="home.all" />}>
      <ul className="flex flex-col gap-3">
        {ideas.slice(0, 3).map((s) => (
          <li key={s.id} className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <Lightbulb className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{s.title}</p>
              <p className="mb-2 text-xs text-slate-500">{s.reason}</p>
              <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: `suggestions/${s.id}/accept` }, { onSuccess: (r) => void nav((r as { link: string }).link) })}>
                {t(`ctl.accept.${s.action.kind}`)}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {act.isError && <p role="alert" className="mt-2 text-sm text-red-600">{errMsg(act.error)}</p>}
    </Card>
  );
}

const APP: Record<string, LucideIcon> = { canvas: GraduationCap, canva: Palette, github: GitBranch, google: Mail, facebook_pages: Users };

function Foot({ d, c }: { d: Dashboard; c: ControlOverview }) {
  const { t, locale } = useI18n();
  const permits = c.sites.length + c.authorizations.length;
  const part = c.budget.limitUsd > 0 ? c.budget.spentUsd / c.budget.limitUsd : 0;
  const usd = (n: number) => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-ES', { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(n);
  const cell = 'flex min-w-0 items-center gap-3 p-4';
  return (
    <footer className="mt-4 hidden divide-x divide-slate-200 rounded-2xl border border-slate-200 bg-white text-sm md:grid md:grid-cols-2 xl:grid-cols-4 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
      <Link to="/control?tab=perms" className={cell}>
        <ShieldCheck className="h-7 w-7 shrink-0 text-brand-600" aria-hidden />
        <span>
          <span className="block font-medium">{t('home.permits', { n: permits })}</span>
          <span className="text-xs text-slate-500">{t('home.permitsAbout')}</span>
        </span>
      </Link>
      <Link to="/ai" className={cell}>
        <Sparkles className="h-7 w-7 shrink-0 text-brand-600" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-slate-500">{t('home.spent')}</span>
          <span className="block font-medium">
            {usd(c.budget.spentUsd)} / {usd(c.budget.limitUsd)} USD
          </span>
          <progress className={`bar mt-1 ${part >= 1 ? 'text-red-500' : part >= 0.7 ? 'text-amber-500' : ''}`} max={1} value={Math.min(1, part)} aria-label={t('home.spent')} />
        </span>
      </Link>
      <div className={cell}>
        <span className="min-w-0 flex-1">
          <span className="mb-1.5 block text-xs text-slate-500">{t('home.connections')}</span>
          <span className="flex flex-wrap gap-1.5">
            {d.connectors.slice(0, 5).map((x) => {
              const Icon = APP[x.type] ?? Plug;
              return (
                <Link key={x.id} to="/connectors" title={`${x.label}: ${t(`conn.status.${x.status}` as MessageKey)}`} aria-label={`${x.label}: ${t(`conn.status.${x.status}` as MessageKey)}`} className={`grid h-9 w-9 place-items-center rounded-xl border ${x.status === 'error' ? 'border-red-500 text-red-600' : 'border-slate-200 text-brand-600 dark:border-slate-700'}`}>
                  <Icon className="h-4.5 w-4.5" aria-hidden />
                </Link>
              );
            })}
            <Link to="/connectors" title={t('home.connect')} aria-label={t('home.connect')} className="grid h-9 w-9 place-items-center rounded-xl border border-dashed border-slate-300 text-slate-500 hover:border-brand-500 dark:border-slate-600">
              <Plus className="h-4.5 w-4.5" aria-hidden />
            </Link>
          </span>
        </span>
      </div>
      <Link to="/day" className={cell}>
        <CalendarDays className="h-7 w-7 shrink-0 text-brand-600" aria-hidden />
        <span className="min-w-0">
          <span className="block font-medium first-letter:uppercase">{new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: d.user.timezone }).format(new Date())}</span>
          <span className="block text-xs text-slate-500">
            {d.nextSchedule ? (
              <>
                {d.nextSchedule.name}: <When date={d.nextSchedule.nextRunAt} />
              </>
            ) : (
              t('home.noNext')
            )}
          </span>
        </span>
      </Link>
    </footer>
  );
}
