import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { config } from '../../src/config.ts';
import { prisma } from '../../src/db.ts';
import { proposePublication, recoverPublications } from '../../src/services/publications.ts';
import { createUser, makeApp, resetDb, someAddress } from '../helpers.ts';
import { BOT_KEY, multipart, photo, pretendTelegram } from '../fixtures.ts';

/* Publishing in the person's Telegram channel with their bot. SIMULATED: Telegram is a pretend server. */

let app: FastifyInstance;
let fake: Awaited<ReturnType<typeof pretendTelegram>>;
const real = config.TELEGRAM_API_URL;
beforeAll(async () => void (app = await makeApp()));
afterAll(async () => {
  config.TELEGRAM_API_URL = real;
  await fake.server.close();
  await app.close();
});
beforeEach(async () => {
  await resetDb();
  await fake?.server.close();
  fake = await pretendTelegram();
  config.TELEGRAM_API_URL = fake.server.url;
});

async function person(connected = true) {
  const u = await createUser({ email: `${crypto.randomUUID()}@x.com` });
  const remoteAddress = someAddress();
  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, payload?: object) => {
    const r = await app.inject({ method, remoteAddress, url: `/api${path}`, headers: u.auth, payload });
    return { status: r.statusCode, body: r.json() };
  };
  const upload = async (color = '#c33') => {
    const m = multipart(`${color.slice(1)}.jpg`, await photo(color));
    return (await app.inject({ method: 'POST', remoteAddress, url: '/api/media', headers: { ...u.auth, ...m.headers }, payload: m.payload })).json().id as string;
  };
  const connect = (token = BOT_KEY) => call('POST', '/connectors', { type: 'telegram', label: 'Mi bot', mode: 'token', credentials: { token } });
  const id = connected ? ((await connect()).body.id as string) : '';
  if (connected) await call('POST', `/connectors/${id}/telegram/chats`, { name: '@dulcesdeana' });
  const make = async (over: object = {}) => (await call('POST', '/publications', { text: 'Galletas a 50 pesos', destination: { type: 'telegram_channel', id: '-1001' }, ...over })).body;
  return { ...u, call, upload, connect, id, make };
}

describe('connecting the bot', () => {
  it('takes the key out of the message of @BotFather, and never gives it back', async () => {
    const p = await person(false);
    const r = await p.connect(`Done! Congratulations on your new bot.\nUse this token to access the HTTP API:\n${BOT_KEY}\nKeep your token secure`);
    expect(r).toMatchObject({ status: 200, body: { type: 'telegram', status: 'connected', permissions: { action: true }, config: { bot: { username: 'juanita_ana_bot' } } } });
    expect(JSON.stringify([r.body, (await p.call('GET', '/connectors')).body])).not.toContain(BOT_KEY);
    expect(JSON.stringify(await prisma.connectorAccount.findFirst())).not.toContain(BOT_KEY.split(':')[1]);
  });
  it('says what is wrong with a key that is not one, or that Telegram does not know', async () => {
    const p = await person(false);
    expect((await p.connect('hola, mi bot es @juanita')).body.message).toContain('no parece la clave');
    const r = await p.connect(`123456789:AAH${'other'.repeat(7)}`);
    expect(JSON.stringify(r.body)).toMatch(/no reconoce la clave/);
    expect(JSON.stringify(r.body)).not.toContain('AAHother');
  });
  it('finds the channels where the bot was put, also the private ones, and forgets the ones it left', async () => {
    const p = await person(false);
    const { id } = (await p.connect()).body;
    fake.tg.news = [
      { update_id: 7, my_chat_member: { chat: { id: -1002, type: 'channel', title: 'Ofertas privadas' } } },
      { update_id: 8, message: { chat: { id: 55, type: 'private' } } },
      { update_id: 9, channel_post: { chat: { id: -1001, type: 'channel', title: 'Dulces de Ana' } } },
    ];
    const chats = async () => (await p.call('POST', `/connectors/${id}/telegram/find`)).body.config.chats;
    expect((await chats()).map((c: { title: string; can: boolean }) => [c.title, c.can])).toEqual([['Ofertas privadas', true], ['Dulces de Ana', true]]);
    fake.tg.chats[1]!.member = { status: 'left' };
    fake.tg.chats[0]!.member = { status: 'administrator', can_post_messages: false };
    expect((await chats()).map((c: { title: string; can: boolean }) => [c.title, c.can])).toEqual([['Dulces de Ana', false]]);
  });
  it('explains an invitation link, and a channel where the bot is not', async () => {
    const p = await person();
    expect((await p.call('POST', `/connectors/${p.id}/telegram/chats`, { name: 'https://t.me/+AbCdEf' })).body.message).toContain('enlace de invitación');
    fake.tg.chats[0]!.member = { status: 'left' };
    expect((await p.call('POST', `/connectors/${p.id}/telegram/chats`, { name: 't.me/dulcesdeana' })).body.message).toContain('No veo a tu bot en @dulcesdeana');
  });
});

describe('publishing in a channel', () => {
  it('publishes a text, one photo and an album, only after "publish now"', async () => {
    const p = await person();
    const a = await p.make();
    expect(fake.tg.posts).toEqual([]);
    expect((await p.call('POST', `/publications/${a.id}/check`)).body.check).toMatchObject({ ready: true, way: 'api', needsComputer: false });
    expect((await p.call('POST', `/publications/${a.id}/publish`)).body).toMatchObject({ status: 'published', verifiedBy: 'api', postUrl: 'https://t.me/dulcesdeana/41' });
    const b = await p.make({ text: 'Con foto', media: [{ id: await p.upload('#111') }] });
    await p.call('POST', `/publications/${b.id}/publish`);
    const c = await p.make({ text: 'Con dos', media: [{ id: await p.upload('#222') }, { id: await p.upload('#333') }] });
    await p.call('POST', `/publications/${c.id}/publish`);
    expect(fake.tg.posts).toEqual([{ chat: '-1001', text: 'Galletas a 50 pesos', photos: 0 }, { chat: '-1001', text: 'Con foto', photos: 1 }, { chat: '-1001', text: 'Con dos', photos: 2 }]);
  });
  it('does not cut a text that does not fit with photos', async () => {
    const p = await person();
    const a = await p.make({ text: 'a'.repeat(1025), media: [{ id: await p.upload() }] });
    const r = await p.call('POST', `/publications/${a.id}/publish`);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('1024');
    expect(fake.tg.posts).toEqual([]);
  });
  it('says no when Telegram says no, and it can be tried again', async () => {
    const p = await person();
    const a = await p.make();
    fake.tg.fail = { status: 429, description: 'Too Many Requests: retry after 30', retry_after: 30 };
    expect((await p.call('POST', `/publications/${a.id}/publish`)).body).toMatchObject({ status: 'failed', error: 'Telegram pide ir más despacio: espera 30 segundos.' });
    fake.tg.fail = null;
    expect((await p.call('POST', `/publications/${a.id}/publish`)).body.status).toBe('published');
    expect(fake.tg.posts).toHaveLength(1);
  });
  it('does not send it twice when the answer is lost: it asks the person', async () => {
    const p = await person();
    const a = await p.make();
    fake.tg.loseAnswer = true;
    const r = (await p.call('POST', `/publications/${a.id}/publish`)).body;
    expect(r).toMatchObject({ status: 'user_assistance_required' });
    expect(r.note).toContain('Míralo en tu canal');
    fake.tg.loseAnswer = false;
    expect((await p.call('POST', `/publications/${a.id}/publish`)).body.message).toContain('Míralo en Telegram');
    expect(fake.tg.posts).toHaveLength(1);
    expect((await p.call('POST', `/publications/${a.id}/confirm`, { published: true })).body.status).toBe('published');
  });
  it('after a power cut in the middle it says that it does not know, unless nothing had been sent', async () => {
    const p = await person();
    const [a, b] = [await p.make(), await p.make({ text: 'Otra' })];
    const old = new Date(Date.now() - 3600_000);
    for (const [id, attemptedAt] of [[a.id, old], [b.id, null]] as const) await prisma.$executeRaw`UPDATE "Publication" SET status = 'publishing', way = 'api', mode = 'publish', "attemptedAt" = ${attemptedAt}, "updatedAt" = ${old} WHERE id = ${id}`;
    await recoverPublications();
    expect((await p.call('GET', `/publications/${a.id}`)).body.status).toBe('user_assistance_required');
    expect((await p.call('GET', `/publications/${b.id}`)).body.status).toBe('failed');
  });
  it('does not repeat the same in the same channel by itself, nor pass the limit of the day', async () => {
    const p = await person();
    const a = await p.make();
    await p.call('POST', `/publications/${a.id}/publish`);
    const b = await p.make();
    expect((await p.call('POST', `/publications/${b.id}/publish`)).status).toBe(409);
    await prisma.publication.updateMany({ data: { attemptedAt: new Date() } });
    const most = config.TELEGRAM_POSTS_PER_DAY;
    config.TELEGRAM_POSTS_PER_DAY = 1;
    const c = await p.make({ text: 'Otra cosa' });
    expect((await p.call('POST', `/publications/${c.id}/publish`)).status).toBe(429);
    config.TELEGRAM_POSTS_PER_DAY = most;
    expect(fake.tg.posts).toHaveLength(1);
  });
  it('nobody publishes in the channel of another person', async () => {
    await person();
    const other = await person(false);
    const r = await other.call('POST', '/publications', { text: 'Hola', destination: { type: 'telegram_channel', id: '-1001' } });
    expect(r.status).toBe(400);
    expect((await other.call('GET', '/destinations')).body.telegram).toEqual([]);
  });
});

describe('without asking each time', () => {
  it('goes out by itself only with the permission, an order to publish and nothing made up', async () => {
    const p = await person();
    const go = async (text: string, words: string) => (await proposePublication(p.user.id, (await p.make({ text })).id, { words })).publication.status;
    expect(await go('Galletas a 50 pesos', 'publica en mi canal galletas a 50 pesos')).toBe('waiting_approval');
    expect((await p.call('PUT', '/control/telegram', { perDay: 2, days: 30 })).body).toMatchObject({ on: true, perDay: 2 });
    expect((await p.call('GET', '/control')).body).toMatchObject({ telegram: { on: true }, authorizations: [] });
    expect(await go('Hay galletas a 50 pesos', 'publica en mi canal galletas a 50 pesos')).toBe('published');
    expect(await go('Hay galletas a 45 pesos', 'publica en mi canal que hay galletas')).toBe('waiting_approval');
    expect(await go('Tartas', 'escríbeme un texto de tartas')).toBe('waiting_approval');
    expect(await go('Flanes', 'manda al canal que hay flanes')).toBe('published');
    expect(await go('Panes', 'publica en telegram que hay panes')).toBe('waiting_approval'); // two a day
    await p.call('DELETE', '/control/telegram');
    expect((await p.call('GET', '/control')).body.telegram.on).toBe(false);
  });
});
