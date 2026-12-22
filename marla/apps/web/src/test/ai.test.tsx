import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AiPage from '../pages/AiPage.tsx';
import FacebookPage from '../pages/FacebookPage.tsx';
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

const status = (budget: object = {}) => ({
  month: '2026-12',
  budget: { monthly: 10, warn: 7, critical: 9, stop: 9.5, spent: 7.2, reserved: 0.1, available: 2.2, blockedReason: null, blockedAt: null, ...budget },
  estimate: { perConversation: 0.02, remaining: 110, basedOn: 12 },
  strategy: 'balanced',
  routes: { standard: [{ provider: 'Claude', model: 'claude-sonnet-5-6', paid: true }, { provider: 'PC', model: 'qwen3.5', paid: false }], light: [{ provider: 'Claude', model: 'claude-haiku-5-5', paid: true }] },
  byModel: [{ provider: 'anthropic', model: 'claude-haiku-5-5', requests: 4, cost: 0.0006, inputTokens: 1000, cachedTokens: 0, outputTokens: 1000 }],
  byPurpose: [{ purpose: 'anuncio', requests: 4, cost: 0.0006 }],
  history: [{ month: '2026-12', requests: 4, cost: 0.0006 }],
  providers: [{ id: 'p1', kind: 'ollama', label: 'Mi PC', model: 'qwen3.5', lastTestAt: null, lastTestOk: true, lastTestError: null }],
  ollama: { configured: true, online: false },
  prices: { version: '2026-12-22', source: 'https://platform.claude.com/docs/en/about-claude/pricing' },
});
const system = { latest: null, worker: { expected: true, ok: false, at: null }, backup: { ok: true, offsite: false, at: '2026-12-22T10:00:00Z' }, restoreTest: null, jobs: { failed24h: 0, waitingBudget: 2 } };

describe('AI center', () => {
  it('tells what was spent and what is left, without claiming that the computer is on', async () => {
    mockFetch({ '/api/ai': status(), '/api/system': system });
    renderWithProviders(<AiPage />);
    const meter = await screen.findByRole('meter', { name: 'Presupuesto del mes' });
    expect(meter.getAttribute('aria-valuetext')).toBe('7,20 USD de 10,00 USD');
    expect(screen.getByText('Has pasado el primer aviso.')).toBeTruthy();
    expect(screen.getByText('≈ 110')).toBeTruthy();
    expect(screen.getAllByText('0,0006 USD').length).toBeGreaterThan(1);
    // The last test went well, but it does not answer now.
    expect(screen.getByText(/no responde: el ordenador o Ollama están apagados/)).toBeTruthy();
    expect(screen.getByText(/Claude no está conectado/)).toBeTruthy();
    expect(await screen.findByText('Las tareas en segundo plano están paradas')).toBeTruthy();
    expect(screen.getByText(/guardada solo en este servidor/)).toBeTruthy();
    expect(screen.getByText('Revisiones que esperan presupuesto: 2')).toBeTruthy();
  });

  it('changes the limits only after confirming the amount', async () => {
    const calls = mockFetch({ '/api/ai': status(), '/api/system': system, 'PUT /api/ai/budget': { ok: true }, 'PUT /api/ai/strategy': { ok: true } });
    const user = userEvent.setup();
    renderWithProviders(<AiPage />);
    await user.click(await screen.findByRole('radio', { name: /Económico/ }));
    await waitFor(() => expect(calls.find((c) => c.url === '/api/ai/strategy')?.body).toEqual({ strategy: 'economy' }));

    await user.click(screen.getByRole('button', { name: 'Cambiar límites' }));
    const dialog = within(screen.getByRole('dialog'));
    const save = dialog.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const stop = dialog.getByLabelText('Parada (USD)');
    await user.clear(stop);
    await user.type(stop, '11');
    expect(dialog.getByText(/Deben ir de menor a mayor/)).toBeTruthy();
    await user.clear(stop);
    await user.type(stop, '9.8');
    await user.click(dialog.getByRole('checkbox', { name: 'Confirmo que Juanita puede gastar hasta 9,80 USD al mes' }));
    await user.click(save);
    await waitFor(() => expect(calls.find((c) => c.url === '/api/ai/budget')?.body).toEqual({ monthly: 10, warn: 7, critical: 9, stop: 9.8, confirm: true }));
  });

  it('offers to try again when the paid AI is on hold', async () => {
    const calls = mockFetch({ '/api/ai': status({ blockedReason: 'La cuenta no tiene saldo.' }), '/api/system': system, 'POST /api/ai/unblock': { ok: true } });
    const user = userEvent.setup();
    renderWithProviders(<AiPage />);
    expect(await screen.findByText('La cuenta no tiene saldo.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Volver a intentarlo' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/ai/unblock')).toBe(true));
  });
});

describe('joining a Facebook group', () => {
  it('opens the search, writes the answers and leaves the joining to the person', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const cap = { status: 'available', reason: '' };
    const group = { id: 'g1', name: 'Ventas Playa', url: 'https://www.facebook.com/groups/ventas', mode: 'assisted', membership: 'to_join', notes: null, monitor: true, lastReviewAt: null, stats: { total: 0, openQuestions: 0, urgent: 0 }, capabilities: { official: { status: 'not_supported', reason: '' }, assisted: cap, import: cap } };
    const calls = mockFetch({
      '/api/facebook/groups': () => [group],
      '/api/facebook/groups/g1/items': [],
      '/api/connectors': [],
      'POST /api/facebook/groups/g1/join-answers': { answers: [{ question: '¿Dónde vives?', answer: 'Vivo en Playa.' }] },
      'PATCH /api/facebook/groups/g1': () => {
        group.membership = 'member';
        return { ok: true };
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<FacebookPage />);
    await user.type(screen.getByLabelText('Tema o zona'), 'ventas Playa');
    await user.click(screen.getByRole('button', { name: 'Buscar en Facebook' }));
    expect(open.mock.calls[0]![0]).toBe('https://www.facebook.com/search/groups/?q=ventas%20Playa');

    expect(await screen.findByText(/Eso lo haces tú/)).toBeTruthy();
    await user.type(screen.getByLabelText('Preguntas del grupo'), '¿Dónde vives?');
    await user.type(screen.getByLabelText('Qué debe saber Juanita de ti'), 'Playa');
    await user.click(screen.getByRole('button', { name: 'Preparar respuestas' }));
    expect(await screen.findByText('Vivo en Playa.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copiar respuesta' }));
    expect(await navigator.clipboard.readText()).toBe('Vivo en Playa.');

    await user.click(screen.getByRole('button', { name: 'Ya soy miembro' }));
    await waitFor(() => expect(screen.queryByText(/Eso lo haces tú/)).toBeNull());
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ membership: 'member' });
  });
});
