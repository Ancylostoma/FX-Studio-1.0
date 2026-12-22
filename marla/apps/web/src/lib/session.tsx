import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, setToken, setUnauthorizedHandler } from './api.ts';
import { isNative } from './platform.ts';
import type { User } from './types.ts';
import { useI18n } from '../i18n/index.tsx';

export interface Registration {
  email: string;
  password: string;
  name: string;
  /** Printed by the installer of a public server. */
  setupCode?: string;
}

interface SessionValue {
  user: User | null;
  loading: boolean;
  /** Network/server problem while checking the session (distinct from "not logged in"). */
  error: string | null;
  refresh(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  register(data: Registration): Promise<void>;
  signOut(): Promise<void>;
  setUser(u: User): void;
}

const Ctx = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const qc = useQueryClient();
  const { setLocale, locale } = useI18n();

  const setUser = useCallback(
    (u: User) => {
      setUserState(u);
      if (u.locale !== locale) setLocale(u.locale);
    },
    [locale, setLocale],
  );

  const refresh = useCallback(async () => {
    try {
      const { user: u } = await api<{ user: User }>('/api/auth/me');
      setUser(u);
      setError(null);
    } catch (e) {
      setUserState(null);
      if (!(e instanceof ApiError && e.status === 401)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [setUser]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUserState(null);
      qc.clear();
    });
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const res = await api<{ user: User; token?: string }>('/api/auth/login', { body: { email, password, client: isNative ? 'mobile' : 'web' } });
      if (res.token) await setToken(res.token);
      setUser(res.user);
      setError(null);
    },
    [setUser],
  );

  const register = useCallback(
    async (data: Registration) => {
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const res = await api<{ user: User; token?: string }>('/api/auth/register', {
        body: { ...data, timezone, locale, client: isNative ? 'mobile' : 'web' },
      });
      if (res.token) await setToken(res.token);
      setUser(res.user);
    },
    [locale, setUser],
  );

  const signOut = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* session may already be gone */
    }
    await setToken(null);
    setUserState(null);
    qc.clear();
  }, [qc]);

  return <Ctx.Provider value={{ user, loading, error, refresh, signIn, register, signOut, setUser }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSession outside provider');
  return v;
}
