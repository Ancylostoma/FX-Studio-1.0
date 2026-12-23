import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { Markdown } from '../components/ui.tsx';
import { ProvenanceText } from '../components/common.tsx';
import { StopButton } from '../components/StopButton.tsx';
import { mockFetch, renderWithProviders } from './utils.tsx';
import ApprovalPage from '../pages/ApprovalPage.tsx';
import { AuthPage } from '../pages/AuthPage.tsx';
import { SessionProvider } from '../lib/session.tsx';

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'marla_csrf=csrf-token-1';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Markdown renderer', () => {
  it('never renders raw HTML from model output', () => {
    const { container } = renderWithProviders(<Markdown text={'**hola** <img src=x onerror=alert(1)> <script>alert(1)</script> [link](javascript:alert(1))'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('a')).toBeNull(); // only http(s) links become anchors
    expect(container.querySelector('strong')?.textContent).toBe('hola');
    expect(container.textContent).toContain('<script>');
  });
  it('renders only http(s) links, opened safely', () => {
    const { container } = renderWithProviders(<Markdown text={'ver [docs](https://example.com/a)'} />);
    const a = container.querySelector('a')!;
    expect(a.getAttribute('href')).toBe('https://example.com/a');
    expect(a.getAttribute('rel')).toContain('noopener');
  });
});

describe('ProvenanceText', () => {
  it('shows a badge where each provenance block starts', () => {
    renderWithProviders(<ProvenanceText text={'[Verificado] Entrega el viernes. [Sugerencia] Empieza hoy.'} />);
    expect(screen.getByText('Verificado')).toBeInTheDocument();
    expect(screen.getByText('Sugerencia')).toBeInTheDocument();
    expect(screen.queryByText('[Verificado]')).toBeNull();
  });
});

describe('Emergency STOP button', () => {
  it('asks for confirmation and calls the stop endpoint with the CSRF header', async () => {
    const calls = mockFetch({ '/api/automation': { stopped: false, stoppedAt: null }, 'POST /api/automation/stop': { ok: true } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderWithProviders(<StopButton />);
    const btn = await screen.findByRole('button', { name: /PARAR TODO/i });
    await userEvent.click(btn);
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.url === '/api/automation/stop')).toBe(true));
    const stop = calls.find((c) => c.url === '/api/automation/stop')!;
    expect(stop.headers['x-marla-csrf']).toBe('csrf-token-1');
  });
  it('does nothing when the confirmation is cancelled', async () => {
    const calls = mockFetch({ '/api/automation': { stopped: false, stoppedAt: null } });
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderWithProviders(<StopButton />);
    await userEvent.click(await screen.findByRole('button', { name: /PARAR TODO/i }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
  it('offers resume while stopped', async () => {
    mockFetch({ '/api/automation': { stopped: true, stoppedAt: new Date().toISOString() } });
    renderWithProviders(<StopButton />);
    expect(await screen.findByRole('button', { name: /Reanudar/i })).toBeInTheDocument();
  });
});

describe('Approval screen', () => {
  const approval = {
    id: 'a1',
    status: 'pending',
    action: 'facebook_page.publish',
    title: 'Publicar en Mi Página',
    targetAccount: 'Páginas de Ana',
    destination: 'Página de Facebook: Mi Página',
    consequences: 'El texto se publicará de forma pública.',
    payload: { pageId: '1', message: 'Hola comunidad' },
    result: null,
    error: null,
    expiresAt: null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
    executedAt: null,
    connectorId: 'c1',
    runId: null,
  };
  it('shows the exact content, destination, consequences and the one-time notice', async () => {
    mockFetch({ '/api/approvals/a1': approval });
    renderWithProviders(
      <Routes>
        <Route path="/approvals/:id" element={<ApprovalPage />} />
      </Routes>,
      { route: '/approvals/a1' },
    );
    expect(await screen.findByText('Hola comunidad')).toBeInTheDocument();
    expect(screen.getByText('Página de Facebook: Mi Página')).toBeInTheDocument();
    expect(screen.getByText(/se publicará de forma pública/)).toBeInTheDocument();
    expect(screen.getByText(/solo para esta acción, una vez/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprobar y ejecutar' })).toBeEnabled();
  });
  it('approve calls the endpoint once; no buttons when not pending', async () => {
    let status = 'pending';
    const calls = mockFetch({
      '/api/approvals/a1': () => ({ ...approval, status }),
      'POST /api/control/approvals/a1/approve': () => {
        status = 'executed';
        return { ...approval, status };
      },
    });
    renderWithProviders(
      <Routes>
        <Route path="/approvals/:id" element={<ApprovalPage />} />
      </Routes>,
      { route: '/approvals/a1' },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Aprobar y ejecutar' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Aprobar y ejecutar' })).toBeNull());
    expect(calls.filter((c) => c.url.endsWith('/approve'))).toHaveLength(1);
  });
});

describe('Auth screen', () => {
  it('first run shows the owner registration form and registers with the web client', async () => {
    const calls = mockFetch({
      '/api/auth/me': new Response(JSON.stringify({ error: 'unauthorized', message: 'x' }), { status: 401 }),
      '/api/auth/status': { hasUsers: false, registrationOpen: true },
      'POST /api/auth/register': { user: { id: 'u1', email: 'a@b.co', name: 'Ana', locale: 'es', timezone: 'UTC' } },
    });
    renderWithProviders(
      <SessionProvider>
        <AuthPage />
      </SessionProvider>,
    );
    expect(await screen.findByText(/Primera vez/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Tu nombre'), 'Ana');
    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Contraseña'), 'contraseña-larga-1');
    await userEvent.click(screen.getByRole('button', { name: /Crear la cuenta/i }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/auth/register')).toBe(true));
    const reg = calls.find((c) => c.url === '/api/auth/register')!;
    expect(reg.body).toMatchObject({ email: 'a@b.co', name: 'Ana', client: 'web' });
  });
  it('shows "registration closed" when the server does not accept new accounts', async () => {
    mockFetch({
      '/api/auth/me': new Response(JSON.stringify({ error: 'unauthorized', message: 'x' }), { status: 401 }),
      '/api/auth/status': { hasUsers: true, registrationOpen: false },
    });
    renderWithProviders(
      <SessionProvider>
        <AuthPage />
      </SessionProvider>,
    );
    expect(await screen.findByRole('button', { name: /Iniciar sesión/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Crear la cuenta/i })).toBeNull();
  });
});
