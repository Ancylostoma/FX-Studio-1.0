import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { ApprovalCard } from '../components/approval.tsx';
import ConnectorsPage from '../pages/ConnectorsPage.tsx';
import PublicationsPage from '../pages/PublicationsPage.tsx';
import type { Approval } from '../lib/types.ts';
import { mockFetch, renderWithProviders } from './utils.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const now = '2026-01-01T00:00:00Z';
const place = (type: string, id: string | null, name: string, over = {}) => ({ type, id, name, url: null, connectorId: null, ...over });
const destinations = {
  pages: [place('facebook_page', 'p1', 'Mi Negocio')],
  groups: Array.from({ length: 12 }, (_, i) => place('facebook_group', `g${i}`, `Grupo ${i}`)),
  profile: place('facebook_profile', null, 'Mi perfil'),
  telegram: [place('telegram_channel', '-1001', 'Dulces de Ana', { missing: [] }), place('telegram_channel', '-1002', 'Cerrado', { missing: ['WRITE'] })],
  errors: [],
};
const sentBy = (calls: ReturnType<typeof mockFetch>) => () => calls.filter((c) => c.method !== 'GET').map(({ method, url, body }) => [`${method} ${url}`, body]);

describe('one yes for several places', () => {
  const approval: Approval = {
    id: 'a1', status: 'pending', action: 'campaign.publish', title: 'Publicar la campaña en 3 sitios con 1 foto', targetAccount: 'Tus cuentas', destination: 'Varios', consequences: '', why: 'Te lo enseño antes de publicarlo.',
    payload: {
      form: [{ ref: 's1', name: 'Telegram: Dulces de Ana', value: 'Para el canal', max: 20 }, { ref: 's2', name: 'Grupo Ventas', value: 'Para el grupo', max: 5000 }, { ref: 's3', name: 'Tu estado de WhatsApp', value: 'Para el estado', max: 700 }],
      places: [{ ref: 's1', type: 'telegram' }, { ref: 's2', type: 'group' }, { ref: 's3', type: 'status' }],
      media: [{ id: 'f1', name: 'galletas.jpg' }],
    },
    result: null, error: null, expiresAt: null, createdAt: now, decidedAt: null, executedAt: null, connectorId: null, runId: null, missionId: 'm1', version: 4, risk: 'sensitive',
  };
  const show = (routes = {}) => {
    const sent = sentBy(mockFetch({
      '/api/media': { media: [{ id: 'f1', name: 'galletas.jpg', thumbUrl: '/api/media/f1/file?v=thumb', viewUrl: '/api/media/f1/file?v=view' }] },
      'PATCH /api/control/approvals/a1': { ...approval, version: 5 },
      'POST /api/control/approvals/a1/approve': { ok: true },
      'POST /api/control/approvals/a1/reject': { ok: true },
      ...routes,
    }));
    renderWithProviders(<ApprovalCard a={approval} facts />);
    return sent;
  };

  it('publishes what is on the screen, when nothing was touched', async () => {
    const sent = show();
    screen.getByText('Te lo enseño antes de publicarlo.');
    expect(await screen.findByAltText('galletas.jpg')).toHaveAttribute('src', '/api/media/f1/file?v=thumb');
    expect(screen.queryByText(/no volver a preguntar/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Publicar en 3 sitios' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/approvals/a1/approve', { version: 4 }]]));
  });
  it('sends the corrected text and the places that are left out, and approves that version', async () => {
    const sent = show();
    fireEvent.change(screen.getByRole('textbox', { name: 'Texto para Telegram: Dulces de Ana' }), { target: { value: 'Corregido' } });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Grupo Ventas' }));
    expect(screen.queryByRole('textbox', { name: 'Texto para Grupo Ventas' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Publicar en 2 sitios' }));
    await waitFor(() => expect(sent()).toEqual([
      ['PATCH /api/control/approvals/a1', { version: 4, fields: { s1: 'Corregido', s2: '' } }],
      ['POST /api/control/approvals/a1/approve', { version: 5 }],
    ]));
  });
  it('does not let out a text that does not fit, nor a campaign for nowhere', async () => {
    show();
    fireEvent.change(screen.getByRole('textbox', { name: 'Texto para Telegram: Dulces de Ana' }), { target: { value: 'x'.repeat(21) } });
    screen.getByText('21 de 20 letras');
    screen.getByText(/no cabe/);
    expect(screen.getByRole('button', { name: 'Publicar en 3 sitios' })).toBeDisabled();
    for (const box of screen.getAllByRole('checkbox')) await userEvent.click(box);
    expect(screen.getByRole('button', { name: 'Publicar en 0 sitios' })).toBeDisabled();
  });
  it('can say no to all of it, and tells when somebody else changed it', async () => {
    const sent = show({ 'POST /api/control/approvals/a1/approve': () => new Response(JSON.stringify({ error: 'conflict', message: 'Cambió mientras lo mirabas.' }), { status: 409 }) });
    await userEvent.click(screen.getByRole('button', { name: 'Publicar en 3 sitios' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cambió mientras lo mirabas.');
    await userEvent.click(screen.getByRole('button', { name: 'No publicar nada' }));
    await waitFor(() => expect(sent().at(-1)?.[0]).toBe('POST /api/control/approvals/a1/reject'));
  });
});

describe('a new campaign', () => {
  const show = () => {
    const sent = sentBy(mockFetch({ '/api/publications': [], '/api/approvals': [], '/api/destinations': destinations, 'POST /api/control/campaigns': { id: 'm9' } }));
    renderWithProviders(
      <Routes>
        <Route path="/publications" element={<PublicationsPage />} />
        <Route path="/control/:id" element={<p>El encargo</p>} />
      </Routes>,
      { route: '/publications?campaign=' },
    );
    return sent;
  };
  it('takes the words and the places, and goes to where the texts will be shown', async () => {
    const sent = show();
    await userEvent.type(screen.getByRole('textbox', { name: 'Qué quieres anunciar' }), 'Galletas a 50 pesos');
    const write = screen.getByRole('button', { name: 'Escribir los textos' });
    expect(write).toBeDisabled();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Dulces de Ana' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mi estado de WhatsApp' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Grupo 3' }));
    expect(screen.getByRole('checkbox', { name: /Cerrado/ })).toBeDisabled();
    await userEvent.click(write);
    await screen.findByText('El encargo');
    expect(sent()).toEqual([['POST /api/control/campaigns', { about: 'Galletas a 50 pesos', photos: [], places: [{ type: 'telegram_channel', id: '-1001' }, { type: 'whatsapp_status' }, { type: 'facebook_group', id: 'g3' }], key: expect.any(String) }]]);
  });
  it('stops at ten places, and says what many groups in a row can cost', async () => {
    show();
    await screen.findByRole('checkbox', { name: 'Grupo 0' });
    for (let i = 0; i < 10; i++) await userEvent.click(screen.getByRole('checkbox', { name: `Grupo ${i}` }));
    screen.getByText('10 de 10');
    screen.getByText(/Facebook puede limitar tu cuenta/);
    expect(screen.getByRole('checkbox', { name: 'Grupo 11' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Grupo 1' })).toBeEnabled();
  });
});

describe('Telegram, in Conexiones', () => {
  const KEY = `987654321:AAH${'fake'.repeat(9)}`;
  const entry = { type: 'telegram', name: 'Telegram', description: 'Con un bot tuyo', authModes: ['token'], maturity: 'implemented', requirements: [], limitations: [], oauthReady: false };
  const bot = (chats: object[]) => ({ id: 'c1', type: 'telegram', name: 'Telegram', label: 'Mi bot', status: 'connected', mode: 'token', config: { bot: { username: 'juanita_bot' }, chats }, permissions: { read: true, draft: true, action: true, ai: true }, hasCredentials: true, lastCheckedAt: null, lastSuccessAt: now, lastError: null, maturity: 'operational' });
  const rule = { on: false, perDay: 5, expiresAt: null, usedToday: 0, maxPerDay: 20, chats: 1 };

  it('takes only the key out of the message that they paste', async () => {
    const sent = sentBy(mockFetch({ '/api/connectors/catalog': [entry], '/api/connectors': [], 'POST /api/connectors': bot([]) }));
    renderWithProviders(<ConnectorsPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Conectar' }));
    const dialog = await screen.findByRole('dialog');
    within(dialog).getByText(/busca @BotFather/);
    await userEvent.click(within(dialog).getByLabelText('Mensaje o clave de @BotFather'));
    await userEvent.paste(`Use this token to access the HTTP API:\n${KEY}\nKeep your token secure`);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Conectar' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/connectors', { type: 'telegram', label: 'Telegram', mode: 'token', config: {}, credentials: { token: KEY } }]]));
  });
  it('guides to the channel, finds it, and then offers not to ask each time', async () => {
    let c = bot([]);
    let r = { ...rule, chats: 0 };
    const sent = sentBy(mockFetch({
      '/api/connectors/catalog': [entry],
      '/api/connectors': () => [c],
      '/api/control': () => ({ telegram: r }),
      'POST /api/connectors/c1/telegram/find': () => {
        r = rule;
        return (c = bot([{ id: '-1001', title: 'Dulces de Ana', kind: 'channel', username: 'dulcesdeana', can: true }, { id: '-1002', title: 'Cerrado', kind: 'channel', username: null, can: false }]));
      },
      'PUT /api/control/telegram': () => (r = { ...rule, on: true }),
      'DELETE /api/connectors/c1/telegram/chats/-1002': () => (c = bot([])),
    }));
    renderWithProviders(<ConnectorsPage />);
    await screen.findByText(/Añadir administrador/);
    expect(screen.queryByText('Publicar sin preguntarme')).toBeNull();
    expect(screen.queryByText('Leer')).toBeNull(); // a bot does not read their chats
    await userEvent.click(screen.getByRole('button', { name: 'Buscar mis canales' }));
    await screen.findByText('Dulces de Ana');
    screen.getByText(/Tu bot está, pero no puede escribir/);
    await userEvent.click(await screen.findByRole('button', { name: 'Activar (30 días)' }));
    await screen.findByText('Activado');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Cerrado de Juanita' }));
    await waitFor(() => expect(sent()).toEqual([
      ['POST /api/connectors/c1/telegram/find', {}],
      ['PUT /api/control/telegram', { perDay: 5, days: 30 }],
      ['DELETE /api/connectors/c1/telegram/chats/-1002', {}],
    ]));
  });
});
