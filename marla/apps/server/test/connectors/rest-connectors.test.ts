import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { prisma } from '../../src/db.ts';
import { encryptJson } from '../../src/lib/crypto.ts';
import { checkCanvas, CanvasClient } from '../../src/connectors/canvas.ts';
import { checkGithub, githubClient } from '../../src/connectors/github.ts';
import { checkGoogle, setGoogleEndpoints } from '../../src/connectors/google.ts';
import { checkFacebookPages, setGraphBase } from '../../src/connectors/facebook.ts';
import { setOAuthOverride } from '../../src/connectors/oauth.ts';
import { credentialsOf } from '../../src/connectors/base.ts';
import { approveAndExecute, proposeAction } from '../../src/services/approvals.ts';
import { createUser, makeApp, mockServer, resetDb, sendJson } from '../helpers.ts';

let app: FastifyInstance;
beforeAll(async () => {
  app = await makeApp();
});
afterAll(async () => {
  await app.close();
});
beforeEach(async () => {
  await resetDb();
});

const T0 = Date.now();
/** Fixed relative timestamps (computed once so mock responses are stable between requests). */
const soon = (h: number) => new Date(T0 + h * 3600_000).toISOString();

/* ------------------------------- Canvas ------------------------------- */
describe('Canvas LMS (REST API against a mock Canvas server)', () => {
  let canvas: Awaited<ReturnType<typeof mockServer>>;
  let announcements = [{ id: 1, title: 'Bienvenida', posted_at: soon(-24), context_code: 'course_1', message: 'Hola' }];
  beforeAll(async () => {
    canvas = await mockServer((req, res) => {
      if (req.headers.authorization !== 'Bearer canvas-token') return sendJson(res, 401, { errors: [{ message: 'Invalid access token.' }] });
      const u = new URL(req.url, canvas.url);
      const p = u.pathname;
      if (p === '/api/v1/users/self') return sendJson(res, 200, { id: 7, name: 'Estudiante' });
      if (p === '/api/v1/courses') {
        if (u.searchParams.get('page') === '2') {
          return sendJson(res, 200, [{ id: 2, name: 'Química', course_code: 'QUI' }], { link: '<https://evil.example/api/v1/courses?page=3>; rel="next"' });
        }
        return sendJson(res, 200, [{ id: 1, name: 'Física', course_code: 'FIS' }], { link: `<${canvas.url}/api/v1/courses?page=2&per_page=50>; rel="next"` });
      }
      if (p === '/api/v1/courses/1/assignments') {
        return sendJson(res, 200, [
          { id: 10, course_id: 1, name: 'Informe de laboratorio', due_at: soon(30), points_possible: 10, html_url: 'https://c/a/10' },
          { id: 11, course_id: 1, name: 'Ya entregado', due_at: soon(40), submission: { submitted_at: soon(-1) } },
        ]);
      }
      if (p === '/api/v1/courses/2/assignments') return sendJson(res, 200, [{ id: 20, course_id: 2, name: 'Problemas 3', due_at: soon(24 * 6) }]);
      if (p === '/api/v1/announcements') return sendJson(res, 200, announcements);
      if (p === '/api/v1/users/self/upcoming_events') return sendJson(res, 200, []);
      if (p === '/api/v1/users/self/missing_submissions') return sendJson(res, 200, [{ id: 9, course_id: 2, name: 'Tarea vencida', due_at: soon(-48) }]);
      if (p === '/api/v1/courses/1/modules') return sendJson(res, 200, [{ id: 5, name: 'Unidad 1', items_count: 3 }]);
      return sendJson(res, 404, {});
    });
  });
  afterAll(() => canvas.close());

  it('paginates with Link headers but never follows links to another host', async () => {
    const client = new CanvasClient(canvas.url, async () => 'canvas-token');
    const courses = await client.courses();
    expect(courses.map((c) => c.name)).toEqual(['Física', 'Química']);
    expect(canvas.requests.some((r) => r.url.includes('evil'))).toBe(false);
    const first = canvas.requests.find((r) => r.url.startsWith('/api/v1/courses?'))!;
    expect(first.url).toContain('enrollment_state=active');
  });

  it('connects with a token, verifies it, and builds the academic overview and checks', async () => {
    const { user, auth } = await createUser();
    const bad = await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'canvas', label: 'Uni', mode: 'token', config: { baseUrl: canvas.url }, credentials: { token: 'wrong' } } });
    expect(bad.json().status).toBe('error');
    const res = await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'canvas', label: 'Uni', mode: 'token', config: { baseUrl: `${canvas.url}/` }, credentials: { token: 'canvas-token' } } });
    const c = res.json();
    expect(c.status).toBe('connected');
    expect(res.body).not.toContain('canvas-token');

    const ov = (await app.inject({ method: 'GET', url: `/api/canvas/${c.id}/overview`, headers: auth })).json();
    expect(ov.demo).toBe(false);
    expect(ov.upcoming.map((a: { name: string }) => a.name)).toEqual(['Informe de laboratorio', 'Problemas 3']);
    expect(ov.missing[0]).toMatchObject({ name: 'Tarea vencida', courseName: 'Química' });

    // Course selection limits what is monitored.
    await app.inject({ method: 'PUT', url: `/api/canvas/${c.id}/courses`, headers: auth, payload: { selectedCourseIds: [1] } });
    const ov2 = (await app.inject({ method: 'GET', url: `/api/canvas/${c.id}/overview`, headers: auth })).json();
    expect(ov2.upcoming.map((a: { name: string }) => a.name)).toEqual(['Informe de laboratorio']);
    expect(ov2.missing).toHaveLength(0);

    // Periodic check: first run sets the baseline; a new announcement is reported as a change.
    const row = await prisma.connectorAccount.findUniqueOrThrow({ where: { id: c.id } });
    const r1 = await checkCanvas(row);
    expect(r1.changes).toEqual([]);
    expect(r1.items.find((i) => i.title === 'Informe de laboratorio')!.urgent).toBe(true);
    announcements = [...announcements, { id: 2, title: 'Examen movido', posted_at: soon(-1), context_code: 'course_1', message: '' }];
    const r2 = await checkCanvas(row);
    expect(r2.changes).toEqual(['Nuevo anuncio en Física: Examen movido']);

    // Study plan creates preparation tasks idempotently and never submits anything.
    const sp1 = (await app.inject({ method: 'POST', url: `/api/canvas/${c.id}/study-plan`, headers: auth })).json();
    const sp2 = (await app.inject({ method: 'POST', url: `/api/canvas/${c.id}/study-plan`, headers: auth })).json();
    expect(sp1.created).toBe(1);
    expect(sp2.created).toBe(0);
    const task = await prisma.task.findFirstOrThrow({ where: { userId: user.id, source: 'canvas' } });
    expect(task.description).toContain('Juanita no entrega trabajos por ti');
    expect(canvas.requests.every((r) => r.method === 'GET')).toBe(true);
  });

  it('labels demo data clearly', async () => {
    const { auth } = await createUser();
    const c = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'canvas', label: 'Demo', mode: 'demo' } })).json();
    expect(c.status).toBe('demo');
    const ov = (await app.inject({ method: 'GET', url: `/api/canvas/${c.id}/overview`, headers: auth })).json();
    expect(ov.demo).toBe(true);
    expect(ov.courses.every((x: { name: string }) => x.name.startsWith('[DEMO]'))).toBe(true);
  });
});

/* ------------------------------- GitHub ------------------------------- */
describe('GitHub (REST against a mock API)', () => {
  it('reads notifications/issues/reviews and comments only through an approval', async () => {
    const gh = await mockServer((req, res) => {
      if (req.headers.authorization !== 'Bearer ghp_testtoken') return sendJson(res, 401, { message: 'Bad credentials' });
      const p = new URL(req.url, 'http://x').pathname;
      if (p === '/user') return sendJson(res, 200, { login: 'ana', name: 'Ana' });
      if (p === '/notifications') return sendJson(res, 200, [{ id: 'n1', reason: 'mention', unread: true, updated_at: soon(0), subject: { title: 'Bug en login', type: 'Issue', url: null }, repository: { full_name: 'ana/app', html_url: 'https://github.com/ana/app' } }]);
      if (p === '/issues') return sendJson(res, 200, [{ id: 1, title: 'Arreglar CI', html_url: 'https://github.com/ana/app/issues/1', state: 'open', updated_at: soon(0) }]);
      if (p === '/search/issues') return sendJson(res, 200, { items: [{ id: 2, title: 'Revisar PR', html_url: 'u', repository_url: 'r' }] });
      if (p === '/repos/ana/app/issues/1/comments' && req.method === 'POST') return sendJson(res, 201, { id: 99, html_url: 'https://github.com/c/99' });
      return sendJson(res, 404, {});
    });
    try {
      const { user, auth } = await createUser();
      const c = (
        await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'github', label: 'GitHub', mode: 'token', config: { baseUrl: gh.url }, credentials: { token: 'ghp_testtoken' }, permissions: { action: true } } })
      ).json();
      expect(c.status).toBe('connected');
      const row = await prisma.connectorAccount.findUniqueOrThrow({ where: { id: c.id } });
      const r = await checkGithub(row);
      expect(r.summary).toContain('@ana: 1 notificaciones · 1 asignadas · 1 revisiones pendientes');
      expect(r.items[0]).toMatchObject({ title: 'Revisión solicitada: Revisar PR', urgent: true });
      expect(gh.requests.every((x) => x.method === 'GET')).toBe(true);
      const a = await proposeAction({ userId: user.id, connectorId: c.id, action: 'github.comment', title: 'Comentar', targetAccount: '@ana', destination: 'ana/app#1', payload: { owner: 'ana', repo: 'app', issue: 1, body: 'Lo reviso hoy.' }, consequences: 'Comentario público' });
      expect(gh.requests.filter((x) => x.method === 'POST')).toHaveLength(0);
      const done = await approveAndExecute(user.id, a.id);
      expect(done.status).toBe('executed');
      const post = gh.requests.find((x) => x.method === 'POST')!;
      expect(post.json()).toEqual({ body: 'Lo reviso hoy.' });
      expect(post.headers['x-github-api-version']).toBe('2022-11-28');
      expect(githubClient(row)).toBeTruthy();
    } finally {
      await gh.close();
    }
  });
});

/* ------------------------- OAuth + Google + Meta ------------------------ */
describe('OAuth 2.0 (state + PKCE) with Google and Meta mock servers', () => {
  let auth2: Awaited<ReturnType<typeof mockServer>>;
  let api: Awaited<ReturnType<typeof mockServer>>;
  const tokenRequests: Array<Record<string, string>> = [];
  beforeAll(async () => {
    auth2 = await mockServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      const params = req.method === 'POST' ? Object.fromEntries(new URLSearchParams(req.body)) : Object.fromEntries(u.searchParams);
      tokenRequests.push(params);
      if (params.grant_type === 'refresh_token') return sendJson(res, 200, { access_token: 'ya29.refreshed-access-token-value', expires_in: 3600 });
      if (params.grant_type === 'fb_exchange_token') return sendJson(res, 200, { access_token: 'EAALONGLIVEDTOKENVALUE12345', expires_in: 5184000 });
      if (params.code !== 'good-code') return sendJson(res, 400, { error: 'invalid_grant' });
      return sendJson(res, 200, { access_token: u.pathname.includes('meta') ? 'EAASHORTTOKENVALUE123456789' : 'ya29.first-access-token-value', refresh_token: 'refresh-1', expires_in: 1, scope: 'x' });
    });
    api = await mockServer((req, res) => {
      const p = new URL(req.url, 'http://x').pathname;
      const okToken = ['Bearer ya29.refreshed-access-token-value', 'Bearer page-token'].includes(String(req.headers.authorization));
      if (p.startsWith('/gmail/v1/users/me/messages/m1')) return sendJson(res, 200, { id: 'm1', snippet: 'Hola', payload: { headers: [{ name: 'Subject', value: 'Beca aprobada' }, { name: 'From', value: 'uni@example.edu' }] } });
      if (p === '/gmail/v1/users/me/messages') return okToken ? sendJson(res, 200, { messages: [{ id: 'm1' }] }) : sendJson(res, 401, {});
      if (p === '/calendar/v3/calendars/primary/events') return sendJson(res, 200, { items: [{ id: 'e1', summary: 'Tutoría', start: { dateTime: soon(5) } }] });
      if (p === '/v26.0/me/accounts') return sendJson(res, 200, { data: [{ id: 'p1', name: 'Mi Negocio', access_token: 'page-token', tasks: ['CREATE_CONTENT'] }] });
      if (p === '/v26.0/p1/posts') return sendJson(res, 200, { data: [{ id: 'p1_1', message: 'Abrimos el lunes', created_time: soon(-3), comments: { summary: { total_count: 4 } } }] });
      if (p === '/v26.0/p1/feed' && req.method === 'POST') return sendJson(res, 200, { id: 'p1_2' });
      return sendJson(res, 404, {});
    });
    setGoogleEndpoints({ gmail: api.url, calendar: api.url });
    setGraphBase(api.url);
    setOAuthOverride('google', { authUrl: `${auth2.url}/google/auth`, tokenUrl: `${auth2.url}/google/token`, clientId: 'gid', clientSecret: 'gsecret' });
    setOAuthOverride('meta', { authUrl: `${auth2.url}/meta/dialog`, tokenUrl: `${auth2.url}/meta/token`, clientId: 'mid', clientSecret: 'msecret' });
  });
  afterAll(async () => {
    setOAuthOverride('google', null);
    setOAuthOverride('meta', null);
    setGraphBase('https://graph.facebook.com');
    await auth2.close();
    await api.close();
  });
  afterEach(() => {
    tokenRequests.length = 0;
  });

  it('reports OAuth as unavailable when the server has no client credentials', async () => {
    setOAuthOverride('meta', null);
    const { auth } = await createUser();
    const c = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'facebook_pages', label: 'Meta', mode: 'oauth' } })).json();
    expect(c.status).toBe('not_configured');
    const start = await app.inject({ method: 'POST', url: `/api/oauth/meta/start`, headers: auth, payload: { connectorId: c.id } });
    expect(start.statusCode).toBe(409);
    expect(start.json().error).toBe('oauth_not_configured');
    setOAuthOverride('meta', { authUrl: `${auth2.url}/meta/dialog`, tokenUrl: `${auth2.url}/meta/token`, clientId: 'mid', clientSecret: 'msecret' });
  });

  it('Google: PKCE S256, single-use state, encrypted tokens, refresh on expiry', async () => {
    const { auth } = await createUser();
    const c = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'google', label: 'Google', mode: 'oauth', permissions: { ai: true } } })).json();
    const start = await app.inject({ method: 'POST', url: `/api/oauth/google/start`, headers: auth, payload: { connectorId: c.id } });
    expect(start.statusCode).toBe(200);
    const url = new URL(start.json().url);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('http://localhost:8787/api/oauth/callback');
    expect(url.searchParams.get('scope')).toContain('gmail.readonly');
    const state = url.searchParams.get('state')!;

    // Forged state is rejected.
    const forged = await app.inject({ method: 'GET', url: `/api/oauth/callback?state=forged&code=good-code` });
    expect(forged.headers.location).toContain('oauth=error');

    const cb = await app.inject({ method: 'GET', url: `/api/oauth/callback?state=${state}&code=good-code` });
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe(`http://localhost:5173/#/connectors?oauth=ok&connector=${c.id}`);
    const tokenReq = tokenRequests.find((t) => t.grant_type === 'authorization_code')!;
    expect(createHash('sha256').update(tokenReq.code_verifier!).digest('base64url')).toBe(url.searchParams.get('code_challenge'));
    expect(tokenReq.client_secret).toBe('gsecret');

    // Replay of the same state fails (single use).
    const replay = await app.inject({ method: 'GET', url: `/api/oauth/callback?state=${state}&code=good-code` });
    expect(replay.headers.location).toContain('oauth=error');

    const row = await prisma.connectorAccount.findUniqueOrThrow({ where: { id: c.id } });
    expect(row.status).toBe('connected');
    expect(row.encryptedCredentials).not.toContain('ya29');
    expect(credentialsOf<{ refreshToken: string }>(row)!.refreshToken).toBe('refresh-1');

    // Token expired (expires_in: 1) → refreshed transparently before reading Gmail.
    const r = await checkGoogle(row);
    expect(tokenRequests.some((t) => t.grant_type === 'refresh_token')).toBe(true);
    expect(r.summary).toBe('1 correos importantes sin leer · 1 eventos en 3 días');
    const after = await prisma.connectorAccount.findUniqueOrThrow({ where: { id: c.id } });
    expect(credentialsOf<{ accessToken: string }>(after)!.accessToken).toBe('ya29.refreshed-access-token-value');
  });

  it('Meta Pages: long-lived token exchange, page reads, publishing only after approval', async () => {
    const { user, auth } = await createUser();
    const c = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'facebook_pages', label: 'Meta', mode: 'oauth', permissions: { action: true } } })).json();
    const url = new URL((await app.inject({ method: 'POST', url: `/api/oauth/meta/start`, headers: auth, payload: { connectorId: c.id } })).json().url);
    expect(url.searchParams.get('scope')).toBe('pages_show_list,pages_read_engagement,pages_manage_posts');
    expect(url.searchParams.get('scope')).not.toMatch(/group/);
    await app.inject({ method: 'GET', url: `/api/oauth/callback?state=${url.searchParams.get('state')}&code=good-code` });
    expect(tokenRequests.map((t) => t.grant_type ?? 'code')).toEqual(['code', 'fb_exchange_token']);
    const row = await prisma.connectorAccount.findUniqueOrThrow({ where: { id: c.id } });
    expect(credentialsOf<{ accessToken: string }>(row)!.accessToken).toBe('EAALONGLIVEDTOKENVALUE12345');

    const check = await checkFacebookPages(row);
    expect(check.summary).toBe('1 páginas administradas');
    expect(check.items[0]!.title).toBe('Mi Negocio: 4 comentarios');

    const a = await proposeAction({ userId: user.id, connectorId: c.id, action: 'facebook_page.publish', title: 'Publicar horario', targetAccount: 'Mi Negocio', destination: 'Página Mi Negocio', payload: { pageId: 'p1', message: 'Horario de fiestas: cerrado el 25.' }, consequences: 'Publicación pública en la Página' });
    expect(api.requests.filter((r) => r.method === 'POST')).toHaveLength(0);
    expect((await approveAndExecute(user.id, a.id)).status).toBe('executed');
    const post = api.requests.find((r) => r.method === 'POST')!;
    expect(post.url).toBe('/v26.0/p1/feed');
    expect(post.headers.authorization).toBe('Bearer page-token');
    expect(post.json()).toEqual({ message: 'Horario de fiestas: cerrado el 25.' });
  });
});

describe('custom REST connector', () => {
  it('verifies reachability honestly and blocks path escapes', async () => {
    const srv = await mockServer((req, res) => (req.headers['x-api-key'] === 'k1' ? sendJson(res, 200, { ok: true }) : sendJson(res, 403, {})));
    try {
      const { auth } = await createUser();
      const bad = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'custom_rest', label: 'API', mode: 'header', config: { baseUrl: `${srv.url}/v1` }, credentials: { headers: { 'x-api-key': 'nope' } } } })).json();
      expect(bad.status).toBe('error');
      const ok = (await app.inject({ method: 'POST', url: '/api/connectors', headers: auth, payload: { type: 'custom_rest', label: 'API', mode: 'header', config: { baseUrl: `${srv.url}/v1` }, credentials: { headers: { 'x-api-key': 'k1' } } } })).json();
      expect(ok.status).toBe('connected');
      const { customRestRequest } = await import('../../src/connectors/customRest.ts');
      const row = await prisma.connectorAccount.findUniqueOrThrow({ where: { id: ok.id } });
      await expect(customRestRequest(row, 'GET', '../admin')).rejects.toThrow(/sale de la URL base/);
      await expect(customRestRequest(row, 'GET', 'https://evil.example/x')).rejects.toThrow(/sale de la URL base/);
      expect((await customRestRequest(row, 'GET', 'items')).status).toBe(200);
      expect(srv.requests.at(-1)!.url).toBe('/v1/items');
    } finally {
      await srv.close();
    }
  });
});

void encryptJson;
