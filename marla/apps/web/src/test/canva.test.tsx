import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConnectorsPage from '../pages/ConnectorsPage.tsx';
import { ProvenanceText } from '../components/common.tsx';
import { resultLinks, splitLinks } from '../lib/links.ts';
import { mockFetch, renderWithProviders } from './utils.tsx';

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'marla_csrf=csrf-token-1';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const catalog = [
  { type: 'canva', name: 'Canva', description: 'd', maturity: 'tested_mock', authModes: ['oauth'], requirements: ['Desde el ordenador'], limitations: [], oauthProvider: 'mcp', oauthReady: true },
  { type: 'mcp', name: 'Servidor MCP remoto', description: 'd', maturity: 'tested_mock', authModes: ['header', 'oauth'], requirements: [], limitations: [], oauthProvider: 'mcp', oauthReady: true },
];
const account = (over: object = {}) => ({
  id: 'c1', type: 'mcp', preset: 'canva', name: 'Canva', label: 'Canva', status: 'connected', mode: 'oauth', config: {}, hasCredentials: true, lastCheckedAt: null, lastSuccessAt: null, lastError: null, maturity: 'operational', createdAt: '2026-01-01',
  permissions: { read: true, draft: true, action: false, ai: false }, ...over,
});

describe('Canva on the connections page', () => {
  it('asks only for a name and sends the person to the Canva login', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const calls = mockFetch({
      '/api/connectors/catalog': catalog,
      '/api/connectors': [],
      'POST /api/connectors': account({ status: 'not_configured' }),
      'POST /api/oauth/mcp/start': { url: 'https://mcp.canva.com/authorize?x=1' },
    });
    renderWithProviders(<ConnectorsPage />);
    await userEvent.click((await screen.findAllByRole('button', { name: 'Conectar' }))[0]!);
    expect(screen.queryByLabelText('URL base')).toBeNull();
    const buttons = screen.getAllByRole('button', { name: 'Conectar', hidden: true });
    await userEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://mcp.canva.com/authorize?x=1'));
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/api/connectors'))!.body).toMatchObject({ type: 'canva', mode: 'oauth' });
  });

  it('says that the assistant cannot use it yet and applies the recommended permissions on confirmation', async () => {
    let permission = 'blocked';
    const calls = mockFetch({
      '/api/connectors/catalog': catalog,
      '/api/connectors': () => [account()],
      '/api/connectors/c1/mcp-tools': () => [{ id: 't1', name: 'search-designs', description: null, inputSchema: {}, permission }],
      'POST /api/connectors/c1/mcp-tools/recommended': () => {
        permission = 'read';
        return { read: 7, action: 2, blocked: 24 };
      },
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    renderWithProviders(<ConnectorsPage />);
    await screen.findByText(/todavía no puede usarlo/);
    const button = screen.getByRole('button', { name: 'Activar lo recomendado' });
    await userEvent.click(button);
    expect(calls.some((c) => c.url.includes('recommended'))).toBe(false); // cancelled
    await userEvent.click(button);
    await screen.findByText(/7 herramientas de lectura, 2 con aprobación y 24 bloqueadas/);
    await screen.findByText(/activa "Enviar datos a la IA"/);
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});

describe('links in answers', () => {
  it('makes only bare https addresses clickable, without trailing punctuation', () => {
    renderWithProviders(<ProvenanceText text={'Listo: https://www.canva.com/design/DAF1/edit. No: javascript:alert(1) http://x.test'} />);
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://www.canva.com/design/DAF1/edit');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(splitLinks('sin enlaces')).toEqual([{ text: 'sin enlaces' }]);
    expect(resultLinks({ links: ['https://a.test', 'javascript:x', 3] })).toEqual(['https://a.test']);
    expect(resultLinks(null)).toEqual([]);
  });
});
