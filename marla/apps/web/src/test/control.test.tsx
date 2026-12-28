import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import ControlPage from '../pages/ControlPage.tsx';
import type { Approval, ControlOverview, FacebookAuto, Mission, MissionStep, WhatsappAccess } from '../lib/types.ts';
import { mockFetch, renderWithProviders } from './utils.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const now = '2026-01-01T00:00:00Z';
const step = (id: string, over: Partial<MissionStep> = {}): MissionStep => ({ id, kind: 'browse', title: `Paso ${id}`, level: 'read', status: 'created', input: { site: 'tienda.com', url: 'https://tienda.com/' }, output: null, verified: null, error: null, manual: null, ...over });
const mission = (over: Partial<Mission> = {}): Mission => ({
  id: 'm1', title: 'Lavadoras', goal: 'Busca lavadoras', understanding: 'Quieres una lista.', unsupported: [], status: 'waiting_approval', waitReason: 'plan', waitDetail: null, error: null, result: null, items: [],
  approvedAt: null, createdAt: now, finishedAt: null, cost: { usd: 0.0012, requests: 1 }, steps: [step('a'), step('b')], ...over,
});
const approval: Approval = {
  id: 'a1', status: 'pending', action: 'browser.press', title: 'Pulsar «Enviar»', targetAccount: 'Ana', destination: 'https://tienda.com/contacto', consequences: 'Se envía el formulario.', payload: { button: 'Enviar', form: [{ ref: 'e1', name: 'Mensaje', value: 'Hola' }] },
  result: null, error: null, expiresAt: null, createdAt: now, decidedAt: null, executedAt: null, connectorId: null, runId: null, missionId: 'm1', version: 1, risk: 'execute', supported: false, verifiable: false, why: 'Para preguntar el precio', permissions: ['tienda.com'],
};
const wa = (over: Partial<WhatsappAccess> = {}): WhatsappAccess => ({ until: null, writes: false, perDay: 10, usedToday: 0, maxPerDay: 30, statuses: false, statusesToday: 0, maxStatuses: 3, inChrome: true, ...over });
const overview = (over: Partial<ControlOverview> = {}): ControlOverview => ({
  stopped: false, missions: [], approvals: [], devices: [], sites: [], authorizations: [], whatsapp: wa(), suggestions: [], mutedSuggestions: [], browser: [], schedules: [], budget: { spentUsd: 0.5, limitUsd: 9.5 }, ...over,
});
const auto = (over: Partial<FacebookAuto> = {}): FacebookAuto => ({ on: false, perDay: 5, places: ['groups', 'profile', 'pages'], expiresAt: null, usedToday: 0, maxPerDay: 20, groups: 0, messagesUntil: null, ...over });
const show = (over: Partial<ControlOverview>, routes: Record<string, unknown> = {}, tab = '') => {
  const calls = mockFetch({ '/api/control': overview(over), '/api/control/facebook-auto': auto(), ...routes });
  renderWithProviders(
    <Routes>
      <Route path="/control" element={<ControlPage />} />
      <Route path="/tasks" element={<p>Las tareas</p>} />
    </Routes>,
    { route: `/control${tab && `?tab=${tab}`}` },
  );
  return () => calls.filter((c) => c.method !== 'GET').map(({ method, url, body }) => [`${method} ${url}`, body]);
};

describe('control center', () => {
  it('shows the plan, lets take steps out, and starts only the rest', async () => {
    const sent = show({ missions: [mission({ unsupported: [{ what: 'Unirse al grupo', why: 'Meta no lo permite.', instead: 'Lo pulsas tú.' }] })] }, { 'POST /api/control/missions/m1/start': { ok: true } });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    within(card).getByText('Unirse al grupo');
    await userEvent.click(within(card).getByRole('checkbox', { name: /Paso b/ }));
    await userEvent.click(within(card).getByRole('button', { name: 'Empezar' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/missions/m1/start', { skip: ['b'] }]]));
  });

  it('says what it leaves out while it works, and on Facebook offers the permission that is given once', async () => {
    const waiting = mission({ status: 'waiting_authorization', waitReason: 'site', waitDetail: 'Necesito permiso en facebook.com', approvedAt: new Date().toISOString(), unsupported: [{ what: 'Comentar', why: 'No lo hago.', instead: 'Te escribo la respuesta.' }] });
    waiting.steps = [{ ...waiting.steps[0]!, status: 'waiting_authorization', level: 'read', input: { site: 'facebook.com' } }];
    const sent = show({ missions: [waiting] }, { 'POST /api/control/sites': { ok: true } });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    within(card).getByText('Comentar');
    within(card).getByText(/Actívalo una vez y sigo sola/);
    within(card).getByRole('button', { name: 'Activar «Facebook automático»' });
    await userEvent.click(within(card).getByRole('button', { name: 'Solo leer' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/sites', { site: 'facebook.com', level: 'read' }]]));
  });

  it('Messenger has its own permission: it says where the messages go before asking for it', async () => {
    const waiting = mission({ status: 'waiting_authorization', waitReason: 'site', waitDetail: 'Necesito tu permiso para leer tus mensajes de Messenger.', approvedAt: now });
    waiting.steps = [{ ...waiting.steps[0]!, status: 'waiting_authorization', level: 'read', input: { site: 'facebook.com', messages: true } }];
    const sent = show({ missions: [waiting] }, { 'PUT /api/control/messenger': auto() });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    within(card).getByText(/se envía a la IA que tienes elegida/);
    within(card).getByText(/puede ver «Visto»/);
    expect(within(card).queryByRole('button', { name: /Facebook automático|Solo leer/ })).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'Dejar que los lea (30 días)' }));
    await waitFor(() => expect(sent()).toEqual([['PUT /api/control/messenger', { days: 30 }]]));
  });

  it('Messenger is off until it is turned on, whatever «Facebook automático» says, and it can be taken away', async () => {
    let state = auto({ on: true, expiresAt: now });
    const sent = show({}, {
      '/api/control/facebook-auto': () => state,
      'PUT /api/control/messenger': () => (state = auto({ on: true, expiresAt: now, messagesUntil: now })),
      'DELETE /api/control/messenger': () => (state = auto({ on: true, expiresAt: now })),
    }, 'perms');
    const title = await screen.findByText('Leer mis mensajes de Messenger');
    const card = within(title.closest('details')!);
    await waitFor(() => card.getByText('Apagado'));
    await userEvent.click(title);
    await userEvent.click(card.getByRole('button', { name: 'Dejar que los lea (30 días)' }));
    await card.findByText('Activado');
    await userEvent.click(card.getByRole('button', { name: 'Quitar permiso' }));
    await card.findByText('Apagado');
    expect(sent()).toEqual([['PUT /api/control/messenger', { days: 30 }], ['DELETE /api/control/messenger', {}]]);
  });

  it('WhatsApp says first that the number can be blocked, and lets the person choose only reading', async () => {
    const waiting = mission({ status: 'waiting_authorization', waitReason: 'site', waitDetail: 'Necesito tu permiso para entrar en tu WhatsApp Web.', approvedAt: now });
    waiting.steps = [{ ...waiting.steps[0]!, kind: 'read_whatsapp', status: 'waiting_authorization', level: 'read', input: { site: 'web.whatsapp.com' } }];
    const sent = show({ missions: [waiting] }, { 'PUT /api/control/whatsapp': wa() });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    await within(card).findByText(/puede bloquear tu número/);
    within(card).getByText(/se envía a la IA que tienes elegida/);
    expect(within(card).queryByRole('button', { name: /^Permitir/ })).toBeNull(); // it is not one more website
    await userEvent.click(within(card).getByRole('button', { name: 'Solo leer' }));
    await userEvent.click(within(card).getByRole('button', { name: 'Leer y escribir lo que yo ordene (30 días)' }));
    await waitFor(() => expect(sent()).toEqual([['PUT /api/control/whatsapp', { write: false, statuses: false, days: 30 }], ['PUT /api/control/whatsapp', { write: true, statuses: true, days: 30 }]]));
  });

  it('when only Chrome is missing, it says where that is given instead of asking for the same again', async () => {
    const waiting = mission({ status: 'waiting_authorization', waitReason: 'site', waitDetail: 'Chrome todavía no deja a Juanita entrar en web.whatsapp.com. Pulsa «Dar permiso» en el panel de la extensión.', approvedAt: now });
    waiting.steps = [{ ...waiting.steps[0]!, kind: 'send_whatsapp', status: 'waiting_authorization', level: 'execute', input: { site: 'web.whatsapp.com' } }];
    show({ missions: [waiting], whatsapp: wa({ until: now, inChrome: false }) });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    within(card).getByText(/en el panel de la extensión/);
    expect(within(card).queryByRole('button', { name: /Leer|Solo leer/ })).toBeNull();
  });

  it('WhatsApp in the permissions: the limit a day, and taking it away', async () => {
    const sent = show({ whatsapp: wa({ until: now, writes: true, usedToday: 3 }) }, { 'PUT /api/control/whatsapp': wa(), 'DELETE /api/control/whatsapp': wa() }, 'perms');
    const title = await screen.findByText('WhatsApp');
    const card = within(title.closest('details')!);
    card.getByText('Hoy 3 de 10 mensajes');
    await userEvent.click(title);
    await userEvent.clear(card.getByLabelText('Mensajes al día (hasta 30)'));
    await userEvent.type(card.getByLabelText('Mensajes al día (hasta 30)'), '20');
    await userEvent.click(card.getByRole('button', { name: 'Guardar' }));
    await userEvent.click(card.getByRole('button', { name: 'Quitar permiso' }));
    await waitFor(() => expect(sent()).toEqual([['PUT /api/control/whatsapp', { write: true, statuses: false, perDay: 20, days: 30 }], ['DELETE /api/control/whatsapp', {}]]));
  });

  it('who allowed writing before there were statuses is told, and allows them with their own button', async () => {
    const sent = show({ whatsapp: wa({ until: now, writes: true, perDay: 7 }) }, { 'PUT /api/control/whatsapp': wa() }, 'perms');
    const title = await screen.findByText('WhatsApp');
    const card = within(title.closest('details')!);
    await userEvent.click(title);
    card.getByText(/cada uno espera tu visto bueno/);
    await userEvent.click(card.getByRole('button', { name: 'Dejar que suba mis estados' }));
    await waitFor(() => expect(sent()).toEqual([['PUT /api/control/whatsapp', { write: true, statuses: true, perDay: 7, days: 30 }]]));
  });

  it('with the statuses allowed, it says how many of the day are used', async () => {
    show({ whatsapp: wa({ until: now, writes: true, statuses: true, statusesToday: 2 }) }, {}, 'perms');
    const title = await screen.findByText('WhatsApp');
    await userEvent.click(title);
    const card = within(title.closest('details')!);
    card.getByText(/Hoy van 2 de 3/);
    expect(card.queryByRole('button', { name: /estados/ })).toBeNull();
  });

  it('asks which chat, and a message cannot go to all of them', async () => {
    const asking = mission({ waitReason: 'choose', waitDetail: 'En tu WhatsApp hay 2 chats con «Ana»', approvedAt: now, steps: [step('a', { kind: 'send_whatsapp', status: 'waiting_approval', input: { site: 'web.whatsapp.com' }, options: [{ id: 'w1', name: 'Ana Trabajo' }, { id: 'w2', name: 'Ana Vecina' }] })] });
    const sent = show({ missions: [asking] }, { 'POST /api/control/missions/m1/steps/a/choose': { ok: true } });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    expect(within(card).queryByRole('button', { name: 'En todos' })).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'Ana Vecina' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/missions/m1/steps/a/choose', { groups: ['w2'] }]]));
  });

  it('asks in which group when the order fits several, and sends the one that is chosen', async () => {
    const asking = mission({ waitReason: 'choose', waitDetail: '¿En cuál publico? Tienes 2 grupos con «Pokemon» en el nombre', approvedAt: now, steps: [step('a', { kind: 'choose_group', status: 'waiting_approval', input: {}, options: [{ id: 'g1', name: 'Pokémon Cuba' }, { id: 'g2', name: 'Pokémon Latinoamérica' }] })] });
    const sent = show({ missions: [asking] }, { 'POST /api/control/missions/m1/steps/a/choose': { ok: true } });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    within(card).getByText(/¿En cuál publico\?/);
    await userEvent.click(within(card).getByRole('button', { name: 'Pokémon Latinoamérica' }));
    await userEvent.click(within(card).getByRole('button', { name: 'En todos' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/missions/m1/steps/a/choose', { groups: ['g2'] }], ['POST /api/control/missions/m1/steps/a/choose', { groups: ['g1', 'g2'] }]]));
  });

  it('approves the corrected text, not the one before', async () => {
    const sent = show(
      { missions: [mission({ waitReason: 'approval', approvedAt: now, steps: [step('a', { status: 'waiting_approval' })] })], approvals: [approval] },
      { 'PATCH /api/control/approvals/a1': { ...approval, version: 2 }, 'POST /api/control/approvals/a1/approve': approval },
    );
    const card = await screen.findByRole('region', { name: 'Pulsar «Enviar»' });
    within(card).getByText(/no tiene una vía oficial.*No podrá comprobar/);
    await userEvent.click(within(card).getByRole('button', { name: 'Corregir antes de aprobar' }));
    await userEvent.type(within(card).getByLabelText('Mensaje'), ', buenas');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar y ejecutar' }));
    await waitFor(() =>
      expect(sent()).toEqual([
        ['PATCH /api/control/approvals/a1', { version: 1, fields: { e1: 'Hola, buenas' } }],
        ['POST /api/control/approvals/a1/approve', { version: 2 }],
      ]),
    );
  });

  it('authorizes with limits, except delicate actions', async () => {
    const sensitive = { ...approval, id: 'a2', title: 'Borrar', risk: 'sensitive', missionId: null };
    const sent = show({ approvals: [{ ...approval, missionId: null }, sensitive] }, { 'POST /api/control/approvals/a1/authorize': {} });
    expect(within(await screen.findByRole('region', { name: 'Borrar' })).queryByText(/con límites/)).toBeNull();
    const card = screen.getByRole('region', { name: 'Pulsar «Enviar»' });
    await userEvent.click(within(card).getByText('Aprobar y no volver a preguntar, con límites'));
    await userEvent.clear(within(card).getByLabelText('Veces en total'));
    await userEvent.type(within(card).getByLabelText('Veces en total'), '3');
    await userEvent.click(within(card).getByRole('button', { name: 'Aprobar y autorizar con estos límites' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/approvals/a1/authorize', { version: 1, maxCount: 3, perDay: 1, days: 7, conditions: {} }]]));
  });

  it('hands over what the person found by themselves', async () => {
    const byHand = step('a', { kind: 'by_hand', level: 'manual', status: 'waiting_approval', input: { url: 'https://www.facebook.com/search/groups/?q=bayamo', capture: true } });
    const sent = show({ missions: [mission({ waitReason: 'manual', waitDetail: 'Busca los grupos.', approvedAt: now, steps: [byHand] })] }, { 'POST /api/control/missions/m1/steps/a': { ok: true } });
    const card = await screen.findByRole('region', { name: 'Lavadoras' });
    expect(within(card).getByRole('link', { name: 'Abrir la página' }).getAttribute('href')).toBe('https://www.facebook.com/search/groups/?q=bayamo');
    await userEvent.type(within(card).getByLabelText('Pega aquí lo que encontraste'), 'Ventas Bayamo');
    await userEvent.click(within(card).getByRole('button', { name: 'Ya está' }));
    await waitFor(() => expect(sent()).toEqual([['POST /api/control/missions/m1/steps/a', { done: true, text: 'Ventas Bayamo' }]]));
  });

  it('accepting an idea opens where it leads; muting stops that kind', async () => {
    const idea = { id: 's1', type: 'overdue_tasks' as const, title: 'Tienes 2 tareas vencidas', reason: 'Su fecha ya pasó.', context: null, benefit: null, permissions: [], action: { kind: 'link' as const } };
    const sent = show({ suggestions: [idea], mutedSuggestions: ['group_stale'] }, { 'PUT /api/control/suggestions/muted': {}, 'POST /api/control/suggestions/s1/accept': { link: '/tasks' } }, 'ideas');
    await userEvent.click(await screen.findByRole('button', { name: 'Volver a sugerir' }));
    await waitFor(() => expect(sent()).toEqual([['PUT /api/control/suggestions/muted', { type: 'group_stale', muted: false }]]));
    await userEvent.click(screen.getByRole('button', { name: 'Ver' }));
    expect(await screen.findByText('Las tareas')).toBeTruthy();
  });

  it('turns on publishing by itself once, with limits, and turns it off', async () => {
    let state = auto();
    const sent = show({}, {
      '/api/control/facebook-auto': () => state,
      'PUT /api/control/facebook-auto': () => (state = auto({ on: true, perDay: 3, places: ['groups', 'profile'], expiresAt: now, usedToday: 1, groups: 7 })),
      'DELETE /api/control/facebook-auto': () => (state = auto()),
    }, 'perms');
    await userEvent.click(await screen.findByLabelText('Mis Páginas'));
    await userEvent.clear(screen.getByLabelText('Publicaciones al día'));
    await userEvent.type(screen.getByLabelText('Publicaciones al día'), '3');
    expect(screen.getByText(/Facebook puede limitar tu cuenta/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Activar' }));
    expect(await screen.findByText(/Hoy 1 de 3 · Mis grupos, Mi perfil/)).toBeTruthy();
    expect(screen.getByText(/Conoce 7 de tus grupos/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(await screen.findByRole('button', { name: 'Activar' })).toBeTruthy();
    expect(sent()).toEqual([
      ['PUT /api/control/facebook-auto', { perDay: 3, days: 30, places: ['groups', 'profile'] }],
      ['DELETE /api/control/facebook-auto', {}],
    ]);
  });

  it('an extension that was installed again has lost its key: it says so, with the button to connect it in view', async () => {
    const old = { id: 'd1', name: 'Chrome en Windows', version: '1.5.0', online: false, paused: false, lastSeenAt: now, currentSite: null };
    show({ devices: [old] });
    await screen.findByText('No hay ningún encargo en marcha.');
    expect(screen.queryByText('Navegadores conectados')).toBeNull(); // without the extension here, that Chrome is just closed
    cleanup();
    document.documentElement.dataset.marlaExtension = '1.6.1';
    show({ devices: [old] });
    expect(await screen.findByText(/está en este Chrome, pero sin conectar/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Conectar la extensión' }).closest('details')).toBeNull();
    cleanup();
    show({ devices: [{ ...old, online: true }] }, {}, 'perms');
    expect((await screen.findByText('Conectar otro navegador')).closest('details')!.open).toBe(false);
    delete document.documentElement.dataset.marlaExtension;
  });

  it('says what it does not know about the browser instead of guessing', async () => {
    show({ devices: [{ id: 'd1', name: 'Chrome en Windows', version: '1.3.0', online: true, paused: false, lastSeenAt: now, currentSite: null }], sites: [{ id: 'p1', site: 'tienda.com', level: 'read', account: null, expiresAt: null, inChrome: false }] }, {}, 'perms');
    expect(await screen.findByText(/La web abierta no se ve/)).toBeTruthy();
    expect(screen.getByText(/Falta el permiso de Chrome/)).toBeTruthy();
  });
});
