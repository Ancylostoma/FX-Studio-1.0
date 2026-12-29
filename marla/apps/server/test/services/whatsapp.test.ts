import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { setProviderOverride } from '../../src/ai/index.ts';
import type { AiProvider } from '../../src/ai/types.ts';
import { prisma } from '../../src/db.ts';
import { recoverJobs, type JobResult } from '../../src/services/browserJobs.ts';
import { asksForWhatsapp, meansWhatsapp, mentionsWhatsapp, onlyStatus, opensUnread, ordersMessage, ordersStatus, speaksOfStatus, wantsStatus } from '../../src/services/intent.ts';
import { answerWhich } from '../../src/services/missions/choose.ts';
import { createMission, repeatNow } from '../../src/services/missions/index.ts';
import { saveMedia } from '../../src/services/media.ts';
import { photo } from '../fixtures.ts';
import { advanceMission } from '../../src/services/missions/run.ts';
import { setMissionWaker } from '../../src/services/missions/wake.ts';
import { asksForMessages, noAutomation } from '../../src/services/sites.ts';
import { chatFor, phoneOf } from '../../src/services/whatsapp.ts';
import { createUser, makeApp, pairBrowser, resetDb, someAddress } from '../helpers.ts';

/* The person's WhatsApp Web: one order, and Juanita looks, reads and writes to who they name, inside of the permission
 * that they gave. SIMULATED: the model and the browser are played by the test. */

let app: FastifyInstance;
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
  await app.close();
});
beforeEach(async () => {
  woken.clear();
  await resetDb();
});
afterEach(() => setProviderOverride(null));

const HERE = ['https://web.whatsapp.com/*'];
const PARTS = { plan: 'Eres la planificadora', read: 'La persona te mandó mirar su propio WhatsApp', write: 'Escribes un mensaje de WhatsApp en nombre', status: 'Escribes el estado de WhatsApp' };
type Part = keyof typeof PARTS;
function model(script: Partial<Record<Part, object[]>>) {
  const prompts: Record<Part, string[]> = { plan: [], read: [], write: [], status: [] };
  setProviderOverride(
    (): AiProvider => ({
      kind: 'scripted',
      model: 's',
      external: false,
      chat: async (req) => {
        const part = (Object.keys(PARTS) as Part[]).find((k) => req.system.includes(PARTS[k]))!;
        prompts[part].push(req.messages.map((x) => x.content).join('\n'));
        const next = script[part]?.shift();
        if (!next) throw new Error(`No quedan respuestas para ${part}`);
        return { text: JSON.stringify(next), toolCalls: [], stopReason: 'end', usage: { inputTokens: 100, outputTokens: 20 }, model: 's' };
      },
    }),
  );
  return prompts;
}
const planOf = (...steps: object[]) => ({ title: 'WhatsApp', understanding: 'Entendido.', steps, unsupported: [] as object[] });
const look = (over: object = {}) => ({ kind: 'read_whatsapp', title: 'Mirar WhatsApp', ...over });
const send = (to: string, message = 'Llego tarde.', over: object = {}) => ({ kind: 'send_whatsapp', title: `Escribir a ${to}`, chats: [to], message, ...over });
const status = (message = 'Hoy no trabajo.', over: object = {}) => ({ kind: 'status_whatsapp', title: 'Subir tu estado', message, ...over });
const chat = (name: string, says = 'Hola · 10:30', over: object = {}) => ({ name, says, unread: false, message: false, ...over });
const LIST = [chat('Marta Ruiz', '¿Sigue la lavadora? · 10:30', { unread: true }), chat('Luis Gómez'), chat('Ana Trabajo'), chat('Ana Vecina'), chat('Familia 🏠')];
const done = { ok: true, value: 'sent' };

async function person(opts: { allow?: false | object; version?: string; origins?: string[] } = {}) {
  const u = await createUser();
  await prisma.aiProviderConfig.create({ data: { userId: u.user.id, kind: 'ollama', label: 'Local', model: 's', external: false, isDefault: true } });
  const b = await pairBrowser(app, u.auth);
  const remoteAddress = someAddress();
  const call = async (method: 'POST' | 'GET' | 'DELETE' | 'PUT' | 'PATCH', path: string, payload?: object) => {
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
  let last: string | undefined;
  const work = async (extra = {}) => {
    const r = await ext('/work', { version: opts.version ?? '1.9.0', origins: opts.origins ?? HERE, publishes: true, last, ...extra });
    if (r.job) last = r.job.id;
    return r.job as null | { id: string; kind: string; site: string; words: string; payload: Record<string, any> };
  };
  const report = (id: string, result: Partial<JobResult>) => ext(`/jobs/${id}/result`, { ok: true, ...result });
  await work();
  if (opts.allow !== false) await call('PUT', '/control/whatsapp', { write: true, statuses: true, perDay: 10, days: 30, ...opts.allow });
  const order = async (goal: string, photos: string[] = []) => (await createMission(u.user.id, { goal, origin: 'web', words: goal, photos }).then(async (m) => (await settle(), m))).id;
  const get = async (id: string) => (await call('GET', `/control/missions/${id}`)).body;
  /** The browser does what it is asked for, one thing after another, until there is nothing else. */
  const browser = async (answers: { list?: object[]; find?: Record<string, object[]>; text?: Record<string, string>; message?: Partial<JobResult>; status?: Partial<JobResult>; tidy?: Partial<JobResult> } = {}) => {
    const did: string[] = [];
    for (let j = await work(); j; j = await work()) {
      const { find, open, phone, text, action } = j.payload;
      const who = open ?? (phone && `+${phone}`);
      did.push([j.kind, find && `¿${find}?`, who, text, action, j.payload.photos?.length && `[${j.payload.photos.length}]`].filter(Boolean).join(' '));
      if (j.kind === 'message') await report(j.id, answers.message ?? done);
      else if (j.kind === 'status') await report(j.id, answers.status ?? done);
      else if (j.kind === 'tidy') await report(j.id, answers.tidy ?? { value: 'done' });
      else if (who) await report(j.id, { page: { url: 'https://web.whatsapp.com/', title: 'WhatsApp', elements: [], text: answers.text?.[who] ?? `[10:30] ${who}: Hola` } });
      else await report(j.id, { chats: (find ? (answers.find?.[find] ?? LIST.filter((c) => c.name.includes(find))) : (answers.list ?? LIST)) as JobResult['chats'] });
    }
    return did;
  };
  const pending = () => prisma.approval.findMany({ where: { userId: u.user.id, status: 'pending' } });
  return { ...u, call, work, report, order, get, browser, pending };
}

describe('what the person says', () => {
  const all = (f: (t: string) => boolean, yes: string[], not: string[]) => {
    for (const t of yes) expect([t, f(t)]).toEqual([t, true]);
    for (const t of not) expect([t, f(t)]).toEqual([t, false]);
  };
  it('knows an order to write from one to look, from an ad and from a story', () => {
    all(mentionsWhatsapp, ['mira mi whatsapp', 'Whatsap Web', 'wasap', 'guasap', 'mándale un wpp'], ['mapa', 'lavadora', 'wasabi']);
    all(ordersMessage, ['Mándale a María que llego tarde', 'dile a mi mamá que ya comí', 'escríbele a Luis por whatsap', 'responde a los de las lavadoras', 'manda un mensaje al grupo Familia', 'Send Maria a message'], ['mira qué me escribió María', '¿qué me mandó Ana por whatsapp?', 'Publica mi oferta, escríbanme al WhatsApp 55512345', 'Revisa mis WhatsApp sin contestar a nadie', 'no le escribas a nadie']);
    all(asksForWhatsapp, ['¿Tengo WhatsApps nuevos?', 'revisa mi wasap', 'Qué me dijo María en el whatsapp'], ['Publica mis lavadoras a 250 USD. Escríbanme al WhatsApp 555', 'Mándale un whatsapp a Ana: ya voy']);
    all(meansWhatsapp, ['dile a mi mamá que ya comí', 'manda un mensaje al grupo Familia'], ['contéstale a María en Messenger', 'mira mis tareas']);
    all(opensUnread, ['Léeme los whatsapp sin leer', 'contesta los pendientes'], ['mira si tengo mensajes sin leer', '¿hay whatsapps nuevos?']);
    expect(asksForMessages('léeme los mensajes de whatsapp')).toBe(false); // Messenger is another place
  });
  it('knows an order to post a status from one to have it written, and from the state of anything else', () => {
    const posts = ['Sube a mi estado que tengo lavadoras a 250.50 USD, tel 55512345', 'súbelo a mis estados', 'pon en mi estado: hoy no trabajo', 'Publica un estado con esta foto', 'Pon esta foto en el estado de WhatsApp', 'en mi estado pon que hoy hay ofertas', 'ponlo de estado', 'publicque en mi estado la oferta', 'Publica en el grupo Ventas y sube lo mismo a mi estado', 'Escríbeme un estado para la nevera y súbelo', 'Sin preguntarme sube a mi estado la oferta', 'post this on my status'];
    const writes = ['hazme un estado de la lavadora', 'Escríbeme un estado para vender la nevera, no lo subas', 'redacta un estado de whatsapp con la oferta'];
    const neither = ['Publica en el grupo Ventas la lavadora en buen estado', 'mira mis estados', '¿en qué estado está mi pedido?', 'no lo subas a mi estado', 'publica en el grupo, pero no en mi estado', 'publica en mi estado de Facebook', 'sube mi estado de cuenta', 'borra mi estado', 'la foto que subí a mi estado, ¿quién la vio?', 'cambia el estado del pedido', 'dile a Luis que mire mi estado'];
    all(ordersStatus, posts, [...writes, ...neither]);
    all(wantsStatus, [...posts, ...writes], neither);
    // With a place of Facebook named, it is for both.
    all((t) => onlyStatus(t, 'Ventas Holguín'), ['Sube a mi estado que tengo lavadoras', 'publica en mi estado la oferta'], ['Publica en el grupo Ventas y sube lo mismo a mi estado', 'Publícalo en Ventas Holguín, y en mi estado', 'Publica en mi perfil y en mi estado', 'Publica en Ventas Holguín']);
  });
  it('knows it too when it is written in a hurry, and does not throw away what is not clear', () => {
    const posts = ['entra a whatsapp y sube un ? a estado', 'abre whatsapp y pon un ? en estado', 'sube estado con un ?', 'sube un ? a mi esatdo', 'sube a mi estad ode whatsapp un ?', 'sube a mie stado un ?', 'sueb a miestado un ?', 'suve un ? a mi estado', 'me subes un ? a mi estado', 'coloca un ? en mi estado de WhatsApp', 'añade a mi estado un ?', 'sube un estatus con ?', 'escribe en mi estado que hoy no trabajo', 'sube un signo de interrogación como estado'];
    const unclear = ['puedes subir estados?\nun signo de interrogación', 'quiero un estado con un ?', 'un ? de estado en whatsapp', 'WhatsApp estado ?'];
    const neither = ['publica en Estados Unidos', 'vendo lavadora en estado impecable, publícala', 'borra mi estado', 'dime si ha estado escribiendo Ana', 'publica que el estado del motor es bueno', 'mira quién me escribió por whatsapp', 'no lo subas a mi estado', 'sube mi estado de cuenta'];
    all(ordersStatus, posts, [...unclear, ...neither]);
    all(speaksOfStatus, [...posts, ...unclear], neither);
  });
  it('knows an order to write also when it is written in a hurry or said in another way, and to have it written is not to send it', () => {
    const send = ['Esrible a Brother todas las funciones uqe eres capaz de hacer en modo bromista, cubano, sencillo y con tu firma al final pro favor', 'esribele a brother que voy', 'escribile a brother', 'escrivele a brother que voy', 'escrbele a brother', 'Escrible a Brother hola', 'madale un mensaje a brother', 'mnadale un wasap a brother', 'evniale a brother hola', 'enbiale a brother hola', 'redacta un mensaje a brother diciendo que voy', 'redactale un mensaje a brother', 'Redacta un mensaje para Omar', 'hazle un mensaje a brother', 'dle a brother que voy', 'constestale a brother', 'repsondele a brother', 'un mensaje a brother que diga hola', 'comunicale a brother que voy', 'informale a brother que voy', 'pregutnale a brother como esta', 'esribe a brother que voy', 'evnia un mensaje a brother', 'redata un mensaje a brother', 'tirale un mensaje a brother', 'pidele a Luis que me llame', 'escribe a Luis que el no manda nada', 'respóndele a Marta que no mande nada', 'dile a Luis «no lo mandes todavía»', 'mandale el borrador a Luis', 'secribele a brother', 'dile a Ana que hoy no trabajo', 'manda un mensaje a brother y otro a luis', 'quiero que redactes un mensaje a brother'];
    const not = ['preparame un mensaje para brother', 'redactame un mensaje para brother', 'escribe un mensaje para brother pero no lo mandes', 'redacta un mensaje a brother y enseñamelo', 'redacta un mensaje para brother sin enviarlo', 'escribele a brother pero no se lo mandes todavia', 'redacta un borrador para brother', 'redacta un mensaje para los grupos de revolico', 'redacta un mensaje para vender mi lavadora', 'redacta un anuncio de la lavadora', 'qué me escribió Ana', 'el mando de la tele', 'el envío es gratis', 'mira quién escribio', 'yo escribo mejor', 'describe la foto', 'enviarlo sin mandarlo', 'el contestador', 'pon un titulo', 'no le esribas a nadie', 'no le madnes nada', 'revisa mis whatsapp sin contestar a nadie', 'enviado', 'me mandaron un mensaje', 'explicame esto', 'cuentame que dijo Ana'];
    all(ordersMessage, send, not);
  });
  it('finds the chat by a part of its name, and does not take a slip for sure', () => {
    const names = LIST.map((c) => c.name);
    expect(chatFor('marta', names)).toEqual({ fit: ['Marta Ruiz'], sure: true });
    expect(chatFor('Ana', names).fit).toEqual(['Ana Trabajo', 'Ana Vecina']);
    expect(chatFor('luis gomes', names)).toEqual({ fit: ['Luis Gómez'], sure: false });
    expect(chatFor('Ana', ['Ana', 'Ana Vecina'])).toEqual({ fit: ['Ana'], sure: true });
    expect(chatFor('Pedro', names).fit).toEqual([]);
  });
  it('takes a number only with the code of its country', () => {
    expect([phoneOf('+53 5 123 4567'), phoneOf('0053 51234567'), phoneOf('5351234567 '), phoneOf('51234567'), phoneOf('Ana 2')]).toEqual(['5351234567', '5351234567', null, null, null]);
    expect(phoneOf('52 155 1234 5678')).toBe('5215512345678');
  });
});

describe('the permission', () => {
  it('is apart and off: the order waits, asks for it, and goes on when it comes', async () => {
    const p = await person({ allow: false });
    model({ plan: [planOf(look())], read: [{ text: 'Marta pregunta si sigue la lavadora.' }] });
    const id = await p.order('Mira mi WhatsApp y dime quién me ha escrito');
    expect(await p.get(id)).toMatchObject({ status: 'waiting_authorization', waitReason: 'site', waitDetail: expect.stringMatching(/WhatsApp/) });
    expect(await p.work()).toBeNull();
    expect((await p.call('PUT', '/control/whatsapp', { write: false, days: 30 })).body).toMatchObject({ until: expect.any(String), writes: false });
    expect(await p.browser()).toEqual(['chats']);
    expect(await p.get(id)).toMatchObject({ status: 'completed', result: 'Marta pregunta si sigue la lavadora.' });
  });
  it('cannot be given as if it were any website, and it is not in their list', async () => {
    const p = await person();
    expect((await p.call('POST', '/control/sites', { site: 'web.whatsapp.com', level: 'execute' })).status).toBeGreaterThanOrEqual(400);
    expect(noAutomation('web.whatsapp.com', 'read')).toBeTruthy();
    const c = (await p.call('GET', '/control')).body;
    expect([c.sites, c.authorizations]).toEqual([[], []]);
    expect(c.whatsapp).toMatchObject({ writes: true, perDay: 10, usedToday: 0, inChrome: true });
  });
  it('never lets more a day than the limit of the server', async () => {
    const p = await person({ allow: { perDay: 200 } });
    expect((await p.call('GET', '/control')).body.whatsapp.perDay).toBe(30);
  });
  it('says what is missing: the extension that knows, and that Chrome lets it in', async () => {
    const old = await person({ version: '1.7.0' });
    model({ plan: [planOf(look()), planOf(look())] });
    expect(await old.get(await old.order('Mira mi WhatsApp'))).toMatchObject({ waitReason: 'browser', waitDetail: expect.stringMatching(/1\.8\.0/) });
    const shut = await person({ origins: [] });
    expect(await shut.get(await shut.order('Mira mi WhatsApp'))).toMatchObject({ waitReason: 'site', waitDetail: expect.stringMatching(/Chrome/) });
  });
  it('takes everything back at once, also what was about to go out', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order('Dile a Luis Gómez por WhatsApp que llego tarde');
    await p.report((await p.work())!.id, { chats: LIST });
    expect((await p.call('DELETE', '/control/whatsapp')).body).toMatchObject({ until: null, writes: false });
    expect(await p.work()).toBeNull();
    await advanceMission(id);
    expect((await p.get(id)).waitReason).toBe('site');
    expect(await prisma.approval.count({ where: { status: 'executed' } })).toBe(0);
  });
});

describe('when she speaks of herself', () => {
  it('has the list of what she really does, and only then', async () => {
    const p = await person();
    const prompts = model({ plan: [planOf(send('Luis Gómez', '')), planOf(send('Luis Gómez', ''))], write: [{ text: 'Hola', missing: '' }, { text: 'Hola', missing: '' }] });
    await p.order('Escribe a Luis Gómez por WhatsApp todas las funciones que eres capaz de hacer');
    await p.browser();
    await p.order('Dile a Luis Gómez por WhatsApp que llego tarde');
    await p.browser();
    // The plan writes the message itself when it can, so it has the list too.
    for (const [first, second] of [prompts.plan, prompts.write]) {
      expect(first).toMatch(/Lo que hace Juanita de verdad[\s\S]*sube estados/);
      expect(second).not.toMatch(/Lo que hace Juanita/);
    }
  });
});

describe('reading', () => {
  it('with no name only looks at the list, because opening a chat shows that it was read', async () => {
    const p = await person();
    const prompts = model({ plan: [planOf(look())], read: [{ text: 'Marta espera respuesta.' }] });
    const id = await p.order('¿Tengo WhatsApps sin leer?');
    const j = await p.work();
    expect(j).toMatchObject({ kind: 'chats', site: 'web.whatsapp.com', words: 'Mirando tu WhatsApp', payload: { url: 'https://web.whatsapp.com/' } });
    await p.report(j!.id, { chats: LIST });
    expect(await p.work()).toBeNull();
    expect(prompts.read[0]).toMatch(/Marta Ruiz · SIN LEER · ¿Sigue la lavadora\?/);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('opens the unread ones when they order to read those', async () => {
    const p = await person();
    model({ plan: [planOf(look())], read: [{ text: 'Marta pregunta por la lavadora.' }] });
    await p.order('Léeme los WhatsApp sin leer');
    expect(await p.browser()).toEqual(['chats', 'chats Marta Ruiz']);
  });
  it('reads the chat that they named, and tells the AI nothing of the others', async () => {
    const p = await person();
    const prompts = model({ plan: [planOf(look({ chats: ['marta'] }))], read: [{ text: 'Quiere la lavadora.' }] });
    const id = await p.order('¿Qué me dijo Marta en el WhatsApp?');
    expect(await p.browser({ text: { 'Marta Ruiz': '[10:30] Marta Ruiz: ¿Sigue la lavadora?' } })).toEqual(['chats', 'chats Marta Ruiz']);
    expect(prompts.read[0]).toMatch(/Conversación con Marta Ruiz[\s\S]*¿Sigue la lavadora\?/);
    expect(prompts.read[0]).not.toMatch(/Luis Gómez|Familia/);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('looks for words in all the chats', async () => {
    const p = await person();
    const prompts = model({ plan: [planOf(look({ topics: ['factura'] }))], read: [{ text: 'Luis la mandó el lunes.' }] });
    await p.order('Busca en mi WhatsApp quién habló de la factura');
    expect(await p.browser({ find: { factura: [chat('Luis Gómez', 'Te mando la factura · lunes', { message: true })] } })).toEqual(['chats', 'chats ¿factura?']);
    expect(prompts.read[0]).toMatch(/al buscar «factura»[\s\S]*Te mando la factura/);
  });
  it('asks which one when there are several, and takes the answer', async () => {
    const p = await person();
    model({ plan: [planOf(look({ chats: ['Ana'] }))], read: [{ text: 'Ana pregunta por el piso.' }] });
    const id = await p.order('¿Qué me escribió Ana por WhatsApp?');
    expect(await p.browser()).toEqual(['chats']);
    const m = await p.get(id);
    expect(m).toMatchObject({ waitReason: 'choose', waitDetail: expect.stringMatching(/WhatsApp[\s\S]*«Ana»/), steps: [{ options: [{ id: 'w1', name: 'Ana Trabajo' }, { id: 'w2', name: 'Ana Vecina' }] }] });
    expect(await answerWhich(p.user.id, 'la vecina', { origin: 'web' } as never)).toMatchObject({ picked: [{ name: 'Ana Vecina' }] });
    await settle();
    expect(await p.browser()).toEqual(['chats Ana Vecina']);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('says that there is no such chat, instead of telling something else', async () => {
    const p = await person();
    model({ plan: [planOf(look({ chats: ['Pedro'] }))] });
    const id = await p.order('¿Qué me dijo Pedro en WhatsApp?');
    expect(await p.browser()).toEqual(['chats', 'chats ¿Pedro?']);
    expect(await p.get(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/no encuentro ningún chat de «Pedro»/) });
  });
  it('keeps only the summary: nobody’s messages stay in what it notes down', async () => {
    const p = await person();
    model({ plan: [planOf(look())], read: [{ text: 'Una clienta espera respuesta.' }] });
    const id = await p.order('Mira mi WhatsApp');
    await p.browser();
    expect((await p.get(id)).status).toBe('completed');
    const kept = JSON.stringify([await prisma.mission.findMany({ include: { steps: true } }), await prisma.browserJob.findMany(), await prisma.activityEvent.findMany(), await prisma.auditLog.findMany()]);
    expect(kept).not.toMatch(/lavadora|Marta|Luis/);
  });
  it('waits for the person when the phone is not linked, and goes on when they say so', async () => {
    const p = await person();
    model({ plan: [planOf(look())], read: [{ text: 'Nada nuevo.' }] });
    const id = await p.order('Mira mi WhatsApp');
    await p.report((await p.work())!.id, { ok: false, page: { url: 'https://web.whatsapp.com/', title: 'WhatsApp', text: '', elements: [], barrier: 'login' } });
    const m = await p.get(id);
    expect(m).toMatchObject({ waitReason: 'manual', waitDetail: expect.stringMatching(/Dispositivos vinculados/) });
    await p.call('POST', `/control/missions/${id}/steps/${m.steps[0].id}`, { done: true });
    expect(await p.browser()).toEqual(['chats']);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('looks even if the model says that it cannot be done', async () => {
    const p = await person();
    model({ plan: [{ ...planOf(), unsupported: [{ what: 'Leer tu WhatsApp', why: 'No se puede', instead: 'Míralo tú' }] }], read: [{ text: 'Nada nuevo.' }] });
    const m = await p.get(await p.order('Revisa mi wasap'));
    expect(m.steps.map((s: { kind: string }) => s.kind)).toEqual(['read_whatsapp']);
    expect(m.unsupported).toEqual([]);
  });
});

describe('writing', () => {
  const ORDER = 'Dile a Luis Gómez por WhatsApp que llego tarde';

  it('sends what they ordered to who they named, once, without asking again', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    expect(await p.browser()).toEqual(['chats', 'message Luis Gómez Llego tarde.']);
    expect(await p.get(id)).toMatchObject({ status: 'completed', result: 'Enviado a Luis Gómez: «Llego tarde.»' });
    expect(await prisma.approval.findMany()).toMatchObject([{ status: 'executed', action: 'whatsapp.send', destination: 'Luis Gómez' }]);
    expect((await p.call('GET', '/control')).body.whatsapp.usedToday).toBe(1);
  });
  it('with a slip in the order, or said as «redacta un mensaje a…», it goes out just the same', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez')), planOf(send('Marta Ruiz', 'Te envío un abrazo.'))] });
    await p.order('Esrible a Luis Gómez que llego tarde');
    expect(await p.browser()).toEqual(['chats', 'message Luis Gómez Llego tarde.']);
    await p.order('redacta un mensaje a Marta Ruiz mandandole un abrazo');
    expect(await p.browser()).toEqual(['chats', 'message Marta Ruiz Te envío un abrazo.']);
    expect(await p.pending()).toEqual([]);
  });
  it('asked only to have it written, it asks once and says how to have it sent without asking', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order('Prepárame un mensaje para Luis Gómez diciendo que llego tarde');
    expect(await p.browser()).toEqual(['chats']);
    expect((await p.get(id)).waitReason).toBe('approval');
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/No me quedó claro.*mándale a/) }]);
  });
  it('allowed only to read, each message waits for the person, who can correct it', async () => {
    const p = await person({ allow: { write: false } });
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    expect(await p.browser()).toEqual(['chats']);
    expect((await p.get(id)).waitReason).toBe('approval');
    const [a] = await p.pending();
    expect(a).toMatchObject({ title: 'Mandar un WhatsApp a Luis Gómez', why: expect.stringMatching(/Solo me dejaste leer.*Permisos → WhatsApp/), payload: { to: 'Luis Gómez', message: 'Llego tarde.' } });
    await p.call('PATCH', `/control/approvals/${a!.id}`, { version: a!.version, fields: { message: 'Llego a las 8.' } });
    await p.call('POST', `/control/approvals/${a!.id}/approve`, {});
    expect(await p.browser()).toEqual(['message Luis Gómez Llego a las 8.']);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('asks which one before writing, also when the name may be a slip', async () => {
    const p = await person();
    model({ plan: [planOf(send('Ana')), planOf(send('luis gomes'))] });
    const one = await p.order('Dile a Ana que llego tarde');
    expect(await p.browser()).toEqual(['chats', 'chats ¿Ana?']);
    const m = await p.get(one);
    expect(m.steps[0].options).toHaveLength(2);
    await p.call('POST', `/control/missions/${one}/steps/${m.steps[0].id}/choose`, { groups: ['w1', 'w2'] });
    expect(await p.browser()).toEqual(['message Ana Trabajo Llego tarde.']); // to one, although both were sent back
    const other = await p.order('Dile a luis gomes que llego tarde');
    expect(await p.browser()).toEqual(['chats', 'chats ¿luis gomes?']);
    expect((await p.get(other)).waitDetail).toMatch(/¿Es este/);
    expect(await answerWhich(p.user.id, 'sí, ese', { origin: 'web' } as never)).toMatchObject({ picked: [{ name: 'Luis Gómez' }] });
    await settle();
    expect(await p.browser()).toEqual(['message Luis Gómez Llego tarde.']);
  });
  it('writes to a number that is not among the chats', async () => {
    const p = await person();
    model({ plan: [planOf(send('+53 5 123 4567')), planOf(send('5 123 4567'))] });
    await p.order('Escríbele al +53 5 123 4567 que llego tarde');
    expect(await p.browser()).toEqual(['message +5351234567 Llego tarde.']);
    const id = await p.order('Escríbele al 5 123 4567 que llego tarde');
    expect(await p.browser()).toEqual([]);
    expect((await p.get(id)).error).toMatch(/código del país/);
  });
  it('writes the answer from what it read, and stops if it says something that they did not give', async () => {
    const p = await person();
    const prompts = model({ plan: [planOf(look({ chats: ['Marta'] }), send('Marta', '', { instructions: 'Que sí, sigue disponible' }))], read: [{ text: 'Marta pregunta si sigue la lavadora.' }], write: [{ text: 'Sí, sigue disponible. Vale 300 USD.', missing: '' }] });
    const id = await p.order('Mira qué quiere Marta en WhatsApp y contéstale que sí');
    expect(await p.browser()).toEqual(['chats', 'chats Marta Ruiz', 'chats', 'chats ¿Marta?']); // there could be another Marta
    expect(prompts.write[0]).toMatch(/<datos>[\s\S]*Marta pregunta si sigue la lavadora/);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/300/) }]);
    expect((await p.get(id)).waitReason).toBe('approval');
  });
  it('does not write to somebody that the person did not name', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    await p.order('Contéstale a la de la lavadora que llego tarde, por WhatsApp');
    await p.browser();
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/No nombraste tú/) }]);
  });
  it('an order to look does not become one to write', async () => {
    const p = await person();
    model({ plan: [planOf(look(), send('Marta Ruiz'))], read: [{ text: 'Marta pregunta.' }] });
    const m = await p.get(await p.order('Revisa mis WhatsApp sin contestar a nadie'));
    expect(m.steps.map((s: { kind: string }) => s.kind)).toEqual(['read_whatsapp']);
    expect(m.unsupported[0].why).toMatch(/No me pediste escribir/);
  });
  it('writes to a few, not to everybody', async () => {
    const p = await person();
    model({ plan: [planOf({ ...send(''), chats: ['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7'] }), planOf(send('todos mis contactos'))] });
    const m = await p.get(await p.order('Mándales a A1, B2, C3, D4, E5, F6 y G7 que llego tarde'));
    expect(m.steps).toHaveLength(5);
    expect(m.unsupported[0].why).toMatch(/en masa/);
    expect((await p.get(await p.order('Mándales a todos mis contactos la oferta'))).status).toBe('failed');
  });
  it('the same text to the same person on the same day waits for a yes', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez')), planOf(send('Luis Gómez'))] });
    await p.order(ORDER);
    await p.browser();
    await p.order(ORDER);
    expect(await p.browser()).toEqual(['chats']);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/Hoy ya le mandaste esto mismo/) }]);
  });
  it('past the number that they allowed for a day, it asks', async () => {
    const p = await person({ allow: { perDay: 1 } });
    model({ plan: [planOf(send('Luis Gómez')), planOf(send('Marta Ruiz'))] });
    await p.order(ORDER);
    await p.browser();
    await p.order('Dile a Marta Ruiz que llego tarde');
    expect(await p.browser()).toEqual(['chats']);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/ya salieron 1 .*tope/) }]);
  });
  it('one that repeats by itself never writes alone', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    await p.browser();
    await prisma.approval.deleteMany();
    const s = await prisma.schedule.create({ data: { userId: p.user.id, name: 'x', kind: 'mission', intervalMinutes: 60, config: { missionId: id }, timezone: 'UTC' } });
    await repeatNow(p.user.id, s.id, id, 'run1');
    await settle();
    expect(await p.browser()).toEqual(['chats']);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/se repite solo/) }]);
  });

  it('does not repeat one that may have gone out: it says so', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    await p.report((await p.work())!.id, { chats: LIST });
    expect((await p.work())!.kind).toBe('message'); // and the browser goes silent
    await prisma.browserJob.updateMany({ where: { status: 'leased' }, data: { leaseUntil: new Date(Date.now() - 1000) } });
    await recoverJobs();
    await settle();
    expect(await p.work()).toBeNull();
    expect(await p.get(id)).toMatchObject({ status: 'partially_completed', result: expect.stringMatching(/No pude ver si el mensaje para Luis Gómez llegó a salir/) });
    // If they try again, they decide it with the chat in front.
    await p.call('POST', `/control/missions/${id}/retry`, {});
    expect(await p.browser()).toEqual(['chats']);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/dos veces/) }]);
  });
  it('tells what WhatsApp answered, and one that fails does not stop the others', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'), send('Marta Ruiz'))] });
    const id = await p.order('Diles a Luis Gómez y a Marta Ruiz que llego tarde');
    await p.report((await p.work())!.id, { chats: LIST });
    await p.report((await p.work())!.id, { ok: false, problem: 'error', detail: 'WhatsApp no deja escribir en este chat.' });
    expect(await p.browser()).toEqual(['chats', 'message Marta Ruiz Llego tarde.']);
    expect(await p.get(id)).toMatchObject({ status: 'partially_completed', result: expect.stringMatching(/Enviado a Marta Ruiz/), error: expect.stringMatching(/No le mandé nada a Luis Gómez. WhatsApp no deja escribir/) });
  });
  it('if WhatsApp puts a limit on the account it stops there, without trying the rest', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'), send('Marta Ruiz'))] });
    const id = await p.order('Diles a Luis Gómez y a Marta Ruiz que llego tarde');
    await p.report((await p.work())!.id, { chats: LIST });
    await p.report((await p.work())!.id, { ok: false, page: { url: 'https://web.whatsapp.com/', title: 'WhatsApp', text: '', elements: [], barrier: 'blocked', detail: 'WhatsApp ha puesto un límite a tu cuenta: «Tu cuenta está restringida»' } });
    expect(await p.browser()).toEqual([]);
    expect(await p.get(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/ha puesto un límite[\s\S]*No lo intenté/) });
    expect(await prisma.approval.count({ where: { status: 'executed' } })).toBe(0);
  });
  it('paused before it goes out, nothing goes out until they resume', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    await p.report((await p.work())!.id, { chats: LIST });
    await p.call('POST', `/control/missions/${id}/pause`, {});
    expect(await p.work()).toBeNull();
    await p.call('POST', `/control/missions/${id}/resume`, {});
    expect(await p.browser()).toEqual(['message Luis Gómez Llego tarde.']);
    expect((await p.get(id)).status).toBe('completed');
  });
  it('one that waited too long with Chrome closed does not go out late', async () => {
    const p = await person();
    model({ plan: [planOf(send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    await p.report((await p.work())!.id, { chats: LIST });
    await prisma.approval.updateMany({ data: { decidedAt: new Date(Date.now() - 13 * 3600_000) } });
    await advanceMission(id);
    expect(await p.work()).toBeNull();
    expect(await p.get(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/a destiempo/) });
  });
});

describe('putting in order', () => {
  it('archives the chat that they say, and needs the permission to write', async () => {
    const p = await person({ allow: { write: false } });
    model({ plan: [planOf({ kind: 'tidy_whatsapp', title: 'Archivar', chats: ['Luis Gómez'], action: 'archive' })] });
    const id = await p.order('Archiva el chat de Luis Gómez en WhatsApp');
    expect(await p.get(id)).toMatchObject({ waitReason: 'site', waitDetail: expect.stringMatching(/Solo me dejaste leer/) });
    await p.call('PUT', '/control/whatsapp', { write: true, days: 30 });
    expect(await p.browser()).toEqual(['chats', 'tidy Luis Gómez archive']);
    expect(await p.get(id)).toMatchObject({ status: 'completed', result: 'Archivé el chat de Luis Gómez.' });
  });
});

describe('their status', () => {
  const ORDER = 'Sube a mi estado que hoy no trabajo';
  const picture = async (userId: string, color?: string) => (await saveMedia(userId, 'lavadora.jpg', await photo(color))).id;

  it('goes up with one order, once, and without entering any chat', async () => {
    const p = await person();
    model({ plan: [planOf(status())] });
    const id = await p.order(ORDER);
    const j = await p.work();
    expect(j).toMatchObject({ kind: 'status', site: 'web.whatsapp.com', words: 'Subiendo tu estado', payload: { text: 'Hoy no trabajo.', photos: [] } });
    await p.report(j!.id, done);
    expect(await p.work()).toBeNull();
    expect(await p.get(id)).toMatchObject({ status: 'completed', result: 'Tu estado está subido. Se ve durante 24 horas: «Hoy no trabajo.»' });
    expect(await prisma.approval.findMany()).toMatchObject([{ status: 'executed', action: 'whatsapp.status', destination: 'Tu estado de WhatsApp', supported: false }]);
    expect((await p.call('GET', '/control')).body).toMatchObject({ authorizations: [], whatsapp: { statuses: true, statusesToday: 1, maxStatuses: 3, usedToday: 0 } });
  });
  it('with a photo and nothing else, the text is not made up; two different photos are not the same status', async () => {
    const p = await person();
    model({ plan: [planOf(status('')), planOf(status(''))] });
    const [one, two] = [await picture(p.user.id), await picture(p.user.id, '#3c3')];
    await p.order('Sube esta foto a mi estado', [one]);
    expect(await p.browser()).toEqual(['status [1]']);
    await p.order('Sube esta foto a mi estado', [two]);
    expect(await p.browser()).toEqual(['status [1]']);
    expect(await p.pending()).toEqual([]);
  });
  it('three a day, and each photo is one', async () => {
    const p = await person();
    model({ plan: [planOf(status()), planOf(status('Ofertas.')), planOf(status('Otra.'))] });
    await p.order(ORDER);
    await p.browser();
    const id = await p.order('Sube a mi estado estas fotos con el texto Ofertas', [await picture(p.user.id), await picture(p.user.id, '#33c'), await picture(p.user.id, '#3c3')]);
    expect(await p.get(id)).toMatchObject({ status: 'failed', error: expect.stringMatching(/tope es de 3 al día.*hoy van 1.*aquí hay 3/) });
    await p.order('Sube a mi estado otra', [await picture(p.user.id), await picture(p.user.id, '#33c')]);
    expect(await p.browser()).toEqual(['status Otra. [2]']);
    expect((await p.call('GET', '/control')).body.whatsapp.statusesToday).toBe(3);
  });
  it('who allowed her to write before there were statuses did not allow these: it waits for a yes', async () => {
    const p = await person();
    await prisma.authorization.deleteMany({ where: { action: 'whatsapp.status' } });
    model({ plan: [planOf(status()), planOf(status('Mañana sí.'))] });
    await p.order(ORDER);
    expect(await p.browser()).toEqual([]);
    const [a] = await p.pending();
    expect(a).toMatchObject({ title: 'Subir un estado a tu WhatsApp', consequences: expect.stringMatching(/24 horas/) });
    await p.call('POST', `/control/approvals/${a!.id}/approve`, {});
    expect(await p.browser()).toEqual(['status Hoy no trabajo.']);
    expect((await p.call('GET', '/control')).body.whatsapp).toMatchObject({ writes: true, statuses: false });
    // Changing how many messages a day does not allow them either.
    expect((await p.call('PUT', '/control/whatsapp', { write: true, perDay: 5, days: 30 })).body).toMatchObject({ perDay: 5, statuses: false });
    await p.call('PUT', '/control/whatsapp', { write: true, statuses: true, days: 30 });
    await p.order('Pon en mi estado que mañana sí');
    expect(await p.browser()).toEqual(['status Mañana sí.']);
  });
  it('«?» and nothing else, however it was written, without looking at any chat', async () => {
    const p = await person();
    // What the model answered to the first person who tried it: to look at the chats first.
    model({ plan: [{ ...planOf(look()), steps: [...planOf(look({ title: 'Abrir WhatsApp' })).steps, ...planOf(status('?')).steps] }] });
    const id = await p.order('entra a whatsapp y sube un ? a estado');
    expect(await p.browser()).toEqual(['status ?']);
    expect(await p.get(id)).toMatchObject({ status: 'completed', result: 'Tu estado está subido. Se ve durante 24 horas: «?»', unsupported: [] });
  });
  it('when it is not clear that they ordered it, it is shown and waits: it is not thrown away, and no chat is read', async () => {
    const p = await person();
    model({ plan: [planOf(status('?'))] });
    const id = await p.order('whatsapp, un ? de estado, abre');
    expect(await p.browser()).toEqual([]);
    expect((await p.get(id)).waitReason).toBe('approval');
    const [a] = await p.pending();
    expect(a).toMatchObject({ why: expect.stringMatching(/No estoy segura/) });
    await p.call('POST', `/control/approvals/${a!.id}/approve`, {});
    expect(await p.browser()).toEqual(['status ?']);
  });
  it('if the model says that it cannot, she does it; and what nobody asked for is not posted', async () => {
    const p = await person();
    model({ plan: [{ ...planOf(look()), unsupported: [{ what: 'Subir el estado', why: 'No se puede', instead: '' }] }, { ...planOf(look()), steps: [...planOf(look()).steps, ...planOf(status('Compren.')).steps] }], status: [{ text: '?', missing: '' }], read: [{ text: 'Marta pregunta.' }] });
    await p.order('entra a mi whatsapp y sube un ? a mi estado');
    expect(await p.browser()).toEqual(['status ?']);
    const id = await p.order('Mira mi WhatsApp y dime quién me ha escrito');
    expect(await p.browser()).toEqual(['chats']);
    expect(await p.get(id)).toMatchObject({ status: 'completed', unsupported: [{ why: expect.stringMatching(/No vi que me hablaras/) }] });
  });
  it('asked only to write it, it is shown and not posted', async () => {
    const p = await person();
    model({ plan: [planOf(status('', { instructions: 'Vender la nevera' }))], status: [{ text: 'Vendo nevera. Escríbeme.', missing: '' }] });
    const id = await p.order('Hazme un estado para vender la nevera');
    expect(await p.browser()).toEqual([]);
    expect((await p.get(id)).waitReason).toBe('approval');
    const [a] = await p.pending();
    expect(a).toMatchObject({ payload: { message: 'Vendo nevera. Escríbeme.' }, why: expect.stringMatching(/Me pediste escribirlo, no subirlo/) });
    await p.call('POST', `/control/approvals/${a!.id}/reject`, {});
    expect(await p.browser()).toEqual([]);
    expect(await p.get(id)).toMatchObject({ result: 'No subí tu estado porque lo rechazaste.' });
  });
  it('waits when it has a price that they did not give, when it is the same as before, and when it repeats by itself', async () => {
    const p = await person();
    model({ plan: [planOf(status('Lavadoras a 300 USD')), planOf(status()), planOf(status()), planOf(status('Buenos días.'))] });
    await p.order('Sube a mi estado que tengo lavadoras');
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/300/) }]);
    await prisma.approval.deleteMany();
    await p.order(ORDER);
    expect(await p.browser()).toEqual(['status Hoy no trabajo.']);
    await p.order(ORDER);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/Hoy ya subiste esto mismo/) }]);
    await prisma.approval.deleteMany();
    const id = await p.order('Sube a mi estado buenos días');
    expect(await p.browser()).toEqual(['status Buenos días.']);
    await prisma.approval.deleteMany();
    const s = await prisma.schedule.create({ data: { userId: p.user.id, name: 'x', kind: 'mission', intervalMinutes: 60, config: { missionId: id }, timezone: 'UTC' } });
    await repeatNow(p.user.id, s.id, id, 'run1');
    await settle();
    expect(await p.browser()).toEqual([]);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/se repite solo/) }]);
  });
  it('says so when it does not fit, and does not cut it', async () => {
    const p = await person();
    model({ plan: [planOf(status('a'.repeat(701)))] });
    expect((await p.get(await p.order(ORDER))).error).toMatch(/701 letras.*caben 700/);
    // Nor when it is the person who makes it longer.
    await prisma.authorization.deleteMany({ where: { action: 'whatsapp.status' } });
    model({ plan: [planOf(status())] });
    const id = await p.order(ORDER);
    const [a] = await p.pending();
    expect((await p.call('PATCH', `/control/approvals/${a!.id}`, { version: 1, fields: { message: 'a'.repeat(800) } })).status).toBe(200);
    await p.call('POST', `/control/approvals/${a!.id}/approve`, {});
    expect(await p.browser()).toEqual([]);
    expect((await p.get(id)).error).toMatch(/800 letras/);
  });
  it('does not become a post on Facebook, nor is a status put up that nobody ordered', async () => {
    const p = await person();
    model({ plan: [planOf({ kind: 'think', title: 'Escribir' }, { kind: 'publish_facebook', title: 'Publicar', connector: 'perfil' }), planOf(look(), status()), { ...planOf(), unsupported: [{ what: 'Subir un estado', why: 'No se puede', instead: 'Súbelo tú' }] }, { ...planOf(), unsupported: [{ what: 'Subir el estado a las 9', why: 'Solo ahora', instead: 'Pídemelo a esa hora' }] }, planOf(status(), status('Otro'))], status: [{ text: 'x', missing: '' }, { text: 'y', missing: '' }], read: [{ text: 'Nada.' }] });
    const kinds = async (goal: string) => {
      const m = await p.get((await createMission(p.user.id, { goal, origin: 'web' })).id);
      await settle();
      return [m.id, (await p.get(m.id)).steps.map((s: { kind: string }) => s.kind)];
    };
    expect((await kinds('Publica en mi estado que hoy no trabajo'))[1]).toEqual(['think', 'status_whatsapp']);
    const [id, only] = await kinds('Mira mi WhatsApp y dime cómo está el estado del pedido de Marta');
    expect(only).toEqual(['read_whatsapp']);
    expect((await p.get(id)).unsupported[0].why).toMatch(/No vi que me hablaras/);
    const [forced, one] = await kinds('Sube a mi estado de WhatsApp que tengo ofertas');
    expect([one, (await p.get(forced)).unsupported]).toEqual([['status_whatsapp'], []]);
    const [later, none] = await kinds('Sube a mi estado a las 9 que tengo ofertas');
    expect([none, (await p.get(later)).unsupported[0].what]).toEqual([[], 'Subir el estado a las 9']);
    const [twice, first] = await kinds('Sube dos cosas a mi estado: que hoy no trabajo, y otro');
    expect(first).toEqual(['status_whatsapp']);
    expect((await p.get(twice)).unsupported[0].instead).toMatch(/encargo aparte/);
  });
  it('one that may have gone out is not repeated, and what WhatsApp answered is told', async () => {
    const p = await person();
    model({ plan: [planOf(status()), planOf(status('Mañana sí.'), send('Luis Gómez'))] });
    const id = await p.order(ORDER);
    await p.report((await p.work())!.id, { ok: false, problem: 'uncertain', detail: 'x' });
    expect(await p.work()).toBeNull();
    // It may be up there, so it is one of the three.
    expect((await p.call('GET', '/control')).body.whatsapp.statusesToday).toBe(1);
    const m = await p.get(id);
    expect(m).toMatchObject({ status: 'partially_completed', result: expect.stringMatching(/No pude ver si tu estado llegó a salir.*«Mi estado»/) });
    expect(m.error).toBeNull();
    await p.call('POST', `/control/missions/${id}/retry`, {});
    expect(await p.browser()).toEqual([]);
    expect(await p.pending()).toMatchObject([{ why: expect.stringMatching(/dos veces/) }]);
    const other = await p.order('Sube a mi estado que mañana sí y dile a Luis Gómez que llego tarde');
    await p.report((await p.work())!.id, { ok: false, page: { url: 'https://web.whatsapp.com/', title: 'WhatsApp', text: '', elements: [], barrier: 'blocked', detail: 'WhatsApp ha puesto un límite a tu cuenta: «x»' } });
    expect(await p.browser()).toEqual([]);
    expect((await p.get(other)).error).toMatch(/ha puesto un límite[\s\S]*No lo intenté/);
    // They solved it with WhatsApp: what was left behind goes with it.
    await p.call('POST', `/control/missions/${other}/retry`, {});
    expect(await p.browser()).toEqual(expect.arrayContaining([expect.stringMatching(/^status Mañana sí/), expect.stringMatching(/^message .*Luis/)]));
  });
  it('needs the extension that knows how, although the one before can still write', async () => {
    const p = await person({ version: '1.8.0' });
    model({ plan: [planOf(status())] });
    expect(await p.get(await p.order(ORDER))).toMatchObject({ waitReason: 'browser', waitDetail: expect.stringMatching(/subir estados de WhatsApp.*1\.9\.0/) });
  });
});
