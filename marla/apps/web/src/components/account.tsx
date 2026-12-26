import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { applyTheme, savedTheme, THEMES, type Theme } from '../lib/theme.ts';
import { useSession } from '../lib/session.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Button, Field } from './ui.tsx';

export function ThemeSelect() {
  const { t } = useI18n();
  const [theme, setTheme] = useState(savedTheme);
  return (
    <Field label={t('theme.title')}>
      {(id) => (
        <select
          id={id}
          value={theme}
          onChange={(e) => {
            setTheme(e.target.value as Theme);
            applyTheme(e.target.value as Theme);
          }}
        >
          {THEMES.map((x) => (
            <option key={x} value={x}>
              {t(`theme.${x}`)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** The person and what is only about them: the language, the look, and the way out. */
export function Account() {
  const { t, locale, setLocale } = useI18n();
  const { user, signOut } = useSession();
  return (
    <div className="flex flex-col gap-3">
      <p className="truncate text-xs text-slate-500">{user?.email}</p>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('set.language')}>
          {(id) => (
            <select id={id} value={locale} onChange={(e) => setLocale(e.target.value as 'es' | 'en')}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          )}
        </Field>
        <ThemeSelect />
      </div>
      <Button onClick={() => void signOut()} icon={<LogOut className="h-4 w-4" />}>
        {t('auth.logout')}
      </Button>
    </div>
  );
}

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');

export function Who() {
  const { t } = useI18n();
  const { user } = useSession();
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 text-left">
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-linear-to-br from-brand-500 to-blue-600 text-sm font-semibold text-white">
        {initials(user?.name)}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{user?.name}</span>
        <span className="block text-xs text-slate-500">{t('nav.account')}</span>
      </span>
    </span>
  );
}
