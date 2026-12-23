import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { runAgent } from '../../src/agent/runner.ts';
import { setProviderOverride } from '../../src/ai/index.ts';
import { toAnthropicMessages } from '../../src/ai/providers/anthropic.ts';
import { OllamaProvider } from '../../src/ai/providers/ollama.ts';
import { OpenAiCompatibleProvider } from '../../src/ai/providers/openai.ts';
import { maxCostMicros } from '../../src/ai/pricing.ts';
import type { AiProvider, ChatRequest, ChatResponse } from '../../src/ai/types.ts';
import { setGraphBase } from '../../src/connectors/facebook.ts';
import { prisma } from '../../src/db.ts';
import { encryptJson } from '../../src/lib/crypto.ts';
import { askedFor } from '../../src/services/intent.ts';
import { saveMedia } from '../../src/services/media.ts';
import { createUser, makeApp, mockServer, pairBrowser, resetDb, sendJson } from '../helpers.ts';
import { photo, pretendMeta } from '../fixtures.ts';

let app: FastifyInstance;
beforeAll(async () => void (app = await makeApp()));
afterAll(() => app.close());
beforeEach(resetDb);
afterEach(() => setProviderOverride(null));

/** Calls the tool once with what the test says and then answers. Keeps every request. */
function model(input: Record<string, unknown> | null) {
  const requests: ChatRequest[] = [];
  const say = (text: string, toolCalls: ChatResponse['toolCalls'] = []): ChatResponse => ({ text, toolCalls, stopReason: toolCalls.length ? 'tool_use' : 'end', usage: { inputTokens: 1, outputTokens: 1 }, model: 's' });
  let called = false;
  const p: AiProvider = {
    kind: 'scripted', model: 's', external: false,
    async chat(req) {
      requests.push(structuredClone(req));
      if (called || !input) return say('Listo.');
      called = true;
      return say('', [{ id: 'c1', name: 'prepare_publication', input }]);
    },
  };
  return { p, requests, answer: () => requests.at(-1)!.messages.findLast((m) => m.role === 'tool')!.content };
}

async function person() {
  const u = await createUser();
  const conversation = await prisma.conversation.create({ data: { userId: u.user.id, title: 'Prueba' } });
  const say = (words: string, input: Record<string, unknown> | null, mediaIds: string[] = []) => {
    const m = model(input);
    return runAgent({ userId: u.user.id, input: words, trigger: 'chat', conversationId: conversation.id, mediaIds }, m.p).then((r) => ({ ...m, r }));
  };
  const last = () => prisma.publication.findFirst({ orderBy: { createdAt: 'desc' }, include: { media: { orderBy: { position: 'asc' } } } });
  return { ...u, conversation, say, last };
}
const group = { type: 'facebook_group', url: 'https://www.facebook.com/groups/ventas' };

describe('how far the person’s words go', () => {
  it.each([
    ['Escribe una publicación sobre mis bicicletas', 'draft'],
    ['Redáctame una publicación para mi Página, sin publicarla', 'draft'],
    ['Prepara esta publicación en mi grupo', 'prepare'],
    ['Déjala lista en Facebook', 'prepare'],
    ['No la publiques todavía, solo prepárala', 'prepare'],
    ['Publica esto ahora en mi Página', 'publish'],
    ['publícala', 'publish'],
    ['Quiero que publiques estas fotos en el grupo de ventas', 'publish'],
    ['Súbelas a mi página', 'publish'],
    ['Write a post about my bikes', 'draft'],
    ['Publish this now', 'publish'],
    ["Don't publish it yet, prepare it", 'prepare'],
  ])('%s → %s', (words, intent) => expect(askedFor(words)).toBe(intent));
});

describe('photos in the chat', () => {
  it('the model sees the pictures, knows their ids, and goes on seeing the last ones', async () => {
    const { user, conversation, say } = await person();
    const [a, b] = [await saveMedia(user.id, 'cuna.jpg', await photo('#c33')), await saveMedia(user.id, 'lado.png', await photo('#3c3', 'png'))];
    const first = await say('Mira estas fotos', null, [b.id, a.id]);
    const seen = first.requests[0]!.messages.at(-1)!;
    expect(seen.images).toHaveLength(2);
    expect(Buffer.from(seen.images![0]!.data, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8'); // a JPEG, not a name
    expect(seen.content).toMatch(new RegExp(`Mira estas fotos[\\s\\S]*${b.id}: «lado\\.png»[\\s\\S]*${a.id}: «cuna\\.jpg»`));
    expect(await prisma.messageMedia.findMany({ orderBy: { position: 'asc' }, select: { assetId: true } })).toEqual([{ assetId: b.id }, { assetId: a.id }]);

    const second = await say('¿Y de qué color es?', null);
    expect(second.requests[0]!.messages[0]!.images).toHaveLength(2);
    const c = await saveMedia(user.id, 'otra.jpg', await photo('#33c'));
    const third = await say('Mejor esta', null, [c.id]);
    expect(third.requests[0]!.messages.filter((m) => m.images).map((m) => m.images!.length)).toEqual([1]);
    expect(third.requests[0]!.messages[0]!.content).toContain(a.id); // the old ones are still named

    const { auth } = await createUser();
    expect((await app.inject({ method: 'POST', url: `/api/conversations/${conversation.id}/messages`, headers: auth, payload: { content: '', mediaIds: [a.id] } })).statusCode).toBe(404);
  });

  it('nobody can attach somebody else’s photo', async () => {
    const one = await person();
    const other = await person();
    const theirs = await saveMedia(other.user.id, 'x.jpg', await photo());
    const token = one.auth;
    const send = (payload: object) => app.inject({ method: 'POST', url: `/api/conversations/${one.conversation.id}/messages`, headers: token, payload });
    expect((await send({ content: 'hola', mediaIds: [theirs.id] })).statusCode).toBe(404);
    expect((await send({ content: '  ' })).statusCode).toBe(400);
    // Nor can the model, by asking for it.
    const r = await one.say('Prepara una publicación', { text: 'Hola', intent: 'draft', photos: [{ id: theirs.id }] });
    expect(r.answer()).toMatch(/^Error/);
    expect(await prisma.publication.count()).toBe(0);
  });

  it('each provider gets them in its own way, and one that cannot see is told so', async () => {
    const image = { mimeType: 'image/jpeg', data: 'QUJD' };
    const messages = [{ role: 'user' as const, content: 'Mira', images: [image] }];
    expect(toAnthropicMessages(messages)[0]!.content).toEqual([{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } }, { type: 'text', text: 'Mira' }]);

    let capabilities = ['completion'];
    const srv = await mockServer((req, res) => {
      if (req.url === '/api/show') return sendJson(res, 200, { capabilities });
      if (req.url === '/api/chat') return sendJson(res, 200, { message: { content: 'ok' }, done: true });
      const pictures = req.body.includes('image_url');
      return pictures ? sendJson(res, 400, { error: 'image input is not supported' }) : sendJson(res, 200, { choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] });
    });
    try {
      const ollama = new OllamaProvider(srv.url, 'm', false);
      const sent = async () => {
        await ollama.chat({ system: 's', messages });
        return srv.requests.findLast((r) => r.url === '/api/chat')!.json().messages[1];
      };
      expect((await sent()).content).toMatch(/no puede verlas/);
      capabilities = ['completion', 'vision'];
      expect(await sent()).toEqual({ role: 'user', content: 'Mira', images: ['QUJD'] });
      const openai = new OpenAiCompatibleProvider(srv.url, null, 'm', true);
      expect((await openai.chat({ system: 's', messages })).text).toBe('ok');
      expect(srv.requests.at(-1)!.body).toMatch(/no puede verlas/);
    } finally {
      await srv.close();
    }
    // A picture is reserved in the budget by what it costs and not by its bytes.
    const price = { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } as never;
    const big = { system: 's', messages: [{ role: 'user' as const, content: 'Mira', images: [{ ...image, data: 'A'.repeat(400_000) }] }] };
    expect(maxCostMicros(price, big, 10)).toBeLessThan(maxCostMicros(price, { ...big, messages: [{ role: 'user', content: 'A'.repeat(20_000) }] }, 10));
  });
});

describe('publications from the chat', () => {
  it('writing a post makes a draft with the photos, whatever the model wants to do', async () => {
    const { user, conversation, auth, say, last } = await person();
    const m = await saveMedia(user.id, 'cuna.jpg', await photo());
    const r = await say('Escribe una publicación para el grupo https://www.facebook.com/groups/ventas', { text: 'Vendo cuna 🎉\n\n40 USD', destination: group, intent: 'publish', category: 'promotion' }, [m.id]);
    expect(r.answer()).toMatch(/BORRADOR[\s\S]*no lo ha pedido con sus palabras/);
    expect(await last()).toMatchObject({ status: 'media_ready', createdBy: 'agent', category: 'promotion', destinationUrl: 'https://www.facebook.com/groups/ventas', text: 'Vendo cuna 🎉\n\n40 USD', media: [{ assetId: m.id }] });
    expect(await prisma.approval.count()).toBe(0);
    const seen = (await app.inject({ url: `/api/conversations/${conversation.id}`, headers: auth })).json();
    expect(seen.publications).toHaveLength(1);
    expect(seen.messages[0].media[0].thumbUrl).toMatch(/^\/api\/media\/.*&s=/);
    expect(JSON.stringify(seen)).not.toMatch(/ffd8|base64/);
  });

  it('prepare goes to the browser by itself when it is there, and does not publish', async () => {
    const { auth, say, last } = await person();
    const b = await pairBrowser(app, auth);
    await app.inject({ method: 'POST', url: '/api/extension/work', headers: { ...b.headers, 'x-juanita-request': crypto.randomUUID() }, payload: { version: '1.3.0', origins: [] } });
    const r = await say('Prepárala en el grupo https://www.facebook.com/groups/ventas', { text: 'Vendo cuna', destination: group, intent: 'prepare' });
    expect(r.answer()).toMatch(/NO se publica/);
    expect(await last()).toMatchObject({ status: 'ready_to_publish', mode: 'prepare' });
    expect(await prisma.approval.count()).toBe(0);
  });

  it('publish waits for the person’s button, and with the Page of that name', async () => {
    const fake = await pretendMeta();
    setGraphBase(fake.server.url);
    try {
      const { user, auth, conversation, say, last } = await person();
      await prisma.connectorAccount.create({ data: { userId: user.id, type: 'facebook_pages', label: 'Meta', mode: 'oauth', status: 'connected', permissions: { read: true, action: true }, encryptedCredentials: encryptJson({ accessToken: 'user-token' }) } });
      const doubt = await say('Publica en mi Página', { text: 'Hola', destination: { type: 'facebook_page' }, intent: 'publish' });
      expect(doubt.answer()).toMatch(/Mi Negocio, Otra Página/);
      const r = await say('Publica «Hola a todos» en Mi Negocio', { text: 'Hola a todos', destination: { type: 'facebook_page', name: 'mi negocio' }, intent: 'publish' });
      expect(r.answer()).toMatch(/Publicar ahora[\s\S]*NO está publicada/);
      expect(r.r.run.status).toBe('awaiting_approval');
      expect(fake.meta.posts).toHaveLength(0);
      const p = (await last())!;
      expect(p).toMatchObject({ status: 'waiting_approval', destinationId: 'p1' });
      const done = await app.inject({ method: 'POST', url: `/api/publications/${p.id}/publish`, headers: auth, payload: { version: p.version } });
      expect(done.json()).toMatchObject({ status: 'published', verifiedBy: 'api' });
      expect((await prisma.agentRun.findUniqueOrThrow({ where: { id: r.r.run.id } })).status).toBe('completed');
      // The conversation knows it too.
      expect((await prisma.message.findFirstOrThrow({ where: { conversationId: conversation.id }, orderBy: { createdAt: 'desc' } })).content).toMatch(/✅ Publicado en Mi Negocio/);
    } finally {
      setGraphBase('https://graph.facebook.com');
      await fake.server.close();
    }
  });

  it('a second call for the same thing, or a change, keeps one publication', async () => {
    const { say, last } = await person();
    await say('Escribe una publicación', { text: 'Uno', destination: group, intent: 'draft' });
    await say('Escríbela otra vez', { text: 'Uno', destination: group, intent: 'draft' });
    const p = (await last())!;
    await say('Cámbiala', { text: 'Dos', intent: 'draft', publicationId: p.id });
    expect(await prisma.publication.findMany({ select: { text: true, destinationUrl: true } })).toEqual([{ text: 'Dos', destinationUrl: 'https://www.facebook.com/groups/ventas' }]);
  });
});
