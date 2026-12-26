import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell, ChevronsUpDown, LayoutGrid, ShieldCheck, type LucideIcon } from 'lucide-react';
import { api } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Approval, Notification } from '../lib/types.ts';
import { Account, Who } from './account.tsx';
import { AgentPill } from './agent.tsx';
import { PHONE_BAR, SECTIONS, sectionOf } from './sections.ts';
import { StopBanner } from './StopButton.tsx';

function Logo() {
  const { t } = useI18n();
  return (
    <Link to="/" className="flex items-center gap-2.5">
      <img src="favicon.svg" alt="" className="h-9 w-9 lg:h-12 lg:w-12" />
      <span className="lg:leading-tight">
        <span className="block text-lg font-bold">{t('app.name')}</span>
        <span className="hidden text-xs text-slate-500 lg:block">{t('app.tagline')}</span>
      </span>
    </Link>
  );
}

export function Layout() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  // The menus that are open belong to the page that is left.
  useEffect(() => document.querySelectorAll<HTMLElement>('.menu:popover-open').forEach((m) => m.hidePopover()), [pathname]);

  const notif = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => api<{ items: Notification[]; unread: number }>('/api/notifications?unread=true'), refetchInterval: 120_000 });
  const approvals = useQuery({ queryKey: ['approvals', 'pending'], queryFn: () => api<Approval[]>('/api/approvals?status=pending'), refetchInterval: 120_000 });
  const pending = approvals.data?.length ?? 0;
  const unread = notif.data?.unread ?? 0;
  const inBar = PHONE_BAR.some((s) => s === section);
  const tab = (to: string, Icon: LucideIcon, label: string, on: boolean) => (
    <Link key={to} to={to} aria-current={on ? 'page' : undefined} className={`flex min-w-0 flex-col items-center gap-0.5 pt-2 pb-1.5 text-[0.68rem] font-medium tracking-tight ${on ? 'text-brand-600' : 'text-slate-500'}`}>
      <Icon className="h-5 w-5" aria-hidden />
      {label}
    </Link>
  );

  return (
    <div className="flex h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2 focus:text-slate-900">
        {t('app.skip')}
      </a>
      <StopBanner />
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 flex-col gap-4 overflow-y-auto border-r border-slate-200 bg-white p-3 lg:flex dark:border-slate-800 dark:bg-slate-900/60">
          <div className="p-2">
            <Logo />
          </div>
          <nav aria-label={t('nav.menu')} className="flex flex-col gap-1">
            {SECTIONS.map((s) => {
              const on = s === section;
              return (
                <Link
                  key={s.key}
                  to={s.pages[0]!.to}
                  aria-current={on ? 'page' : undefined}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${on ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}
                >
                  <s.icon className={`h-4.5 w-4.5 ${on ? '' : 'text-brand-600'}`} aria-hidden />
                  {t(s.key)}
                </Link>
              );
            })}
          </nav>
          <button type="button" popoverTarget="account-menu" className="mt-auto flex items-center gap-2 rounded-2xl border border-slate-200 p-3 hover:border-brand-500 dark:border-slate-700">
            <Who />
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
          </button>
          <div id="account-menu" popover="auto" className="menu bottom-24 left-3 w-80">
            <Account />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-2 px-3 py-2 sm:px-6 sm:pt-4">
            <div className="lg:hidden">
              <Logo />
            </div>
            <div className="flex-1" />
            {pending > 0 && (
              <NavLink to="/activity?tab=approvals" className="flex items-center gap-1 rounded-xl bg-amber-100 px-2.5 py-2 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <ShieldCheck className="h-4 w-4" aria-hidden /> {pending}
                <span className="sr-only">{t('home.approvals')}</span>
              </NavLink>
            )}
            <AgentPill />
            <NavLink to="/notifications" className="relative rounded-xl border border-slate-200 bg-white p-2 hover:border-brand-500 dark:border-slate-700 dark:bg-slate-900" aria-label={`${t('nav.notifications')} (${unread})`}>
              <Bell className="h-5 w-5" />
              {unread > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-brand-600 px-1 text-center text-xs text-white">{unread > 99 ? '99+' : unread}</span>}
            </NavLink>
          </header>
          <main id="main" className="min-h-0 min-w-0 flex-1 overflow-y-auto p-3 pb-6 sm:px-6">
            {section && section.pages.length > 1 && (
              <nav aria-label={t(section.key)} className="mb-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl 2xl:ml-[max(0px,calc((100%-72rem)/2))] border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
                {section.pages.map((p) => (
                  <NavLink key={p.to} to={p.to} className={({ isActive }) => `rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap ${isActive ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}>
                    {t(p.key)}
                  </NavLink>
                ))}
              </nav>
            )}
            <Outlet />
          </main>
          <nav aria-label={t('nav.menu')} className="grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden dark:border-slate-800 dark:bg-slate-900">
            {PHONE_BAR.map((s) => tab(s.pages[0]!.to, s.icon, t(s.key === 'nav.assistant' ? 'nav.chat' : s.key), s === section))}
            {tab('/more', LayoutGrid, t('nav.more'), !inBar)}
          </nav>
        </div>
      </div>
    </div>
  );
}
