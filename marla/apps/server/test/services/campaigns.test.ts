import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { setProviderOverride } from '../../src/ai/index.ts';
import type { AiProvider } from '../../src/ai/types.ts';
import { config } from '../../src/config.ts';
import { setGraphBase } from '../../src/connectors/facebook.ts';
import { prisma } from '../../src/db.ts';
import { encryptJson } from '../../src/lib/crypto.ts';
import { askedFor, mentionsTelegram, onlyStatus, ordersCampaign, ordersTelegram, speaksOfCampaign } from '../../src/services/intent.ts';
import { saveMedia } from '../../src/services/media.ts';
import { createMission } from '../../src/services/missions/index.ts';
import { advanceMission } from '../../src/services/missions/run.ts';
import { setMissionWaker } from '../../src/services/missions/wake.ts';
import { createUser, makeApp, pairBrowser, resetDb, someAddress } from '../helpers.ts';
import { BOT_KEY, photo, pretendMeta, pretendTelegram } from '../fixtures.ts';

/* The same thing in several places, with one order and one yes. SIMULATED: Telegram and Meta are pretend servers, and
 * the model and the browser are played by the test. */

let app: FastifyInstance;
let telegram: Awaited<ReturnType<typeof pretendTelegram>>;
let meta: Awaited<ReturnType<typeof pretendMeta>>;
const real = config.TELEGRAM_API_URL;
const woken = new Set<string>();
async function settle() {
  while (woken.size) {
    const [id] = woken;
    woken.delete(id!);
    await advanceMission(id!);
  }
}
beforeAll(async () => {
  app = await makeApp();
  setMissionWaker(async (id) => void woken.add(id));
});
afterAll(async () => {
  setMissionWaker(null);
  config.TELEGRAM_API_URL = real;
  setGraphBase('https://graph.facebook.com');
  await Promise.all([telegram.server.close(), meta.server.close()]);
  await app.close();
});
beforeEach(async () => {
  woken.clear();
  await resetDb();
  await Promise.all([telegram?.server.close(), meta?.server.close()]);
  [telegram, meta] = [await pretendTelegram(), await pretendMeta()];
  config.TELEGRAM_API_URL = telegram.server.url;
  setGraphBase(meta.server.url);
});
afterEach(() => setProviderOverride(null));

/** The planner says these steps, and the writer puts in each place its own words. */
function model(steps: object[], text: (place: string, line: string) => string = (place) => `Texto de ${place}: galletas a 50 pesos`) {
  const prompts: string[] = [];
  let images = 0;
  setProviderOverride(
    (): AiProvider => ({
      kind: 'scripted',
      model: 's',
      external: false,
      chat: async (req) => {
        const prompt = req.messages.map((x) => x.content).join('\n');
        prompts.push(prompt);
        images += req.messages.flatMap((x) => x.images ?? []).length;
        const plans = req.system.includes('Eres la planificadora');
        const places = [...prompt.matchAll(/^(s\d+) = (.*)$/gm)];
        const answer = plans ? { title: 'Campaña de galletas', understanding: 'Entendido.', steps, unsupported: [] } : { missing: '', versions: places.map(([, place, line]) => ({ place, text: text(place!, line!) })) };
        return { text: JSON.stringify(answer), toolCalls: [], stopReason: 'end', usage: { inputTokens: 100, outputTokens: 20 }, model: 's' };
      },
    }),
  );
  return { prompts, seen: () => images };
}

const GROUPS = ['Ventas Holguín', 'Revolico Holguín', 'Cocina Cubana'];
async function person(opts: { telegram?: boolean; page?: boolean; whatsapp?: boolean; facebook?: boolean } = {}) {
  const u = await createUser({ email: `${crypto.randomUUID()}@x.com` });
  await prisma.aiProviderConfig.create({ data: { userId: u.user.id, kind: 'ollama', label: 'Local', model: 's', external: false, isDefault: true } });
  const b = await pairBrowser(app, u.auth);
  const remoteAddress = someAddress();
  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, payload?: object) => {
    const r = await app.inject({ method, remoteAddress, url: `/api${path}`, headers: u.auth, payload });
    await settle();
    return { status: r.statusCode, body: r.json() };
  };
  const ext = async (path: string, payload: object) => {
    const r = await app.inject({ method: 'POST', remoteAddress, url: `/api/extension${path}`, headers: { ...b.headers, 'x-juanita-request': crypto.randomUUID() }, payload });
    if (r.statusCode !== 200) throw new Error(r.body);
    await settle();
    return r.json();
  };
  const work = () => ext('/work', { version: '1.10.0', origins: ['https://web.whatsapp.com/*', 'https://www.facebook.com/*'], publishes: true });
  await work();
  await prisma.facebookGroup.createMany({ data: GROUPS.map((name, i) => ({ userId: u.user.id, name, url: `https://www.facebook.com/groups/g${i}`, membership: 'member' })) });
  let connector = '';
  if (opts.telegram !== false) {
    connector = (await call('POST', '/connectors', { type: 'telegram', label: 'Bot', mode: 'token', credentials: { token: BOT_KEY } })).body.id;
    await call('POST', `/connectors/${connector}/telegram/chats`, { name: '@dulcesdeana' });
  }
  if (opts.page) await prisma.connectorAccount.create({ data: { userId: u.user.id, type: 'facebook_pages', label: 'Meta', mode: 'oauth', status: 'connected', permissions: { read: true, action: true, ai: true }, encryptedCredentials: encryptJson({ accessToken: 't' }) } });
  if (opts.whatsapp !== false) await call('PUT', '/control/whatsapp', { write: true, statuses: true, perDay: 10, days: 30 });
  if (opts.facebook) await call('PUT', '/control/facebook-auto', { places: ['groups', 'profile', 'pages'], perDay: 5, days: 30 });
  const order = async (goal: string, photos: string[] = []) => {
    const m = await createMission(u.user.id, { goal, origin: 'web', photos });
    await settle();
    return m.id;
  };
  const get = async (id: string) => (await call('GET', `/control/missions/${id}`)).body;
  const pending = () => prisma.approval.findMany({ where: { userId: u.user.id, status: 'pending' }, orderBy: { createdAt: 'asc' } });
  /** The browser publishes in groups and uploads statuses until nothing is left. Gives back what it did. */
  const browser = async (outcome: object = { outcome: 'published', verified: true }) => {
    const did: string[] = [];
    let last: string | undefined;
    for (let i = 0; i < 20; i++) {
      const r = await ext('/work', { version: '1.10.0', origins: ['https://web.whatsapp.com/*', 'https://www.facebook.com/*'], publishes: true, last });
      if (r.job) {
        last = r.job.id;
        // Allowing Facebook also notes their groups: here that page does not open.
        if (r.job.kind === 'status') did.push(`status: ${r.job.payload.text}`);
        await ext(`/jobs/${r.job.id}/result`, r.job.kind === 'status' ? { ok: true, value: 'sent' } : { ok: false, error: 'No abre' });
      } else if (r.publication) {
        did.push(`post: ${r.publication.text}`);
        await ext(`/publications/${r.publication.id}/result`, outcome);
      } else break;
    }
    return did;
  };
  const picture = async (color = '#c33') => (await saveMedia(u.user.id, 'foto.jpg', await photo(color))).id;
  return { ...u, call, ext, order, get, pending, browser, picture, connector };
}
const tg = (over = {}) => ({ kind: 'publish_telegram', title: 'Publicar en el canal', connector: 't1', ...over });
const status = (over = {}) => ({ kind: 'status_whatsapp', title: 'Subir tu estado', ...over });
const group = (code = 'g1', place = 'ventas holguín') => ({ kind: 'publish_facebook', title: 'Publicar en el grupo', connector: code, place });
const think = { kind: 'think', title: 'Escribir la publicación', instructions: 'Escribe el anuncio.' };
const form = (a: { payload: unknown }) => (a.payload as { form: { ref: string; name: string; value: string }[] }).form;
const kinds = (m: { steps: { kind: string }[] }) => m.steps.map((s) => s.kind);

describe('what the person says', () => {
  const all = (f: (t: string) => boolean, yes: string[], not: string[]) => {
    for (const t of yes) expect([t, f(t)]).toEqual([t, true]);
    for (const t of not) expect([t, f(t)]).toEqual([t, false]);
  };
  it('knows a campaign, and an order to make one', () => {
    all(speaksOfCampaign, ['Haz una campaña de mis galletas', 'lanza la campana', 'haz una campana de mis tartas', 'launch a campaign for my cookies', 'prepara una campania', 'CAMPAÑA de navidad'], ['vendo una campana de cocina', 'publica la campana extractora', 'acampar en la playa']);
    all(ordersCampaign, ['Haz una campaña de mis galletas a 50 pesos', 'lanza una nueva campaña', 'quiero una campaña para el día de las madres', 'hazme una campaña', 'crea la campaña de navidad'], ['dame ideas para una campaña', '¿cómo va la campaña?', 'mira la campaña de otros']);
    expect(askedFor('lanza la campaña de galletas')).toBe('publish');
    expect(askedFor('haz una campaña de galletas')).not.toBe('publish');
  });
  it('knows their Telegram channel from the ones of WhatsApp or the television', () => {
    all(mentionsTelegram, ['publica en mi canal', 'súbelo a telegram', 'manda al canal que hay pan', 'en Telegran también'], ['publica en mi canal de WhatsApp', 'mira el canal de TV', 'mi estado']);
    all(ordersTelegram, ['publica en mi canal que hay pan', 'manda al canal que hay pan'], ['mira qué hay en telegram', 'escríbeme un texto para telegram']);
    expect(onlyStatus('publica en mi estado y en telegram', '')).toBe(false);
  });
});

describe('one order for several places', () => {
  it('writes a text for each place, asks once, and publishes in all of them exactly what was approved', async () => {
    const p = await person();
    const ai = model([think, group(), status(), tg()]);
    const id = await p.order('Haz una campaña de mis galletas a 50 pesos en el grupo ventas holguín, en mi estado y en mi canal');
    let m = await p.get(id);
    expect(kinds(m)).toEqual(['campaign', 'publish_telegram', 'publish_facebook', 'status_whatsapp']);
    expect(ai.prompts).toHaveLength(2); // one to plan and one to write everything
    expect(m).toMatchObject({ status: 'waiting_approval', waitReason: 'approval' });
    const [a, ...more] = await p.pending();
    expect(more).toEqual([]);
    expect(a).toMatchObject({ action: 'campaign.publish', title: 'Publicar la campaña en 3 sitios' });
    expect(form(a!).map((f) => f.name)).toEqual(['Telegram: Dulces de Ana', 'Grupo Ventas Holguín', 'Tu estado de WhatsApp']);
    expect(telegram.tg.posts).toEqual([]);

    // They correct one of them, and leave another one out.
    const [t, g] = form(a!);
    const edited = await p.call('PATCH', `/control/approvals/${a!.id}`, { version: a!.version, fields: { [t!.ref]: 'Galletas de coco a 50 pesos 🍪' } });
    expect(edited.status).toBe(200);
    expect((await p.call('POST', `/control/approvals/${a!.id}/approve`, { version: a!.version })).status).toBe(409); // not the one that they saw
    expect((await p.call('POST', `/control/approvals/${a!.id}/approve`, { version: edited.body.version })).status).toBe(200);
    expect(telegram.tg.posts).toEqual([{ chat: '-1001', text: 'Galletas de coco a 50 pesos 🍪', photos: 0 }]);
    expect(await p.browser()).toEqual([`post: ${g!.value}`, 'status: Texto de s3: galletas a 50 pesos']);
    m = await p.get(id);
    expect(m.status).toBe('completed');
    expect(m.result).toContain('Publicado en Dulces de Ana. Telegram la aceptó.');
    expect(m.result).toContain('Galletas de coco a 50 pesos');
    expect(m.items).toContainEqual({ title: 'Ver la publicación en Dulces de Ana', url: 'https://t.me/dulcesdeana/41' });
    expect(await p.pending()).toEqual([]);
    expect(await prisma.approval.count({ where: { missionId: id, status: 'executed' } })).toBe(4);
  });

  it('leaves out the places whose text was emptied, and that is a finished campaign', async () => {
    const p = await person();
    model([group(), tg()]);
    const id = await p.order('Haz una campaña de mis galletas a 50 pesos en ventas holguín y mi canal');
    const [a] = await p.pending();
    const e = await p.call('PATCH', `/control/approvals/${a!.id}`, { version: a!.version, fields: { [form(a!)[1]!.ref]: '' } });
    await p.call('POST', `/control/approvals/${a!.id}/approve`, { version: e.body.version });
    const m = await p.get(id);
    expect(m.steps.map((s: { status: string }) => s.status)).toEqual(['completed', 'completed', 'cancelled']);
    expect(m.status).toBe('completed');
    expect(await p.browser()).toEqual([]);
  });

  it('publishes nothing when they say no', async () => {
    const p = await person();
    model([group(), tg()]);
    const id = await p.order('Haz una campaña de mis galletas a 50 pesos en ventas holguín y mi canal');
    await p.call('POST', `/control/approvals/${(await p.pending())[0]!.id}/reject`);
    expect(await p.get(id)).toMatchObject({ status: 'completed', result: 'No publiqué nada: me dijiste que no.' });
    expect(telegram.tg.posts).toEqual([]);
    expect(await p.browser()).toEqual([]);
  });

  it('does not ask when they ordered to launch it and gave permission for every place', async () => {
    const p = await person({ facebook: true });
    await p.call('PUT', '/control/telegram', { perDay: 5, days: 30 });
    model([group(), status(), tg()]);
    const id = await p.order('Lanza una campaña de mis galletas a 50 pesos en el grupo ventas holguín, mi estado y mi canal');
    expect(await p.pending()).toEqual([]);
    expect(await p.browser()).toHaveLength(2);
    expect(telegram.tg.posts).toHaveLength(1);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('asks when a permission is missing, when something was made up, and when it would pass the limit of the day', async () => {
    const p = await person({ facebook: true });
    model([group(), tg()]);
    await p.order('Lanza una campaña de mis galletas a 50 pesos en el grupo ventas holguín y mi canal');
    expect((await p.pending())[0]!.why).toContain('Conexiones → Telegram');
    await p.call('PUT', '/control/telegram', { perDay: 5, days: 30 });
    model([group(), tg()], () => 'Galletas a 45 pesos, llama al 55512345');
    await p.order('Lanza una campaña de mis galletas a 50 pesos en el grupo ventas holguín y mi canal, por favor');
    expect((await p.pending())[1]!.why).toContain('no me lo diste tú');
    await p.call('PUT', '/control/facebook-auto', { places: ['groups'], perDay: 1, days: 30 });
    model([group(), group('g2', 'revolico'), tg()]);
    await p.order('Lanza una campaña de galletas a 50 pesos en el grupo ventas holguín, en el de revolico y en mi canal');
    expect((await p.pending())[2]!.why).toContain('pasarías de 1');
    expect(telegram.tg.posts).toEqual([]);
  });

  it('chooses the places when they do not say them, says so, and always asks', async () => {
    const p = await person({ facebook: true });
    await p.call('PUT', '/control/telegram', { perDay: 5, days: 30 });
    model([]);
    const id = await p.order('Lanza una campaña de mis galletas a 50 pesos');
    expect(kinds(await p.get(id))).toEqual(['campaign', 'publish_telegram', 'status_whatsapp']);
    const [a] = await p.pending();
    expect(a!.why).toContain('No me dijiste en qué sitios');
    // The next time, the places of the last one that did go out.
    const e = await p.call('PATCH', `/control/approvals/${a!.id}`, { version: a!.version, fields: { [form(a!)[1]!.ref]: '' } });
    await p.call('POST', `/control/approvals/${a!.id}/approve`, { version: e.body.version });
    expect(kinds(await p.get(await p.order('Haz una campaña de mis flanes a 60 pesos')))).toEqual(['campaign', 'publish_telegram']);
  });

  it('tells which place did not work, keeps the others, and only repeats that one', async () => {
    const p = await person();
    model([group(), tg()]);
    const id = await p.order('Haz una campaña de mis galletas a 50 pesos en ventas holguín y mi canal');
    telegram.tg.fail = { status: 400, description: 'Bad Request: need administrator rights in the channel chat' };
    await p.call('POST', `/control/approvals/${(await p.pending())[0]!.id}/approve`);
    expect(await p.browser()).toHaveLength(1);
    let m = await p.get(id);
    expect(m.status).toBe('partially_completed');
    expect(m.error).toContain('Hazlo administrador del canal');
    telegram.tg.fail = null;
    await p.call('POST', `/control/missions/${id}/retry`);
    m = await p.get(id);
    expect(m.status).toBe('completed');
    expect(telegram.tg.posts).toHaveLength(1);
    expect(await p.browser()).toEqual([]);
  });
  it('does not send it twice to the channel when its answer is lost, also if they repeat the errand', async () => {
    const p = await person();
    model([tg()]);
    telegram.tg.loseAnswer = true;
    const id = await p.order('publica en mi canal que hay galletas a 50 pesos');
    await p.call('POST', `/control/approvals/${(await p.pending())[0]!.id}/approve`);
    expect(await p.get(id)).toMatchObject({ status: 'partially_completed' });
    telegram.tg.loseAnswer = false;
    await p.call('POST', `/control/missions/${id}/retry`);
    expect(telegram.tg.posts).toHaveLength(1);
  });

  it('after an emergency stop, what had not gone out asks again', async () => {
    const p = await person();
    model([group(), status(), tg()]);
    const id = await p.order('Haz una campaña de mis galletas a 50 pesos en ventas holguín, en mi estado y mi canal');
    await p.call('POST', `/control/approvals/${(await p.pending())[0]!.id}/approve`);
    expect(telegram.tg.posts).toHaveLength(1);
    await p.call('POST', '/control/stop');
    expect(await p.browser()).toEqual([]);
    await p.call('POST', '/automation/resume');
    expect((await p.get(id)).waitDetail).toContain('Publicar ahora');
    expect(await p.browser()).toEqual([]);
    const post = await prisma.publication.findFirstOrThrow({ where: { missionId: id, destinationType: 'facebook_group' } });
    await p.call('POST', `/publications/${post.id}/publish`);
    expect(await p.browser()).toHaveLength(1);
    expect((await p.pending()).map((a) => a.action)).toEqual(['whatsapp.status']); // and not with the yes from before
    expect(telegram.tg.posts).toHaveLength(1);
  });

  it('publishes in a Page through the official way, with the photos, and the model looks at them', async () => {
    const p = await person({ page: true, telegram: false });
    const photos = [await p.picture('#111'), await p.picture('#222')];
    const ai = model([]);
    const pages = (await p.call('GET', '/destinations')).body.pages as { id: string; name: string }[];
    const r = await p.call('POST', '/control/campaigns', { about: 'Mis galletas a 50 pesos', photos, places: [{ type: 'facebook_page', id: pages[0]!.id }, { type: 'facebook_profile' }] });
    expect(r.status).toBe(200);
    expect(ai.prompts).toHaveLength(1); // nothing to plan
    expect(ai.seen()).toBe(2);
    const [a] = await p.pending();
    expect(a!.title).toBe('Publicar la campaña en 2 sitios con 2 fotos');
    await p.call('POST', `/control/approvals/${a!.id}/approve`);
    expect(meta.meta.posts).toMatchObject([{ message: 'Texto de s1: galletas a 50 pesos', photos: ['ph1', 'ph2'] }]);
    expect(await p.browser()).toEqual(['post: Texto de s2: galletas a 50 pesos']);
    expect((await p.get(r.body.id)).status).toBe('completed');
  });
});

describe('what it does not do', () => {
  it('says what is missing when they have no channel, and does the rest', async () => {
    const p = await person({ telegram: false });
    model([group(), { kind: 'publish_telegram', title: 'Publicar en Telegram' }]);
    const m = await p.get(await p.order('Haz una campaña de mis galletas a 50 pesos en ventas holguín y en telegram'));
    expect(kinds(m)).toEqual(['campaign', 'publish_facebook']);
    expect(m.unsupported[0].instead).toContain('Conexiones → Telegram');
  });
  it('with several channels and none named, it does not pick one', async () => {
    const p = await person();
    telegram.tg.news = [{ update_id: 1, my_chat_member: { chat: { id: -1002, type: 'channel' } } }];
    await p.call('POST', `/connectors/${p.connector}/telegram/find`);
    model([tg({ connector: 't2' })]);
    const m = await p.get(await p.order('publica en mi canal que hay pan'));
    expect(m.status).toBe('failed');
    expect(m.error).toContain('Dulces de Ana, Ofertas privadas');
    expect(kinds(await p.get(await p.order('publica en mi canal de ofertas que hay pan')))).toEqual(['campaign', 'publish_telegram']);
    expect(form((await p.pending())[0]!)[0]!.name).toBe('Telegram: Ofertas privadas');
  });
  it('one post in one place of Facebook goes on as before', async () => {
    const p = await person();
    model([think, group()]);
    expect(kinds(await p.get(await p.order('Publica en el grupo ventas holguín mis galletas a 50 pesos')))).toEqual(['think', 'publish_facebook']);
  });
  it('does not say the name of the channel to the model when they did not allow it', async () => {
    const p = await person();
    await p.call('PATCH', `/connectors/${p.connector}`, { permissions: { ai: false } });
    const ai = model([tg()]);
    await p.order('publica en mi canal que hay galletas a 50 pesos');
    expect(ai.prompts.join('\n')).toContain('t1 = su canal');
    expect(ai.prompts.join('\n')).not.toContain('Dulces de Ana');
  });
  it('a permission of one place never says yes to a whole campaign, and somebody else cannot use these places', async () => {
    const p = await person();
    model([group(), tg()]);
    await p.order('Haz una campaña de mis galletas a 50 pesos en ventas holguín y mi canal');
    const [a] = await p.pending();
    expect((await p.call('POST', `/control/approvals/${a!.id}/authorize`, { days: 30, perDay: 5, maxCount: 50 })).status).toBe(403);
    const other = await person({ telegram: false });
    expect((await other.call('POST', '/control/campaigns', { about: 'Hola a todos', places: [{ type: 'telegram_channel', id: '-1001' }] })).status).toBe(400);
    expect((await other.call('POST', `/control/approvals/${a!.id}/approve`)).status).toBe(404);
    expect(telegram.tg.posts).toEqual([]);
  });
});
