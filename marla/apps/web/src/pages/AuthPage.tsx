import { useEffect, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, apiBase, errMsg, setBaseUrl } from '../lib/api.ts';
import { isNative, serverStore } from '../lib/platform.ts';
import { useSession } from '../lib/session.tsx';
import { useI18n } from '../i18n/index.tsx';
import { Button, ErrorState, Field, Notice, Spinner } from '../components/ui.tsx';

export function AuthPage() {
  const { t, locale, setLocale } = useI18n();
  const { signIn, register } = useSession();
  const [server, setServer] = useState(apiBase());
  const [serverSet, setServerSet] = useState(!isNative || Boolean(apiBase()));
  const status = useQuery({
    queryKey: ['auth-status', serverSet, apiBase()],
    queryFn: () => api<{ hasUsers: boolean; registrationOpen: boolean; needsSetupCode?: boolean }>('/api/auth/status'),
    enabled: serverSet,
    retry: false,
  });
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status.data && !status.data.hasUsers) setMode('register');
  }, [status.data]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await signIn(email, password);
      else await register({ email, password, name, ...(setupCode ? { setupCode } : {}) });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const saveServer = async (e: FormEvent) => {
    e.preventDefault();
    const url = server.trim().replace(/\/+$/, '');
    let parsed: URL | null = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (!parsed || !/^https?:$/.test(parsed.protocol)) {
      setError(t('auth.serverInvalid'));
      return;
    }
    // The session token travels in a header: never over cleartext HTTP from the app.
    if (parsed.protocol !== 'https:') {
      setError(t('auth.serverHttps'));
      return;
    }
    await serverStore.set(url);
    setBaseUrl(url);
    setError(null);
    setServerSet(true);
  };

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="favicon.svg" alt="" className="h-9 w-9" />
            <div>
              <h1 className="text-xl font-bold">{t('app.name')}</h1>
              <p className="text-xs text-slate-500">{t('app.tagline')}</p>
            </div>
          </div>
          <select aria-label={t('set.language')} value={locale} onChange={(e) => setLocale(e.target.value as 'es' | 'en')} className="py-1 text-xs">
            <option value="es">ES</option>
            <option value="en">EN</option>
          </select>
        </div>

        {isNative && (
          <form onSubmit={saveServer} className="mb-5 flex flex-col gap-2">
            <Field label={t('auth.server')} hint={t('auth.serverHint')}>
              {(id) => <input id={id} type="url" inputMode="url" autoComplete="url" required value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://" />}
            </Field>
            <Button type="submit" variant={serverSet ? 'secondary' : 'primary'}>
              {t('auth.serverSave')}
            </Button>
          </form>
        )}

        {serverSet && status.isLoading && <Spinner />}
        {serverSet && status.isError && <ErrorState error={status.error} onRetry={() => void status.refetch()} />}

        {serverSet && status.data && (
          <>
            {mode === 'register' && !status.data.hasUsers && <Notice>{t('auth.firstRun')}</Notice>}
            {mode === 'register' && status.data.hasUsers && !status.data.registrationOpen ? (
              <Notice tone="amber">{t('auth.closed')}</Notice>
            ) : (
              <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
                {mode === 'register' && (
                  <Field label={t('auth.name')}>{(id) => <input id={id} required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
                )}
                <Field label={t('auth.email')}>
                  {(id) => <input id={id} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}
                </Field>
                <Field label={t('auth.password')} hint={mode === 'register' ? t('auth.passwordHint') : undefined}>
                  {(id) => (
                    <input
                      id={id}
                      type="password"
                      required
                      minLength={mode === 'register' ? 10 : 1}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  )}
                </Field>
                {mode === 'register' && status.data.needsSetupCode && (
                  <Field label={t('auth.setupCode')} hint={t('auth.setupCodeHint')}>
                    {(id) => <input id={id} required autoComplete="off" autoCapitalize="none" spellCheck={false} value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />}
                  </Field>
                )}
                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
                <Button type="submit" variant="primary" loading={busy}>
                  {mode === 'login' ? t('auth.login') : t('auth.register')}
                </Button>
              </form>
            )}
            {status.data.hasUsers && status.data.registrationOpen && (
              <button type="button" className="mt-3 w-full text-center text-sm text-brand-600 hover:underline" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
                {mode === 'login' ? t('auth.register') : t('auth.login')}
              </button>
            )}
            {mode === 'register' && status.data.hasUsers && !status.data.registrationOpen && (
              <button type="button" className="mt-3 w-full text-center text-sm text-brand-600 hover:underline" onClick={() => setMode('login')}>
                {t('auth.login')}
              </button>
            )}
          </>
        )}
        {!serverSet && error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
