import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FacebookPage from '../pages/FacebookPage.tsx';
import { mockFetch, renderWithProviders } from './utils.tsx';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.marlaExtension;
  vi.restoreAllMocks();
});
const routes = { '/api/facebook/groups': [], '/api/connectors': [], 'POST /api/extension/code': { code: 'ABCDE23456', expiresInSeconds: 300 } };

describe('Facebook panel of the Chrome extension', () => {
  it('explains how to install it when it is missing', async () => {
    mockFetch(routes);
    renderWithProviders(<FacebookPage />);
    expect(await screen.findByText(/solo se detecta en http:\/\/localhost:8787/)).toBeTruthy(); // the test page has another address
    expect(screen.getByRole('link', { name: 'Abrir Juanita en localhost:8787' }).getAttribute('href')).toBe('http://localhost:8787/#/control');
    expect(screen.getByText(/pulsa «Cargar descomprimida»/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Conectar la extensión' })).toBeNull();
  });

  it('gives it a one-time code, and says that it is connected only when the extension answers', async () => {
    document.documentElement.dataset.marlaExtension = '1.2.0';
    mockFetch(routes);
    const answers = [{ ok: false, error: 'El código no vale o caducó.' }, { ok: true }];
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {
      window.dispatchEvent(new MessageEvent('message', { source: window, data: { type: 'marla:connected', ...answers.shift() } }));
    });
    renderWithProviders(<FacebookPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Conectar la extensión' }));
    expect(await screen.findByText('El código no vale o caducó.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Conectar la extensión' }));
    expect(await screen.findByText(/^Conectada\./)).toBeTruthy();
    expect(post.mock.calls[0]).toEqual([{ type: 'marla:connect', code: 'ABCDE23456' }, window.location.origin]);
  });

  it('asks to update a version that worked with a single key', async () => {
    document.documentElement.dataset.marlaExtension = '1.1.0';
    mockFetch(routes);
    renderWithProviders(<FacebookPage />);
    expect(await screen.findByText(/versión anterior/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Conectar la extensión' })).toBeNull();
  });
});
