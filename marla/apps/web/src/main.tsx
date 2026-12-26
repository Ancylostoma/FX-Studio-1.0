import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError, initApi } from './lib/api.ts';
import { isNative } from './lib/platform.ts';
import { applyTheme } from './lib/theme.ts';
import { I18nProvider } from './i18n/index.tsx';
import { SessionProvider } from './lib/session.tsx';
import { App } from './App.tsx';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
    },
  },
});

async function start() {
  applyTheme();
  await initApi();
  document.documentElement.lang = localStorage.getItem('marla.locale') === 'en' ? 'en' : 'es';
  // The service worker (installable PWA) is only used on the web; the Android app bundles its assets.
  if (!isNative && import.meta.env.PROD) {
    const { registerSW } = await import('virtual:pwa-register');
    const updateSW = registerSW({
      onNeedRefresh() {
        const msg = document.documentElement.lang === 'en' ? 'A new version of Juanita is available. Reload now?' : 'Hay una nueva versión de Juanita. ¿Recargar ahora?';
        if (window.confirm(msg)) void updateSW(true);
      },
    });
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <HashRouter>
            <SessionProvider>
              <App />
            </SessionProvider>
          </HashRouter>
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}
void start();
