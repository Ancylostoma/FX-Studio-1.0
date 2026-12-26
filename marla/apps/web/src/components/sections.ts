import { CalendarDays, ChartColumn, ClipboardList, FileText, House, ListChecks, Megaphone, MessagesSquare, Plug, Settings, Users, type LucideIcon } from 'lucide-react';
import type { MessageKey } from '../i18n/index.tsx';

export interface Section {
  key: MessageKey;
  icon: LucideIcon;
  /** The first one is where the section opens. With more than one, they are tabs at the top. */
  pages: { to: string; key: MessageKey }[];
}

const one = (to: string, key: MessageKey, icon: LucideIcon): Section => ({ key, icon, pages: [{ to, key }] });

/** Every page of Juanita, in few places. A page that is not here can still be opened by its address, but nobody would find it. */
export const SECTIONS: Section[] = [
  one('/', 'nav.home', House),
  one('/control', 'nav.control', ClipboardList),
  { key: 'nav.tasks', icon: ListChecks, pages: [{ to: '/tasks', key: 'nav.tasks' }, { to: '/academic', key: 'nav.academic' }] },
  one('/facebook', 'nav.facebook', Users),
  { key: 'nav.publications', icon: Megaphone, pages: [{ to: '/publications', key: 'nav.publications' }, { to: '/ads', key: 'nav.ads' }] },
  one('/assistant', 'nav.assistant', MessagesSquare),
  one('/documents', 'nav.documents', FileText),
  { key: 'nav.calendar', icon: CalendarDays, pages: [{ to: '/day', key: 'nav.day' }, { to: '/schedules', key: 'nav.schedules' }] },
  one('/connectors', 'nav.connectors', Plug),
  { key: 'nav.stats', icon: ChartColumn, pages: [{ to: '/ai', key: 'nav.ai' }, { to: '/activity', key: 'nav.activity' }] },
  one('/settings', 'nav.settings', Settings),
];

/** What is always at hand on the phone. The rest is in «Más». */
const BAR: MessageKey[] = ['nav.home', 'nav.assistant', 'nav.control', 'nav.publications'];
export const PHONE_BAR = BAR.map((key) => SECTIONS.find((s) => s.key === key)!);
export const THE_REST = SECTIONS.filter((s) => !BAR.includes(s.key));

export const sectionOf = (path: string) => SECTIONS.find((s) => s.pages.some(({ to }) => path === to || (to !== '/' && path.startsWith(`${to}/`))));
