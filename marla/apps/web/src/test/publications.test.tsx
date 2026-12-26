import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import AssistantPage from '../pages/AssistantPage.tsx';
import PublicationsPage from '../pages/PublicationsPage.tsx';
import { mockFetch, renderWithProviders } from './utils.tsx';

/** Uploads go by XMLHttpRequest, for the progress: each one ends when the test says. */
class FakeXhr {
  static all: FakeXhr[] = [];
  upload: { onprogress?: (e: object) => void } = {};
  headers: Record<string, string> = {};
  status = 0;
  responseText = '';
  file!: File;
  url = '';
  aborted = false;
  onload?: () => void;
  onabort?: () => void;
  onloadend?: () => void;
  open(_m: string, url: string) {
    this.url = url;
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v;
  }
  send(form: FormData) {
    this.file = form.get('file') as File;
    FakeXhr.all.push(this);
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
    this.onloadend?.();
  }
  end(status: number, body: object) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    act(() => {
      this.onload?.();
      this.onloadend?.();
    });
  }
}

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'marla_csrf=csrf-token-1';
  Element.prototype.scrollIntoView = vi.fn();
  FakeXhr.all = [];
  vi.stubGlobal('XMLHttpRequest', FakeXhr);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const now = '2026-01-01T00:00:00Z';
const media = (id: string, over = {}) => ({ id, name: `${id}.jpg`, mimeType: 'image/jpeg', size: 204800, width: 1200, height: 900, animated: false, scanned: false, createdAt: now, thumbUrl: `/api/media/${id}/file?v=thumb&s=x`, viewUrl: `/api/media/${id}/file?v=view&s=x`, ...over });
const inPost = (id: string, over = {}) => ({ ...media(id), caption: null, altText: null, uploaded: false, error: null, warnings: [], ...over });
const page = { type: 'facebook_page', id: 'P1', name: 'Dulces Ana', url: 'https://www.facebook.com/P1', connectorId: 'c1' };
const group = { type: 'facebook_group', id: 'g1', name: 'Ventas Habana', url: 'https://www.facebook.com/groups/ventas', connectorId: null };
const profile = { type: 'facebook_profile', id: null, name: 'Mi perfil', url: 'https://www.facebook.com/', connectorId: null };
const byApi = { capabilities: ['api_publish_supported', 'api_media_publish_supported'], way: 'api', ready: true, reason: 'Se publica por la vía oficial de Meta.', fix: null, needsComputer: false, media: true };
const byBrowser = { capabilities: ['authorized_browser_assistance'], way: 'browser', ready: true, reason: 'Se publica en tu navegador.', fix: null, needsComputer: true, media: true };
const post = (over: object = {}) => ({
  id: 'x1', version: 1, status: 'media_ready', text: 'Tartas por encargo\n\n🎂 Escríbeme', category: 'promotion', way: null, mode: null, destination: page, media: [inPost('m1'), inPost('m2')], check: null, approvalId: null, conversationId: 'v1', attemptedAt: null, publishedAt: null,
  postUrl: null, verifiedBy: null, note: null, error: null, createdAt: now, updatedAt: now, ...over,
});
type Post = ReturnType<typeof post>;
const approval = (over: object = {}) => ({ id: 'a1', status: 'pending', action: 'facebook_page.publish', title: 'Publicar en Dulces Ana', targetAccount: 'Ana', destination: 'Página', consequences: '', payload: { publicationId: 'x1' }, risk: 'execute', result: null, error: null, expiresAt: null, createdAt: now, version: 3, ...over });

/** A server with one publication, that changes like the real one. */
function server(first: Post, extra: Record<string, unknown> = {}) {
  const state = { p: first, check: byApi as object };
  const change = (over: object) => (state.p = { ...state.p, ...over } as Post);
  const calls = mockFetch({
    '/api/destinations': { pages: [page], groups: [group], profile, errors: [] },
    '/api/publications': () => [state.p],
    '/api/publications/x1': () => state.p,
    '/api/approvals': [],
    'POST /api/publications/x1/check': () => ({ ...state.p, check: state.check }),
    'PATCH /api/publications/x1': (_u: string, init: RequestInit) => {
      const { version: _v, media: m, ...rest } = JSON.parse(String(init.body));
      return change({ ...rest, ...(m ? { media: m.map((x: { id: string }) => inPost(x.id, x)) } : {}), version: state.p.version + 1 });
    },
    'POST /api/publications/x1/publish': () => change({ status: 'published', verifiedBy: 'api', postUrl: 'https://www.facebook.com/P1/posts/9' }),
    ...extra,
  });
  return { state, calls, change, sent: (method: string, end: string) => calls.filter((c) => c.method === method && c.url.endsWith(end)).map((c) => c.body as Record<string, unknown>) };
}
const openPage = (route = '/publications?id=x1') => renderWithProviders(<Routes><Route path="/publications" element={<PublicationsPage />} /><Route path="/assistant/:id" element={<p>chat</p>} /></Routes>, { route });
const card = () => screen.findByRole('region', { name: 'Publicación' });

describe('a publication', () => {
  it('saves what is on the screen, publishes that version once and says how it was checked', async () => {
    const s = server(post());
    openPage();
    const c = within(await card());
    await c.findByText(/vía oficial de Meta/);
    const text = c.getByLabelText('Editar publicación');
    await userEvent.type(text, '!');
    await userEvent.click(c.getByRole('button', { name: 'Publicar ahora' }));
    await screen.findByText('Meta la muestra publicada.');
    expect(s.sent('PATCH', '/x1')).toEqual([{ version: 1, text: 'Tartas por encargo\n\n🎂 Escríbeme!' }]);
    expect(s.sent('POST', '/publish')).toEqual([{ version: 2 }]);
    expect(screen.getByRole('link', { name: 'Verla en Facebook' })).toHaveAttribute('href', 'https://www.facebook.com/P1/posts/9');
    expect(screen.queryByRole('button', { name: 'Publicar ahora' })).toBeNull();
  });

  it('keeps the new order of the photos, a caption and a description, and what was removed', async () => {
    const s = server(post({ media: [inPost('m1'), inPost('m2'), inPost('m3', { warnings: ['La imagen es pequeña'] })] }));
    openPage();
    const c = within(await card());
    await userEvent.click(await c.findByRole('button', { name: 'Mover m2.jpg antes' }));
    await userEvent.click(c.getByRole('button', { name: 'Quitar m3.jpg' }));
    await userEvent.click(c.getByRole('button', { name: 'Ver m2.jpg' }));
    expect(c.getByText(/1200 × 900 px/)).toBeInTheDocument();
    await userEvent.type(c.getByLabelText('Descripción para quien no ve la imagen'), 'Tarta');
    await waitFor(() => expect(s.state.p.media.map((m) => [m.id, m.altText])).toEqual([['m2', 'Tarta'], ['m1', null]]), { timeout: 3000 });
  });

  it('in a group, says that the computer is needed and offers to prepare it or publish it', async () => {
    const s = server(post({ destination: group }), { 'POST /api/publications/x1/prepare': () => s.change({ status: 'ready_to_publish', way: 'browser', mode: 'prepare' }) });
    s.state.check = { ...byBrowser, ready: false, fix: 'open_computer', reason: 'Abre Chrome y se hará en cuanto se conecte.' };
    openPage();
    const c = within(await card());
    expect(await c.findByText('Hace falta tu ordenador.')).toBeInTheDocument();
    expect(c.getByRole('button', { name: 'Publicar ahora' })).toBeEnabled();
    await userEvent.click(c.getByRole('button', { name: 'Preparar en Facebook' }));
    expect(await c.findByText(/En cola: sale en cuanto Chrome/)).toBeInTheDocument();
    expect(s.sent('POST', '/publish')).toEqual([]);
  });

  it('without a way to do it, it does not offer to publish and says what is missing', async () => {
    const s = server(post({ destination: group }));
    s.state.check = { ...byBrowser, way: 'by_hand', ready: false, fix: 'connect_extension', reason: 'Falta conectar la extensión de Chrome.' };
    openPage();
    const c = within(await card());
    expect(await c.findByText(/Falta conectar la extensión/)).toBeInTheDocument();
    expect(c.getByRole('link', { name: 'Ver cómo, en Encargos' })).toHaveAttribute('href', '/control');
    expect(c.queryByRole('button', { name: 'Publicar ahora' })).toBeNull();
    expect(c.getByRole('button', { name: 'Ya la publiqué yo' })).toBeInTheDocument();
  });

  it('asks before repeating something that is already out', async () => {
    let tries = 0;
    const s = server(post(), {
      'POST /api/publications/x1/publish': () => (tries++ ? s.change({ status: 'published', verifiedBy: 'api' }) : new Response(JSON.stringify({ error: 'duplicate', message: 'Esto mismo ya se publicó hace poco.' }), { status: 409 })),
    });
    openPage();
    const c = within(await card());
    await c.findByText(/vía oficial/);
    await userEvent.click(c.getByRole('button', { name: 'Publicar ahora' }));
    await userEvent.click(await c.findByRole('button', { name: 'Publicarla otra vez' }));
    await screen.findByText('Meta la muestra publicada.');
    expect(s.sent('POST', '/publish')).toEqual([{ version: 1 }, { version: 1, again: true }]);
  });

  it('when nobody saw how it ended, it asks instead of saying that it is published', async () => {
    const s = server(post({ destination: group, status: 'user_assistance_required', way: 'browser', mode: 'publish', attemptedAt: now, note: 'Pulsé «Publicar» y no la veo.' }), { 'POST /api/publications/x1/confirm': () => s.change({ status: 'published', verifiedBy: 'person' }) });
    openPage();
    const c = within(await card());
    expect(c.queryByRole('button', { name: 'Publicar ahora' })).toBeNull();
    await userEvent.click(c.getByRole('button', { name: 'Sí, salió' }));
    expect(await screen.findByText(/Dijiste que salió/)).toBeInTheDocument();
    expect(s.sent('POST', '/confirm')).toEqual([{ published: true }]);
  });

  it('a new one goes to the place it was opened for', async () => {
    const calls = mockFetch({
      '/api/destinations': { pages: [page], groups: [group], profile, errors: [] },
      '/api/publications': [],
      '/api/approvals': [],
      'POST /api/publications': post({ destination: group, media: [] }),
    });
    openPage('/publications?new=facebook_group:g1');
    await waitFor(() => expect(screen.getByLabelText('Dónde')).toHaveValue('facebook_group:g1'));
    await userEvent.type(screen.getByLabelText('Qué quieres publicar'), 'Vendo bicicleta');
    await userEvent.click(screen.getByRole('button', { name: 'Usar este texto' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ text: 'Vendo bicicleta', destination: { type: 'facebook_group', id: 'g1' }, media: [] }));
  });
});

describe('the chat', () => {
  const chat = (over: object = {}, extra: Record<string, unknown> = {}) =>
    mockFetch({
      '/api/conversations': [],
      '/api/providers': [{ id: 'p1' }],
      '/api/destinations': { pages: [page], groups: [group], profile, errors: [] },
      '/api/conversations/v1': { conversation: { id: 'v1', title: 'Tartas' }, messages: [], runs: [], approvals: [], publications: [], ...over },
      'POST /api/conversations/v1/messages': { runId: 'r1' },
      ...extra,
    });
  const open = () => renderWithProviders(<Routes><Route path="/assistant/:conversationId" element={<AssistantPage />} /></Routes>, { route: '/assistant/v1' });
  const jpg = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

  it('sends the photos themselves with the message, once they have gone up, in the chosen order', async () => {
    const calls = chat();
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Adjuntar' }));
    await userEvent.upload(screen.getByLabelText('Elegir fotografías'), [jpg('a.jpg'), jpg('b.jpg')]);
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled();
    act(() => FakeXhr.all[0]!.upload.onprogress!({ lengthComputable: true, loaded: 1, total: 4 }));
    expect(screen.getByText('25 %')).toBeInTheDocument();
    expect(FakeXhr.all[0]!.url).toBe('/api/media');
    expect(FakeXhr.all[0]!.headers['x-marla-csrf']).toBe('csrf-token-1');
    FakeXhr.all[0]!.end(200, media('a'));
    FakeXhr.all[1]!.end(200, media('b'));
    await userEvent.click(await screen.findByRole('button', { name: 'Mover b.jpg antes' }));
    await userEvent.type(screen.getByRole('textbox'), 'Publica estas tartas');
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ content: 'Publica estas tartas', mediaIds: ['b', 'a'], documentIds: [] }));
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Fotos' })).toBeNull());
  });

  it('an upload can be cancelled, and one that failed can be sent again', async () => {
    chat();
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Adjuntar' }));
    await userEvent.upload(screen.getByLabelText('Elegir fotografías'), [jpg('a.jpg'), jpg('b.jpg')]);
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar a.jpg' }));
    expect(FakeXhr.all[0]!.aborted).toBe(true);
    FakeXhr.all[1]!.end(413, { error: 'quota', message: 'No te queda espacio' });
    expect(await screen.findByText('No te queda espacio')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Subir b.jpg otra vez' }));
    expect(FakeXhr.all).toHaveLength(3);
    FakeXhr.all[2]!.end(200, media('b'));
    expect(await screen.findByText('Subida')).toBeInTheDocument();
  });

  it('takes ten photos at most and pasted ones too', async () => {
    chat();
    open();
    const box = await screen.findByRole('textbox');
    fireEvent.paste(box, { clipboardData: { files: Array.from({ length: 12 }, (_, i) => jpg(`${i}.jpg`)) } });
    expect(FakeXhr.all).toHaveLength(10);
    expect(await screen.findByText(/Como mucho 10 fotos/)).toBeInTheDocument();
  });

  it('shows the publication with its photos instead of the plain request, and can authorize more with limits', async () => {
    const waiting = post({ status: 'waiting_approval', approvalId: 'a1' });
    const calls = chat(
      { publications: [waiting], approvals: [approval()] },
      { '/api/publications/x1': waiting, 'POST /api/publications/x1/check': { ...waiting, check: byApi }, 'POST /api/control/approvals/a1/authorize': {} },
    );
    open();
    const c = within(await card());
    expect(screen.queryByRole('button', { name: 'Aprobar y ejecutar' })).toBeNull();
    expect(c.getByText('Espera tu visto bueno')).toBeInTheDocument();
    expect(c.getByAltText('m1.jpg')).toHaveAttribute('src', '/api/media/m1/file?v=thumb&s=x');
    await userEvent.click(c.getByText('Aprobar y no volver a preguntar, con límites'));
    await userEvent.clear(c.getByLabelText('Veces al día'));
    await userEvent.type(c.getByLabelText('Veces al día'), '2');
    await userEvent.click(c.getByRole('button', { name: 'Aprobar y autorizar con estos límites' }));
    await waitFor(() => expect(calls.find((x) => x.url.endsWith('/authorize'))?.body).toEqual({ version: 3, maxCount: 5, perDay: 2, days: 7, conditions: { maxPhotos: 2, category: 'promotion' } }));
  });

  it('in a group, points to the one permission instead of the limits for one place', async () => {
    const waiting = post({ status: 'waiting_approval', approvalId: 'a1', destination: group });
    chat({ publications: [waiting], approvals: [approval({ why: 'Lleva «53999888» y eso no me lo diste tú.' })] }, { '/api/publications/x1': waiting, 'POST /api/publications/x1/check': { ...waiting, check: byBrowser } });
    open();
    const c = within(await card());
    await c.findByText('Se publica en tu navegador.');
    expect(c.queryByText('Aprobar y no volver a preguntar, con límites')).toBeNull();
    expect(c.getByText(/53999888/)).toBeInTheDocument();
    expect(c.getByRole('link', { name: /Facebook automático/ })).toHaveAttribute('href', '/publications');
    expect(c.getByRole('button', { name: 'No publicarla' })).toBeInTheDocument();
  });
});
