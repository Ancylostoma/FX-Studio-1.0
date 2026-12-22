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
  id: 'a1', status: 'ready', error: null, details: 'Bicicleta\nPrecio: 120 USD', title: 'Bicicleta de montaña', description: 'Frenos nuevos', category: 'Bicicletas', facebookText: '🚲 Vendo bicicleta',
  revolicoAt: null, facebookAt: null, createdAt: '2026-12-22', updatedAt: '2026-12-22', checks: { notGiven: [], similarTo: null }, ...over,
});

describe('ads page', () => {
  it('writes an ad, copies the text and records that the person published it', async () => {
    let ads: object[] = [];
    let reads = 0;
    const calls = mockFetch({
      '/api/ads': () => {
        if (ads.length && ++reads === 2) ads = [ad({ checks: { notGiven: ['200'], similarTo: 'Otra bicicleta' } })];
        return ads;
      },
      'POST /api/ads': () => {
        ads = [ad({ status: 'writing', title: '', description: '', facebookText: '' })];
        return ads[0];
      },
      'POST /api/ads/a1/published': () => {
        ads = [ad({ revolicoAt: '2026-12-22', updatedAt: '2026-12-23' })];
        return ads[0];
      },
      '/api/facebook/groups': [
        { id: 'g1', name: 'Ventas Playa', url: 'https://www.facebook.com/groups/ventas', membership: 'member' },
        { id: 'g2', name: 'Aún no entré', url: 'https://www.facebook.com/groups/otro', membership: 'requested' },
      ],
      '/api/connectors': [],
    });
    const user = userEvent.setup();
    renderWithProviders(<AdsPage />);
    expect(screen.getByText(/Juanita escribe, revisa y prepara; tú publicas/)).toBeTruthy();
    await user.type(screen.getByLabelText('¿Qué vendes u ofreces?'), 'Bicicleta');
    await user.type(screen.getByLabelText('Precio'), '120 USD');
    await user.click(screen.getByRole('button', { name: 'Escribir el anuncio' }));

    expect(await screen.findByText(/Escribiendo el anuncio…/)).toBeTruthy();
    const revolico = await screen.findByRole('region', { name: 'Revolico' }, { timeout: 5000 });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ what: 'Bicicleta', price: '120 USD', place: '', contact: '' });
    expect(screen.getByText('200')).toBeTruthy();
    expect(screen.getByText('Otra bicicleta')).toBeTruthy();
    await user.click(within(revolico).getByRole('button', { name: 'Copiar descripción' }));
    expect(await navigator.clipboard.readText()).toBe('Frenos nuevos');
    expect(within(revolico).getByRole('link', { name: /Abrir Revolico/ }).getAttribute('href')).toBe('https://www.revolico.com/');
    expect(screen.queryByText('Aún no entré')).toBeNull();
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

  it('says why an ad failed and tries again', async () => {
    const calls = mockFetch({ '/api/ads': [ad({ status: 'failed', error: 'Comprueba que Ollama está abierto', title: '' })], '/api/facebook/groups': [], '/api/connectors': [], 'POST /api/ads/a1/retry': { ok: true } });
    renderWithProviders(<AdsPage />, { route: '/ads?tab=mine' });
    expect(await screen.findByText('Comprueba que Ollama está abierto')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/retry'))).toBe(true));
  });

  it('hands the ad to the Chrome extension, with the price and the contact apart', async () => {
    mockFetch({ '/api/ads': [ad({ details: 'Bicicleta\nPrecio: 120 USD\nContacto: 5 555 1234' })], '/api/facebook/groups': [], '/api/connectors': [] });
    const first = renderWithProviders(<AdsPage />, { route: '/ads?tab=mine&message=%C2%BFSigue%20disponible%3F' });
    expect(await screen.findByText('¿Quieres que Juanita rellene el formulario por ti?')).toBeTruthy();
    expect((screen.getByRole('textbox', { name: 'Responder a un comprador' }) as HTMLTextAreaElement).value).toBe('¿Sigue disponible?');
    first.unmount();

    document.documentElement.dataset.marlaExtension = '1.0.0';
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => undefined);
    renderWithProviders(<AdsPage />, { route: '/ads?tab=mine' });
    await userEvent.click(await screen.findByRole('button', { name: 'Rellenar en Revolico' }));
    expect(post.mock.calls[0]![0]).toEqual({ type: 'marla:ad', ad: { title: 'Bicicleta de montaña', description: 'Frenos nuevos', category: 'Bicicletas', price: '120 USD', contact: '5 555 1234' } });
    delete document.documentElement.dataset.marlaExtension;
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
