import { Link } from 'react-router';
import { Account, Who } from '../components/account.tsx';
import { THE_REST } from '../components/sections.ts';
import { StopButton } from '../components/StopButton.tsx';
import { Card, PageHeader } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';

/** On the phone: everything that does not fit in the bar at the bottom. */
export default function MorePage() {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <PageHeader title={t('nav.more')} />
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {THE_REST.map((s) => (
          <li key={s.key}>
            <Link to={s.pages[0]!.to} className="flex h-full flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-4 hover:border-brand-500 dark:border-slate-800 dark:bg-slate-900">
              <s.icon className="mb-1 h-6 w-6 text-brand-600" aria-hidden />
              <span className="font-semibold">{t(s.key)}</span>
              {s.pages.length > 1 && <span className="text-xs text-slate-500">{s.pages.map((p) => t(p.key)).join(' · ')}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <StopButton />
      <Card>
        <div className="flex flex-col gap-3">
          <Who />
          <Account />
        </div>
      </Card>
    </div>
  );
}
