import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../../src/db.ts';
import { extractJson } from '../../src/ai/complete.ts';
import { setProviderOverride } from '../../src/ai/index.ts';
import type { AiProvider } from '../../src/ai/types.ts';
import { unknownNumbers } from '../../src/services/ads.ts';
import { createUser, makeApp, resetDb } from '../helpers.ts';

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
afterEach(() => setProviderOverride(null));

const person = async () => {
  const u = await createUser();
  await prisma.aiProviderConfig.create({ data: { userId: u.user.id, kind: 'ollama', label: 'Local', model: 's', external: false, isDefault: true } });
  return u;
};

/** Answers each call with the next text (the last one repeats) and records what the model was sent. */
function model(...texts: string[]) {
  const prompts: string[] = [];
  const provider: AiProvider = {
    kind: 'scripted', model: 's', external: false,
    chat: async (req) => {
      prompts.push(`${req.system}\n${JSON.stringify(req.messages)}`);
      return { text: texts[Math.min(prompts.length, texts.length) - 1]!, toolCalls: [], stopReason: 'end', usage: { inputTokens: 1, outputTokens: 1 }, model: 's' };
    },
  };
  setProviderOverride(() => provider);
  return prompts;
}
const BIKE = { title: 'Bicicleta de montaña rueda 26 con casco', description: 'Bicicleta de montaña con frenos nuevos.\n- Rueda 26\n- Incluye casco', category: 'Compra-venta > Bicicletas', facebook: '🚲 Vendo mi bicicleta por 120 USD. ¿Te interesa?' };
const ASK = { what: 'Bicicleta de montaña, rueda 26, frenos nuevos, con casco', price: '120 USD', place: 'Playa', contact: '5 555 1234' };

describe('classified ads', () => {
  const post = (url: string, auth: Record<string, string>, payload: object) => app.inject({ method: 'POST', url, headers: auth, payload });
  const list = async (auth: Record<string, string>) => (await app.inject({ method: 'GET', url: '/api/ads', headers: auth })).json();

  it('writes both versions from what the person said and never marks them as published', async () => {
    const { auth } = await person();
    const prompts = model(JSON.stringify(BIKE));
    const ad = (await post('/api/ads', auth, ASK)).json();
    expect(ad).toMatchObject({ title: BIKE.title, facebookText: BIKE.facebook, category: BIKE.category, revolicoAt: null, facebookAt: null });
    expect(ad.details).toBe('Bicicleta de montaña, rueda 26, frenos nuevos, con casco\nPrecio: 120 USD\nLugar: Playa\nContacto: 5 555 1234');
    expect(prompts[0]).toContain('No inventes precio');
    expect((await list(auth))[0].checks).toEqual({ unknownNumbers: [], similarTo: null });
  });

  it('points out numbers that the person never gave', async () => {
    const { auth } = await person();
    model(JSON.stringify({ ...BIKE, description: 'Apenas 6 meses de uso. Antes 200 USD. Llama al 55551234.' }));
    await post('/api/ads', auth, ASK);
    expect((await list(auth))[0].checks.unknownNumbers).toEqual(['200']);
  });

  it('asks once more when the model does not answer with an ad, then says so', async () => {
    const { auth } = await person();
    let prompts = model('Claro, aquí tienes', JSON.stringify(BIKE));
    expect((await post('/api/ads', auth, ASK)).statusCode).toBe(200);
    expect(prompts).toHaveLength(2);
    prompts = model('no');
    const bad = await post('/api/ads', auth, ASK);
    expect(bad.statusCode).toBe(502);
    expect(bad.json().message).toContain('Inténtalo otra vez');
    expect(prompts).toHaveLength(2);
    expect(await prisma.ad.count()).toBe(1);
  });

  it('warns about an ad that repeats one already on Revolico', async () => {
    const { auth } = await person();
    model(JSON.stringify(BIKE));
    const first = (await post('/api/ads', auth, ASK)).json();
    await post('/api/ads', auth, ASK);
    expect((await list(auth))[0].checks.similarTo).toBeNull();
    expect((await post(`/api/ads/${first.id}/published`, auth, { site: 'revolico', published: true })).json().revolicoAt).toBeTruthy();
    const [second, published] = await list(auth);
    expect(second.checks.similarTo).toBe(BIKE.title);
    expect(published.checks.similarTo).toBeNull();
    await post(`/api/ads/${first.id}/published`, auth, { site: 'revolico', published: false });
    expect((await list(auth))[0].checks.similarTo).toBeNull();
  });

  it('suggests replies to a buyer and reviews a pasted ad', async () => {
    const { auth } = await person();
    model(JSON.stringify(BIKE));
    const ad = (await post('/api/ads', auth, ASK)).json();
    model(JSON.stringify({ replies: [{ style: 'Firme', text: 'El precio es 120 USD, no puedo bajar a 90.' }, { style: 'Mala', text: 'Te la dejo en 75 USD.' }] }));
    const replies = (await post(`/api/ads/${ad.id}/reply`, auth, { message: '¿Me la dejas en 90?' })).json();
    expect(replies.map((r: { unknownNumbers: string[] }) => r.unknownNumbers)).toEqual([[], ['75']]);

    model(JSON.stringify({ level: 'danger', summary: 'Pide pago por adelantado.', signals: ['Pago por adelantado'], questions: ['¿Puedo verlo antes?'] }));
    const review = (await post('/api/ads/review', auth, { text: 'iPhone nuevo, solo hoy, paga antes y te lo envío' })).json();
    expect(review).toMatchObject({ level: 'danger', questions: ['¿Puedo verlo antes?'] });
    expect(review.signals).toContain('Pago por adelantado');
  });

  it("keeps each person's ads to themselves", async () => {
    const a = await person();
    const b = await person();
    model(JSON.stringify(BIKE));
    const ad = (await post('/api/ads', a.auth, ASK)).json();
    expect(await list(b.auth)).toEqual([]);
    for (const [url, body] of [[`/api/ads/${ad.id}/reply`, { message: 'hola' }], [`/api/ads/${ad.id}/published`, { site: 'facebook', published: true }]] as const) expect((await post(url, b.auth, body)).statusCode).toBe(404);
    await app.inject({ method: 'DELETE', url: `/api/ads/${ad.id}`, headers: b.auth });
    expect(await prisma.ad.count()).toBe(1);
  });
});

describe('text helpers', () => {
  it('recognises the same number written in another way', () => {
    expect(unknownNumbers('Precio 12.000 CUP, tel. 55551234, 3 piezas', 'vale 12000 CUP, llamar al 5 555 1234')).toEqual([]);
    expect(unknownNumbers('Año 2015, 45 km', 'coche del 2015')).toEqual(['45']);
  });

  it('reads JSON whose strings contain raw line breaks', () => {
    expect(extractJson('Aquí tienes:\n```json\n{\n "a": "uno\n- dos \\"tres\\"",\n "b": [1]\n}\n```')).toEqual({ a: 'uno\n- dos "tres"', b: [1] });
    expect(extractJson('sin datos')).toBeNull();
  });
});
