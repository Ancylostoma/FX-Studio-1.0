import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  Bot,
  CalendarClock,
  FileText,
  Gauge,
  GraduationCap,
  Home,
  ListChecks,
  LogOut,
  Megaphone,
  MonitorCheck,
  Menu,
  Plug,
  Settings,
  ShieldCheck,
  Tag,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import { useSession } from '../lib/session.tsx';
import { useRealtime } from '../lib/realtime.tsx';
import type { Approval, Notification } from '../lib/types.ts';
import { StopBanner, StopButton } from './StopButton.tsx';

const NAV: { to: string; key: MessageKey; icon: ReactNode }[] = [
  { to: '/', key: 'nav.home', icon: <Home className="h-4 w-4" /> },
  { to: '/assistant', key: 'nav.assistant', icon: <Bot className="h-4 w-4" /> },
  { to: '/control', key: 'nav.control', icon: <MonitorCheck className="h-4 w-4" /> },
  { to: '/tasks', key: 'nav.tasks', icon: <ListChecks className="h-4 w-4" /> },
  { to: '/facebook', key: 'nav.facebook', icon: <Users className="h-4 w-4" /> },
  { to: '/publications', key: 'nav.publications', icon: <Megaphone className="h-4 w-4" /> },
  { to: '/ads', key: 'nav.ads', icon: <Tag className="h-4 w-4" /> },
  { to: '/academic', key: 'nav.academic', icon: <GraduationCap className="h-4 w-4" /> },
  { to: '/connectors', key: 'nav.connectors', icon: <Plug className="h-4 w-4" /> },
  { to: '/schedules', key: 'nav.schedules', icon: <CalendarClock className="h-4 w-4" /> },
  { to: '/documents', key: 'nav.documents', icon: <FileText className="h-4 w-4" /> },
  { to: '/notifications', key: 'nav.notifications', icon: <Bell className="h-4 w-4" /> },
  { to: '/activity', key: 'nav.activity', icon: <Activity className="h-4 w-4" /> },
  { to: '/ai', key: 'nav.ai', icon: <Gauge className="h-4 w-4" /> },
  { to: '/settings', key: 'nav.settings', icon: <Settings className="h-4 w-4" /> },
];

export function Layout() {
  const { t, locale, setLocale } = useI18n();
  const { user, signOut } = useSession();
  const { connected } = useRealtime();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const notif = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => api<{ items: Notification[]; unread: number }>('/api/notifications?unread=true'), refetchInterval: 120_000 });
  const approvals = useQuery({ queryKey: ['approvals', 'pending'], queryFn: () => api<Approval[]>('/api/approvals?status=pending'), refetchInterval: 120_000 });
  const pending = approvals.data?.length ?? 0;
  const unread = notif.data?.unread ?? 0;

  const nav = (
    <nav aria-label={t('nav.menu')} className="flex flex-col gap-0.5 p-2">
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.to === '/'}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
              isActive ? 'bg-brand-50 text-brand-700 dark:bg-brand-600/20 dark:text-brand-100' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`
          }
        >
          {n.icon}
          <span className="flex-1">{t(n.key)}</span>
          {n.to === '/notifications' && unread > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{unread}</span>}
          {n.to === '/activity' && pending > 0 && <span className="rounded-full bg-amber-500 px-1.5 text-xs text-white">{pending}</span>}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="flex h-full flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">
        {t('app.skip')}
      </a>
      <StopBanner />
      <header className="flex items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
        <button type="button" className="rounded p-2 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={() => setOpen(true)} aria-label={t('nav.menu')}>
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <img src="favicon.svg" alt="" className="h-7 w-7" />
          <span className="text-lg font-bold">{t('app.name')}</span>
        </div>
        <div className="flex-1" />
        {!connected && (
          <span title={t('common.realtimeOff')} className="text-amber-600">
            <WifiOff className="h-4 w-4" aria-label={t('common.realtimeOff')} />
          </span>
        )}
        {pending > 0 && (
          <NavLink to="/activity?tab=approvals" className="flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            <ShieldCheck className="h-4 w-4" aria-hidden /> {pending}
            <span className="sr-only">{t('home.approvals')}</span>
          </NavLink>
        )}
        <NavLink to="/notifications" className="relative rounded p-2 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label={`${t('nav.notifications')} (${unread})`}>
          <Bell className="h-5 w-5" />
          {unread > 0 && <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-red-500" />}
        </NavLink>
        <select aria-label={t('set.language')} value={locale} onChange={(e) => setLocale(e.target.value as 'es' | 'en')} className="py-1 text-xs">
          <option value="es">ES</option>
          <option value="en">EN</option>
        </select>
        <StopButton compact />
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 flex-col overflow-y-auto border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
          {nav}
          <div className="mt-auto border-t border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800">
            <div className="truncate font-medium text-slate-700 dark:text-slate-300">{user?.name}</div>
            <div className="truncate">{user?.email}</div>
            <button type="button" onClick={() => void signOut()} className="mt-2 flex items-center gap-1 text-slate-600 hover:underline dark:text-slate-300">
              <LogOut className="h-3 w-3" /> {t('auth.logout')}
            </button>
          </div>
        </aside>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={t('nav.menu')}>
            <div className="absolute inset-0 bg-slate-950/50" onClick={() => setOpen(false)} />
            <div className="absolute inset-y-0 left-0 flex w-72 flex-col overflow-y-auto bg-white shadow-xl dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-200 p-3 dark:border-slate-800">
                <span className="font-bold">{t('app.name')}</span>
                <button type="button" onClick={() => setOpen(false)} aria-label={t('nav.close')} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <X className="h-5 w-5" />
                </button>
              </div>
              {nav}
              <button type="button" onClick={() => void signOut()} className="m-3 mt-auto flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <LogOut className="h-4 w-4" /> {t('auth.logout')}
              </button>
            </div>
          </div>
        )}
        <main id="main" className="min-w-0 flex-1 overflow-y-auto p-3 pb-[calc(env(safe-area-inset-bottom)+1rem)] sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
