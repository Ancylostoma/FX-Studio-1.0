import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdsPage from '../pages/AdsPage.tsx';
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

const ad = (over: object = {}) => ({
  id: 'a1', details: 'Bicicleta\nPrecio: 120 USD', title: 'Bicicleta de montaña', description: 'Frenos nuevos', category: 'Bicicletas', facebookText: '🚲 Vendo bicicleta',
  revolicoAt: null, facebookAt: null, createdAt: '2026-12-22', updatedAt: '2026-12-22', checks: { unknownNumbers: [], similarTo: null }, ...over,
});

describe('ads page', () => {
  it('writes an ad, copies the text and records that the person published it', async () => {
    let ads: object[] = [];
    const calls = mockFetch({
      '/api/ads': () => ads,
      'POST /api/ads': () => {
        ads = [ad({ checks: { unknownNumbers: ['200'], similarTo: 'Otra bicicleta' } })];
        return ads[0];
      },
      'POST /api/ads/a1/published': () => {
        ads = [ad({ revolicoAt: '2026-12-22', updatedAt: '2026-12-23' })];
        return ads[0];
      },
      '/api/facebook/groups': [{ id: 'g1', name: 'Ventas Playa', url: 'https://www.facebook.com/groups/ventas' }],
      '/api/connectors': [],
    });
    const user = userEvent.setup();
    renderWithProviders(<AdsPage />);
    expect(screen.getByText(/Marla escribe, revisa y prepara; tú publicas/)).toBeTruthy();
    await user.type(screen.getByLabelText('¿Qué vendes u ofreces?'), 'Bicicleta');
    await user.type(screen.getByLabelText('Precio'), '120 USD');
    await user.click(screen.getByRole('button', { name: 'Escribir el anuncio' }));

    const revolico = await screen.findByRole('region', { name: 'Revolico' });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ what: 'Bicicleta', price: '120 USD', place: '', contact: '' });
    expect(screen.getByText('200')).toBeTruthy();
    expect(screen.getByText('Otra bicicleta')).toBeTruthy();
    await user.click(within(revolico).getByRole('button', { name: 'Copiar descripción' }));
    expect(await navigator.clipboard.readText()).toBe('Frenos nuevos');
    expect(within(revolico).getByRole('link', { name: /Abrir Revolico/ }).getAttribute('href')).toBe('https://www.revolico.com/');
    expect((await screen.findByRole('link', { name: /Ventas Playa/ })).getAttribute('href')).toBe('https://www.facebook.com/groups/ventas');

    await user.click(screen.getByLabelText('Ya lo publiqué en Revolico'));
    await waitFor(() => expect((screen.getByLabelText('Ya lo publiqué en Revolico') as HTMLInputElement).checked).toBe(true));
    expect(calls.find((c) => c.url.endsWith('/published'))!.body).toEqual({ site: 'revolico', published: true });
  });

  it('asks Canva through the assistant only when Canva is connected', async () => {
    let connectors: object[] = [];
    const calls = mockFetch({
      '/api/ads': [ad()],
      '/api/facebook/groups': [],
      '/api/connectors': () => connectors,
      'POST /api/conversations': { id: 'c9' },
      'POST /api/conversations/c9/messages': { runId: 'r1' },
    });
    const first = renderWithProviders(<AdsPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Mis anuncios' }));
    expect((await screen.findByRole('link', { name: /Conecta Canva/ })).getAttribute('href')).toContain('/connectors');
    first.unmount();

    connectors = [{ id: 'k1', preset: 'canva', status: 'connected' }];
    renderWithProviders(<AdsPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Mis anuncios' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir un cartel a Canva' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/c9/messages'))).toBe(true));
    expect(String((calls.find((c) => c.url.endsWith('/c9/messages'))!.body as { content: string }).content)).toContain('Precio: 120 USD');
  });

  it('shows the risk level of a pasted ad with its limits', async () => {
    mockFetch({ 'POST /api/ads/review': { level: 'danger', summary: 'Pide dinero antes.', signals: ['Pago por adelantado'], questions: ['¿Puedo verlo?'] } });
    renderWithProviders(<AdsPage />);
    await userEvent.click(screen.getByRole('tab', { name: 'Revisar un anuncio ajeno' }));
    await userEvent.type(screen.getByLabelText('Pega el anuncio que quieres revisar'), 'iPhone, paga antes');
    await userEvent.click(screen.getByRole('button', { name: 'Revisar' }));
    expect(await screen.findByText('Riesgo alto: no pagues por adelantado')).toBeTruthy();
    expect(screen.getByText('¿Puedo verlo?')).toBeTruthy();
    expect(screen.getByText(/solo ve el texto que pegaste/)).toBeTruthy();
  });
});
