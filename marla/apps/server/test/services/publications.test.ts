import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { setGraphBase } from '../../src/connectors/facebook.ts';
import { prisma } from '../../src/db.ts';
import { encryptJson } from '../../src/lib/crypto.ts';
import { proposePublication, recoverPublications } from '../../src/services/publications.ts';
import { createUser, makeApp, pairBrowser, resetDb, someAddress } from '../helpers.ts';
import { multipart, photo, pretendMeta } from '../fixtures.ts';

/* SIMULATED: Meta is a pretend server and Facebook's page is played by the test. */

let app: FastifyInstance;
let fake: Awaited<ReturnType<typeof pretendMeta>>;
beforeAll(async () => void (app = await makeApp()));
afterAll(async () => {
  setGraphBase('https://graph.facebook.com');
  await app.close();
});
beforeEach(async () => {
  await resetDb();
  await fake?.server.close();
  fake = await pretendMeta();
  setGraphBase(fake.server.url);
});
afterAll(() => fake.server.close());

const GROUP = 'https://www.facebook.com/groups/ventas.lahabana';

async function person(opts: { page?: boolean; browser?: boolean | string } = {}) {
  const u = await createUser();
  const remoteAddress = someAddress();
  const as = (headers: Record<string, string>, base: string) => async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) => {
    const r = await app.inject({ method, remoteAddress, url: base + path, headers: { ...headers, ...(base.includes('extension') ? { 'x-juanita-request': crypto.randomUUID().replaceAll('-', '') } : {}) }, payload });
    return { status: r.statusCode, body: r.json() };
  };
  const call = as(u.auth, '/api');
  const upload = async (color = '#c33') => {
    const m = multipart(`${color.slice(1)}.jpg`, await photo(color));
    return (await app.inject({ method: 'POST', remoteAddress, url: '/api/media', headers: { ...u.auth, ...m.headers }, payload: m.payload })).json().id as string;
  };
  const connector = opts.page ? await prisma.connectorAccount.create({ data: { userId: u.user.id, type: 'facebook_pages', label: 'Meta', mode: 'oauth', status: 'connected', permissions: { read: true, action: true }, encryptedCredentials: encryptJson({ accessToken: 'user-token' }) } }) : null;
  const paired = opts.browser ? await pairBrowser(app, u.auth) : null;
  const ext = paired && as(paired.headers, '/api/extension');
  const work = async (more: object = {}) => (await ext!('POST', '/work', { version: typeof opts.browser === 'string' ? opts.browser : '1.3.0', origins: ['https://www.facebook.com'], publishes: true, ...more })).body;
  if (ext) await work({ publishes: false });
  const make = async (over: object = {}) => {
    const r = await call('POST', '/publications', { text: '¡Hola! 🎉\n\nNuevo horario.', destination: { type: 'facebook_page', id: 'p1', name: 'Mi Negocio' }, ...over });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
    return r.body;
  };
  const group = (over: object = {}) => make({ destination: { type: 'facebook_group', url: `${GROUP}/?ref=share`, name: 'Ventas La Habana' }, ...over });
  return { ...u, call, upload, connector, ext: ext!, work, make, group };
}

describe('a Facebook Page, through the official API', () => {
  it('publishes a text only after "publish now", and says published when Meta shows it', async () => {
    const p = await person({ page: true });
    const pub = await p.make();
    expect(pub).toMatchObject({ status: 'draft_created', destination: { type: 'facebook_page', id: 'p1' } });
    const check = (await p.call('POST', `/publications/${pub.id}/check`)).body.check;
    expect(check).toMatchObject({ capabilities: ['api_publish_supported', 'api_media_publish_supported'], way: 'api', ready: true, needsComputer: false });
    expect(fake.meta.posts).toHaveLength(0);

    const done = (await p.call('POST', `/publications/${pub.id}/publish`, { version: pub.version })).body;
    expect(done).toMatchObject({ status: 'published', verifiedBy: 'api', postId: 'p1_1', postUrl: 'https://www.facebook.com/p1_1' });
    expect(fake.meta.posts).toMatchObject([{ message: '¡Hola! 🎉\n\nNuevo horario.', photos: [] }]);
    // Meta's keys stay in the server.
    expect(JSON.stringify(done)).not.toMatch(/page-token|user-token/);
  });

  it('publishes several photos together, in the order that the person left them', async () => {
    const p = await person({ page: true });
    const ids = [await p.upload('#a11'), await p.upload('#1a1'), await p.upload('#11a')];
    const pub = await p.make({ media: ids.map((id) => ({ id })) });
    expect(pub).toMatchObject({ status: 'media_ready', version: 1 });
    // Reorder, take one away and describe another.
    const changed = (await p.call('PATCH', `/publications/${pub.id}`, { version: 1, media: [{ id: ids[2], caption: 'El local', altText: 'Fachada azul' }, { id: ids[0] }] })).body;
    expect(changed.version).toBe(2);
    expect(changed.media.map((m: { id: string }) => m.id)).toEqual([ids[2], ids[0]]);
    expect((await p.call('POST', `/publications/${pub.id}/publish`, { version: 1 })).status).toBe(409);

    const done = (await p.call('POST', `/publications/${pub.id}/publish`, { version: 2 })).body;
    expect(done).toMatchObject({ status: 'published', verifiedBy: 'api', note: null });
    expect(fake.meta.posts[0]!.photos).toEqual(['ph1', 'ph2']);
    expect(fake.meta.photos[0]!.form).toMatch(/name="published"\r\n\r\nfalse/);
    expect(fake.meta.photos[0]!.form).toMatch(/El local[\s\S]*Fachada azul[\s\S]*filename="11a\.jpg"/);
  });

  it('if a photo fails, it does not publish it incomplete, and trying again sends only what is missing', async () => {
    const p = await person({ page: true });
    fake.meta.failPhoto = { nth: 2, status: 500, error: { code: 1, message: 'Please reduce the amount of data' } };
    const pub = await p.make({ media: [{ id: await p.upload('#a11') }, { id: await p.upload('#1a1') }] });
    const half = (await p.call('POST', `/publications/${pub.id}/publish`, {})).body;
    expect(half.status).toBe('partially_completed');
    expect(half.error).toMatch(/Subí 1 de 2 fotos/);
    expect(half.media.map((m: { uploaded: boolean }) => m.uploaded)).toEqual([true, false]);
    expect(fake.meta.posts).toHaveLength(0);
    const done = (await p.call('POST', `/publications/${pub.id}/publish`, {})).body;
    expect(done.status).toBe('published');
    expect(fake.meta.seen).toBe(3);
    expect(fake.meta.posts).toMatchObject([{ photos: ['ph1', 'ph2'] }]);
  });

  it('pressing twice, or a lost answer, publishes it once', async () => {
    const p = await person({ page: true });
    const pub = await p.make();
    const both = await Promise.all([1, 2, 3].map(() => p.call('POST', `/publications/${pub.id}/publish`, { version: 1 })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(fake.meta.posts).toHaveLength(1);
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).status).toBe(409);

    // Nor a little apart, and nobody is told that something failed.
    for (let i = 1; i <= 12; i++) {
      const one = await p.make({ text: `Vuelta ${i}` });
      const presses = await Promise.all([0, 1, 2].map(async (n) => (await new Promise((r) => setTimeout(r, n * i * 3)), p.call('POST', `/publications/${one.id}/publish`, { version: 1 }))));
      expect(presses.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    }
    expect(fake.meta.posts).toHaveLength(13);
    expect(await prisma.approval.count({ where: { status: { not: 'executed' } } })).toBe(0);
    expect(await prisma.notification.count({ where: { title: 'Una acción aprobada falló' } })).toBe(0);

    // The same text again is asked about first.
    const same = await p.make({ text: '¡Hola! 🎉  Nuevo horario.' });
    const again = await p.call('POST', `/publications/${same.id}/publish`, {});
    expect(again).toMatchObject({ status: 409, body: { error: 'duplicate' } });
    expect((await p.call('POST', `/publications/${same.id}/publish`, { again: true })).body.status).toBe('published');

    fake.meta.loseAnswer = true;
    const lost = await p.make({ text: 'Otra cosa' });
    expect((await p.call('POST', `/publications/${lost.id}/publish`, {})).body).toMatchObject({ status: 'published', verifiedBy: 'api' });
    expect(fake.meta.posts.filter((x) => x.message === 'Otra cosa')).toHaveLength(1);
  });

  it('says exactly which permission is missing, before trying', async () => {
    const p = await person({ page: true });
    const pub = await p.make();
    const reason = async () => (await p.call('POST', `/publications/${pub.id}/check`)).body.check;
    fake.meta.scopes = ['pages_show_list'];
    expect(await reason()).toMatchObject({ capabilities: ['permission_required'], fix: 'connect_page', reason: expect.stringMatching(/pages_read_engagement, pages_manage_posts/) });
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).body).toMatchObject({ error: 'needs_connect_page' });
    fake.meta.scopes = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
    fake.meta.tasks = ['MODERATE'];
    expect((await reason()).reason).toMatch(/no puede crear contenido/);
    await prisma.connectorAccount.update({ where: { id: p.connector!.id }, data: { permissions: { read: true, action: false } } });
    expect((await reason()).fix).toBe('page_actions');
    await prisma.connectorAccount.delete({ where: { id: p.connector!.id } });
    expect(await reason()).toMatchObject({ capabilities: ['permission_required', 'user_assisted_only'], way: 'by_hand' });
    expect(fake.meta.posts).toHaveLength(0);
    expect((await p.call('GET', `/publications/${pub.id}`)).body.status).toBe('draft_created');
  });

  it('explains what Meta refuses, and never calls it published', async () => {
    const p = await person({ page: true });
    fake.meta.failPost = { status: 400, error: { code: 506, message: 'Duplicate status message' } };
    const pub = await p.make();
    const r = (await p.call('POST', `/publications/${pub.id}/publish`, {})).body;
    expect(r).toMatchObject({ status: 'failed', postId: null, publishedAt: null });
    expect(r.error).toMatch(/igual a la última/);
  });
});

describe('approval', () => {
  it('what the assistant asks for waits, and a change makes it ask again', async () => {
    const p = await person({ page: true });
    const pub = await p.make({ media: [{ id: await p.upload() }], category: 'promotion' });
    const { approval, publication } = await proposePublication(p.user.id, pub.id);
    expect(publication.status).toBe('waiting_approval');
    expect(approval).toMatchObject({ status: 'pending', risk: 'execute', payload: { pageId: 'p1', category: 'promotion', media: [{ sha256: expect.any(String) }] } });
    expect(fake.meta.photos).toHaveLength(0);
    await p.call('PATCH', `/publications/${pub.id}`, { text: 'Otro texto' });
    expect((await p.call('POST', `/approvals/${approval!.id}/approve`, { version: approval!.version })).status).toBe(409);
    const second = (await proposePublication(p.user.id, pub.id)).approval!;
    // Corrected on the card: what goes out is what was approved.
    const edited = (await p.call('PATCH', `/control/approvals/${second.id}`, { version: second.version, fields: { message: 'Texto final' } })).body;
    expect((await p.call('POST', `/publications/${pub.id}/publish`, { version: 2 })).status).toBe(409); // looking at the old text
    expect((await p.call('POST', `/approvals/${second.id}/approve`, { version: edited.version })).body.status).toBe('executed');
    expect(fake.meta.posts).toMatchObject([{ message: 'Texto final', photos: ['ph1'] }]);
    expect((await p.call('GET', `/publications/${pub.id}`)).body).toMatchObject({ status: 'published', text: 'Texto final' });
  });

  it('a bounded authorization covers its Page, kind, photos and number, and nothing else', async () => {
    const p = await person({ page: true });
    const promo = async (text: string, over: object = {}, photos = 1) => {
      const media = await Promise.all(Array.from({ length: photos }, (_, i) => p.upload(`#${text.length.toString(16).padStart(2, '0')}${i}`)));
      return p.make({ text, category: 'promotion', media: media.map((id) => ({ id })), ...over });
    };
    const first = await promo('Oferta uno');
    const { approval } = await proposePublication(p.user.id, first.id);
    const r = await p.call('POST', `/control/approvals/${approval!.id}/authorize`, { version: 1, maxCount: 10, perDay: 2, days: 8, conditions: { category: 'promotion', maxPhotos: 1 } });
    expect(r.body).toMatchObject({ approval: { status: 'executed' }, authorization: { target: 'p1', maxCount: 10, perDay: 2 } });
    const status = async (pub: { id: string }) => (await proposePublication(p.user.id, pub.id)).publication.status;
    expect(await status(await promo('Oferta de dos'))).toBe('published');
    expect(await status(await promo('Una noticia', { category: 'news' }))).toBe('waiting_approval');
    expect(await status(await promo('Con más fotos aún', {}, 2))).toBe('waiting_approval');
    expect(await status(await promo('En la otra Página hoy', { destination: { type: 'facebook_page', id: 'p2', name: 'Otra Página' } }))).toBe('waiting_approval');
    expect(await status(await promo('Oferta número tres ya'))).toBe('published');
    expect(await status(await promo('Oferta de más para hoy mismo'))).toBe('waiting_approval'); // two a day
    await prisma.approval.updateMany({ where: { authorizationId: { not: null } }, data: { decidedAt: new Date(Date.now() - 25 * 3600_000) } });
    await p.call('DELETE', `/control/authorizations/${r.body.authorization.id}`);
    expect(await status(await promo('Después de quitar la autorización'))).toBe('waiting_approval');
    expect(fake.meta.posts).toHaveLength(3);
  });

  it('with everything stopped, nothing goes out and what was waiting for the browser is let go', async () => {
    const p = await person({ browser: true });
    const pub = await p.group();
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).body.status).toBe('ready_to_publish');
    await p.call('POST', '/control/stop');
    expect((await p.call('GET', `/publications/${pub.id}`)).body.status).toBe('draft_created');
    expect((await p.work()).publication).toBeNull();
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).status).toBe(423);
  });
});

describe('a group or the profile, in the person’s browser', () => {
  it('without the extension it does not pretend: it says what is missing and leaves it ready to copy', async () => {
    const p = await person();
    const pub = await p.group();
    expect(pub.destination.url).toBe(GROUP);
    const { check } = (await p.call('POST', `/publications/${pub.id}/check`)).body;
    expect(check).toMatchObject({ way: 'by_hand', fix: 'connect_extension', capabilities: ['user_assisted_only', 'permission_required'] });
    expect(check.capabilities.join()).not.toMatch(/api/);
    expect(await p.call('POST', `/publications/${pub.id}/publish`, {})).toMatchObject({ status: 409, body: { error: 'needs_connect_extension' } });
    // The person did it by hand and says so: it is their word.
    expect((await p.call('POST', `/publications/${pub.id}/confirm`, { published: true })).body).toMatchObject({ status: 'published', verifiedBy: 'person' });

    const old = await person({ browser: '1.2.0' });
    expect((await old.call('POST', `/publications/${(await old.group()).id}/check`)).body.check.fix).toBe('update_extension');
    const place = await p.make({ destination: { type: 'other', name: 'El tablón del barrio' } });
    expect((await p.call('POST', `/publications/${place.id}/check`)).body.check.capabilities).toContain('unsupported');
  });

  it('"publish now" hands the exact text and photos to the extension, once, and ends when it sees it', async () => {
    const p = await person({ browser: true });
    const pub = await p.group({ media: [{ id: await p.upload() }, { id: await p.upload('#0f0') }] });
    expect((await p.call('POST', `/publications/${pub.id}/check`)).body.check).toMatchObject({ way: 'browser', ready: true, needsComputer: true, capabilities: ['authorized_browser_assistance'] });
    expect((await p.work()).publication).toBeNull(); // nobody has pressed anything
    const ready = (await p.call('POST', `/publications/${pub.id}/publish`, { version: 1 })).body;
    expect(ready.status).toBe('ready_to_publish');
    expect(await prisma.approval.findFirst()).toMatchObject({ action: 'facebook_browser.publish', risk: 'execute', status: 'approved', authorizationId: null });

    const [a, b] = await Promise.all([p.work(), p.work({ lastPublication: undefined })]);
    const job = a.publication ?? b.publication;
    expect(job).toMatchObject({ id: pub.id, mode: 'publish', text: '¡Hola! 🎉\n\nNuevo horario.', destination: { type: 'facebook_group', url: GROUP } });
    expect(job.photos).toHaveLength(2);
    const file = await app.inject({ url: job.photos[0].url });
    expect(file.headers['content-type']).toBe('image/jpeg');
    expect((await p.work({ lastPublication: pub.id })).publication).toBeNull();

    await p.ext('POST', `/publications/${pub.id}/result`, { outcome: 'published', postUrl: `${GROUP}/posts/123` });
    expect((await p.call('GET', `/publications/${pub.id}`)).body).toMatchObject({ status: 'published', verifiedBy: 'screen', postUrl: `${GROUP}/posts/123` });
    expect((await prisma.approval.findFirstOrThrow()).status).toBe('executed');
  });

  it('one that got lost on the way is handed over again; one that was cut off is not', async () => {
    const p = await person({ browser: true });
    const pub = await p.group();
    await p.call('POST', `/publications/${pub.id}/publish`, {});
    expect((await p.work()).publication.id).toBe(pub.id);
    // The answer never got to the extension: it asks again without knowing it.
    expect((await p.work()).publication.id).toBe(pub.id);
    // It had it, and Chrome was closed.
    await prisma.publication.updateMany({ data: { leaseUntil: new Date(Date.now() - 1000) } });
    await recoverPublications();
    const r = (await p.call('GET', `/publications/${pub.id}`)).body;
    expect(r).toMatchObject({ status: 'user_assistance_required', verifiedBy: null });
    expect(r.note).toMatch(/No sé si llegó a salir/);
    expect((await p.work({ lastPublication: pub.id })).publication).toBeNull();
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).body.error).toBe('unknown_outcome');
    expect((await p.call('PATCH', `/publications/${pub.id}`, { text: 'x' })).status).toBe(409);
    await p.call('POST', `/publications/${pub.id}/confirm`, { published: false });
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).body.status).toBe('ready_to_publish');
  });

  it('prepare leaves it written and does not count as published', async () => {
    const p = await person({ browser: true });
    const pub = await p.make({ destination: { type: 'facebook_profile' } });
    expect((await p.call('POST', `/publications/${pub.id}/prepare`, {})).body).toMatchObject({ status: 'ready_to_publish', mode: 'prepare' });
    expect(await prisma.approval.count()).toBe(0);
    expect((await p.work()).publication).toMatchObject({ mode: 'prepare', destination: { url: 'https://www.facebook.com/' } });
    await p.ext('POST', `/publications/${pub.id}/result`, { outcome: 'prepared' });
    expect((await p.call('GET', `/publications/${pub.id}`)).body).toMatchObject({ status: 'user_assistance_required', publishedAt: null });
    // The person presses it in Facebook and the extension sees it.
    await p.ext('POST', `/publications/${pub.id}/result`, { outcome: 'published' });
    expect((await p.call('GET', `/publications/${pub.id}`)).body).toMatchObject({ status: 'published', verifiedBy: 'screen' });
  });

  it('what waits for the group’s admins, or was refused, is said as it is', async () => {
    const p = await person({ browser: true });
    const sent = await p.group();
    await p.call('POST', `/publications/${sent.id}/publish`, {});
    await p.work();
    await p.ext('POST', `/publications/${sent.id}/result`, { outcome: 'sent' });
    expect((await p.call('GET', `/publications/${sent.id}`)).body).toMatchObject({ status: 'partially_completed', publishedAt: null, note: expect.stringMatching(/administrador/) });
    const other = await p.group({ text: 'Otra' });
    await p.call('POST', `/publications/${other.id}/publish`, {});
    await p.work({ lastPublication: sent.id });
    await p.ext('POST', `/publications/${other.id}/result`, { outcome: 'not_done', code: 'checkpoint', detail: 'Facebook pide una comprobación.' });
    expect((await p.call('GET', `/publications/${other.id}`)).body).toMatchObject({ status: 'failed', error: 'Facebook pide una comprobación.' });
  });

  it('with the computer off it waits, and it does not come out a day later', async () => {
    const p = await person({ browser: true });
    await prisma.browserDevice.updateMany({ data: { lastSeenAt: new Date(Date.now() - 3600_000) } });
    const pub = await p.group();
    expect((await p.call('POST', `/publications/${pub.id}/check`)).body.check).toMatchObject({ ready: false, fix: 'open_computer', needsComputer: true });
    expect((await p.call('POST', `/publications/${pub.id}/publish`, {})).body.status).toBe('ready_to_publish');
    await prisma.publication.updateMany({ data: { leaseUntil: new Date(Date.now() - 1) } });
    await recoverPublications();
    expect((await p.work()).publication).toBeNull();
    expect((await p.call('GET', `/publications/${pub.id}`)).body.error).toMatch(/no publiqué nada/);
  });
});

describe('fifty people at once', () => {
  it('each one with their photos, their publications and nobody else’s', async () => {
    const people = await Promise.all(Array.from({ length: 50 }, () => person({ page: true })));
    const color = (i: number) => `#${(i * 5 + 3).toString(16).padStart(2, '0')}4488`;
    const pubs = await Promise.all(people.map(async (p, i) => p.make({ text: `Soy ${i}`, media: [{ id: await p.upload(color(i)) }] })));
    const done = await Promise.all(people.map((p, i) => p.call('POST', `/publications/${pubs[i].id}/publish`, {})));
    expect(done.every((r) => r.body.status === 'published')).toBe(true);
    expect(new Set(fake.meta.posts.map((x) => x.message)).size).toBe(50);

    for (const [i, p] of people.entries()) {
      const next = pubs[(i + 1) % 50];
      const mine = (await p.call('GET', '/media')).body.media as { id: string }[];
      expect(mine.map((m) => m.id)).toEqual([pubs[i].media[0].id]);
      const foreign = next.media[0].id;
      const tries = await Promise.all([p.call('GET', `/media/${foreign}`), p.call('DELETE', `/media/${foreign}`), p.call('POST', '/publications', { text: 'x', media: [{ id: foreign }] }), p.call('GET', `/publications/${next.id}`), p.call('POST', `/publications/${next.id}/publish`, {}), p.call('PATCH', `/publications/${next.id}`, { text: 'x' })]);
      expect(tries.map((t) => t.status)).toEqual([404, 404, 404, 404, 404, 404]);
    }
    expect(await prisma.mediaAsset.count()).toBe(50);
  }, 60_000);
});
