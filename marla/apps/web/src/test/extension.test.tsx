import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FacebookPage from '../pages/FacebookPage.tsx';
import { mockFetch, renderWithProviders } from './utils.tsx';

afterEach(() => {
  delete document.documentElement.dataset.marlaExtension;
  vi.restoreAllMocks();
});
const routes = { '/api/facebook/groups': [], '/api/connectors': [], 'POST /api/extension/connect': { token: 'llave' } };

describe('Facebook panel of the Chrome extension', () => {
  it('explains how to install it when it is missing', async () => {
    mockFetch(routes);
    renderWithProviders(<FacebookPage />);
    expect(await screen.findByText('Cómo instalar la extensión')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Conectar la extensión' })).toBeNull();
  });

  it('gives it its key, and says so only when the extension answers', async () => {
    document.documentElement.dataset.marlaExtension = '1.1.0';
    mockFetch(routes);
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {
      window.dispatchEvent(new MessageEvent('message', { source: window, data: { type: 'marla:connected', ok: true } }));
    });
    renderWithProviders(<FacebookPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Conectar la extensión' }));
    expect(await screen.findByText(/^Conectada\./)).toBeTruthy();
    expect(post.mock.calls[0]).toEqual([{ type: 'marla:connect', token: 'llave' }, window.location.origin]);
  });
});
