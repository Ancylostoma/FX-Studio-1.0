import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../../src/db.ts';
import { proposeAction, registerActionExecutor } from '../../src/services/approvals.ts';
import { meets } from '../../src/services/authorizations.ts';
import { compareGroups, groupsInText, groupUrl, saveGroupsToJoin } from '../../src/services/communities.ts';
import { isSensitiveLabel, riskOf } from '../../src/services/risk.ts';
import { noAutomation, siteOf } from '../../src/services/sites.ts';
import { listSuggestions, refreshSuggestions, suggestNext } from '../../src/services/suggestions.ts';
import { setMissionWaker } from '../../src/services/missions/wake.ts';
import { createUser, makeApp, resetDb, someAddress } from '../helpers.ts';

let app: FastifyInstance;
const sent: Record<string, unknown>[] = [];
beforeAll(async () => {
  app = await makeApp();
  setMissionWaker(async () => undefined);
  registerActionExecutor('github.comment', async (p) => void sent.push(p)); // nothing leaves the test
});
afterAll(async () => {
  setMissionWaker(null);
  await app.close();
});
beforeEach(async () => {
  sent.length = 0;
  await resetDb();
});

async function person() {
  const u = await createUser();
  const remoteAddress = someAddress();
  const call = (method: 'POST' | 'PUT' | 'DELETE' | 'GET', path: string, payload?: object) => app.inject({ method, remoteAddress, url: `/api/control${path}`, headers: u.auth, payload });
  const comment = (over: Record<string, unknown> = {}, more = {}) =>
    proposeAction({ userId: u.user.id, action: 'github.comment', title: 'Comentar', targetAccount: 'cuenta-1', destination: 'ana/tienda#1', payload: { owner: 'ana', repo: 'tienda', issue: 1, body: 'Gracias, lo miro hoy', ...over }, consequences: 'x', ...more });
  return { ...u, call, comment };
}

describe('approval given in advance, with limits', () => {
  it('covers the same action, account and place, a number of times, and nothing else', async () => {
    const { call, comment } = await person();
    const first = await comment();
    expect(first.status).toBe('pending');
    const r = await call('POST', `/approvals/${first.id}/authorize`, { version: 1, maxCount: 3, perDay: 2, days: 7, conditions: { contains: 'gracias' } });
    expect(r.json()).toMatchObject({ approval: { status: 'executed' }, authorization: { service: 'github', target: 'ana/tienda', account: 'cuenta-1', usedCount: 0, maxCount: 3, perDay: 2 } });

    expect((await comment({ issue: 2 })).status).toBe('executed');
    for (const other of [comment({ repo: 'privado' }), comment({ body: 'Otra cosa' }), comment({ issue: 3 }, { targetAccount: 'cuenta-2' })]) expect((await other).status).toBe('pending');
    // At the same time: only the one that is left for today goes through.
    const both = await Promise.all([comment({ issue: 4 }), comment({ issue: 5 }), comment({ issue: 6 })]);
    expect(both.map((a) => a.status).sort()).toEqual(['executed', 'pending', 'pending']);
    expect(sent).toHaveLength(3);
    // The next day there is one left in total.
    await prisma.approval.updateMany({ where: { authorizationId: { not: null } }, data: { decidedAt: new Date(Date.now() - 25 * 3600_000) } });
    expect((await comment({ issue: 7 })).status).toBe('executed');
    expect((await comment({ issue: 8 })).status).toBe('pending');
    expect(await prisma.activityEvent.count({ where: { type: 'authorization.used' } })).toBe(3);
  });

  it('ends when it is revoked, when it expires and while everything is stopped', async () => {
    const { user, call, comment } = await person();
    const rule = (await call('POST', `/approvals/${(await comment()).id}/authorize`, { maxCount: 50, perDay: 50, days: 1 })).json().authorization;
    await prisma.user.update({ where: { id: user.id }, data: { automationStopped: true } });
    expect((await comment({ issue: 2 })).status).toBe('pending');
    await prisma.user.update({ where: { id: user.id }, data: { automationStopped: false } });
    await prisma.authorization.update({ where: { id: rule.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await comment({ issue: 3 })).status).toBe('pending');
    await prisma.authorization.update({ where: { id: rule.id }, data: { expiresAt: new Date(Date.now() + 1e7) } });
    expect((await comment({ issue: 4 })).status).toBe('executed');
    expect((await call('DELETE', `/authorizations/${rule.id}`)).statusCode).toBe(200);
    expect((await comment({ issue: 5 })).status).toBe('pending');
  });

  it('is never possible for what deletes, pays, shares or changes who has access', async () => {
    const { user, call } = await person();
    for (const button of ['Eliminar anuncio', 'Pagar ahora', 'Comprar', 'Compartir archivo', 'Cambiar contraseña', 'Invitar', 'Cerrar sesión', 'DELETE_ACCOUNT']) expect(isSensitiveLabel(button), button).toBe(true);
    for (const button of ['Enviar mensaje', 'Comprobar', 'Siguiente página', 'Publicar', 'Guardar borrador', 'Buscar']) expect(isSensitiveLabel(button), button).toBe(false);
    expect([riskOf('algo.nuevo', {}), riskOf('custom_rest.request', { method: 'delete', path: '/x' }), riskOf('mcp.call', { tool: 'create-design' })]).toEqual(['sensitive', 'sensitive', 'execute']);
    const a = await proposeAction({ userId: user.id, action: 'browser.press', title: 'Pulsar', targetAccount: 'x', destination: 'https://t.com/1', payload: { site: 't.com', page: 'https://t.com/1', button: 'Eliminar anuncio', form: [] }, consequences: 'x' });
    const r = await call('POST', `/approvals/${a.id}/authorize`, { maxCount: 1, perDay: 1, days: 1 });
    expect([r.statusCode, r.json().error]).toEqual([403, 'always_individual']);
    expect(await prisma.authorization.count()).toBe(0);
    // Even a rule put there some other way does not let it through.
    await prisma.authorization.create({ data: { userId: user.id, service: 't.com', action: 'browser.press:eliminar anuncio', target: '/1', account: 'x', title: 'x', maxCount: 9, perDay: 9, expiresAt: new Date(Date.now() + 1e7) } });
    expect((await proposeAction({ userId: user.id, action: 'browser.press', title: 'Pulsar', targetAccount: 'x', destination: 'https://t.com/1', payload: { site: 't.com', page: 'https://t.com/1', button: 'Eliminar anuncio', form: [], n: 2 }, consequences: 'x' })).status).toBe('pending');
  });

  it('checks the conditions against what would really be sent, in the hours of the person', () => {
    const p = { form: [{ name: 'Mensaje', value: 'Hola, ¿sigue disponible?' }], pageTitle: 'oferta' };
    const at = new Date('2026-12-22T14:30:00Z'); // 09:30 in Havana
    expect([meets({ contains: 'DISPONIBLE' }, p, 'UTC'), meets({ contains: 'oferta' }, p, 'UTC'), meets({ maxLength: 10 }, p, 'UTC')]).toEqual([true, false, false]);
    expect([meets({ fromHour: 9, toHour: 12 }, p, 'America/Havana', at), meets({ fromHour: 14, toHour: 15 }, p, 'America/Havana', at)]).toEqual([true, false]);
  });
});

describe('sites', () => {
  it('names each site and knows where not to work alone', () => {
    expect(['https://www.Tienda.com/x?y', 'https://m.tienda.com', 'http://tienda.com', 'https://1.2.3.4', 'https://a:b@tienda.com', 'chrome://settings', 'file:///etc', 'x'].map(siteOf)).toEqual(['tienda.com', 'm.tienda.com', null, null, null, null, null, null]);
    expect(['facebook.com', 'm.facebook.com', 'l.instagram.com', 'revolico.com', 'paypal.com'].every((s) => noAutomation(s))).toBe(true);
    expect(['mifacebook.com', 'facebook.com.tienda.com', 'tienda.com'].some((s) => noAutomation(s))).toBe(false);
  });
});

describe('Facebook communities', () => {
  it('compares what the person found with what they have, and never notes them as a member', async () => {
    const { user } = await person();
    await prisma.facebookGroup.createMany({ data: [{ userId: user.id, name: 'Ventas Bayamo', url: 'https://m.facebook.com/groups/ventasbayamo/', membership: 'member', mode: 'assisted' }] });
    expect(['https://m.facebook.com/groups/x.1/?ref=2', 'https://facebook.com/groups/discover/', 'https://facebook.com/ana', 'https://malo.com/https://facebook.com/groups/x'].map(groupUrl)).toEqual(['https://www.facebook.com/groups/x.1', null, null, null]);
    const found = groupsInText('1. Revolico Bayamo: https://www.facebook.com/groups/revolicobayamo\n- Ventas https://web.facebook.com/groups/ventasbayamo/ y https://www.facebook.com/groups/99/\nRevolico otra vez https://www.facebook.com/groups/revolicobayamo/posts/1');
    const r = await compareGroups(user.id, found, { topics: ['Revolico', 'ventas'], place: 'Bayamo, Granma' });
    expect(r.map((g) => [g.url.split('/').at(-1), g.membership])).toEqual([['revolicobayamo', 'new'], ['99', 'new'], ['ventasbayamo', 'member']]);
    expect(r[0]!.note).toContain('es de Bayamo');
    expect(await saveGroupsToJoin(user.id, r)).toBe(2);
    expect(await saveGroupsToJoin(user.id, r)).toBe(0);
    expect((await prisma.facebookGroup.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } })).map((g) => g.membership)).toEqual(['member', 'to_join', 'to_join']);
  });

  it('notes the outcome when the person says it', async () => {
    const { user, call } = await person();
    const say = (membership: string, url = 'https://www.facebook.com/groups/revolicobayamo') => call('POST', '/groups/membership', { url, name: 'Revolico Bayamo', membership });
    await say('requested');
    await say('member', 'https://m.facebook.com/groups/revolicobayamo/?x');
    expect(await prisma.facebookGroup.findMany({ where: { userId: user.id } })).toMatchObject([{ membership: 'member' }]);
    expect((await say('member', 'https://otra.com/groups/x')).statusCode).toBe(404);
  });
});

describe('suggestions', () => {
  it('come from what is really there, go away with it, and are not repeated after a no', async () => {
    const { user, call } = await person();
    await refreshSuggestions(user.id);
    expect(await listSuggestions(user.id)).toEqual([]); // nothing to say, nothing said
    const late = await prisma.task.create({ data: { userId: user.id, title: 'Llamar a Marta', dueAt: new Date(Date.now() - 1000) } });
    await prisma.ad.create({ data: { userId: user.id, details: 'x', title: 'Bicicleta', status: 'ready', createdAt: new Date(Date.now() - 2 * 86400_000) } });
    for (let i = 0; i < 2; i++) await refreshSuggestions(user.id);
    const list = await listSuggestions(user.id);
    expect(list.map((s) => s.type).sort()).toEqual(['ad_unpublished', 'overdue_tasks']);
    expect(list.find((s) => s.type === 'overdue_tasks')).toMatchObject({ title: 'Tienes 1 tarea vencida', context: 'Llamar a Marta', action: { kind: 'link', to: '/tasks' } });

    const ad = list.find((s) => s.type === 'ad_unpublished')!;
    await call('POST', `/suggestions/${ad.id}/reject`);
    await prisma.task.update({ where: { id: late.id }, data: { status: 'completed' } });
    await refreshSuggestions(user.id);
    expect(await listSuggestions(user.id)).toEqual([]);
    await refreshSuggestions(user.id, new Date(Date.now() + 31 * 86400_000));
    expect((await listSuggestions(user.id)).map((s) => s.type)).toEqual(['ad_unpublished']);
  });

  it('do nothing by themselves: accepting opens a mission whose plan still has to be accepted', async () => {
    const { user, call } = await person();
    const m = await prisma.mission.create({ data: { userId: user.id, goal: 'Buscar grupos', title: 'Buscar grupos', status: 'completed' } });
    await suggestNext(m, ['Preparar un anuncio de lavadoras']);
    expect(await prisma.mission.count()).toBe(1);
    const [s] = await listSuggestions(user.id);
    expect(s).toMatchObject({ type: 'next_step', reason: 'Sale de lo que encontré en «Buscar grupos».' });
    const { link } = (await call('POST', `/suggestions/${s!.id}/accept`)).json();
    expect(await prisma.mission.findUniqueOrThrow({ where: { id: link.split('/').at(-1) } })).toMatchObject({ origin: 'suggestion', approvedAt: null, status: 'created' });
    expect((await call('POST', `/suggestions/${s!.id}/accept`)).statusCode).toBe(409);
    expect(await prisma.mission.count()).toBe(2);
  });

  it('can be left for later or turned off by kind, and belong to one person', async () => {
    const [a, b] = [await person(), await person()];
    await prisma.task.create({ data: { userId: a.user.id, title: 'x', dueAt: new Date(0) } });
    const [s] = (await a.call('POST', '/suggestions/refresh')).json();
    expect((await b.call('POST', `/suggestions/${s.id}/reject`)).statusCode).toBe(409);
    expect((await b.call('POST', `/suggestions/${s.id}/accept`)).statusCode).toBe(404);
    await a.call('POST', `/suggestions/${s.id}/postpone`, { days: 2 });
    expect((await a.call('POST', '/suggestions/refresh')).json()).toEqual([]);
    await refreshSuggestions(a.user.id, new Date(Date.now() + 3 * 86400_000));
    expect(await listSuggestions(a.user.id)).toHaveLength(1);
    expect((await a.call('PUT', '/suggestions/muted', { type: 'overdue_tasks', muted: true })).json()).toEqual({ mutedSuggestions: ['overdue_tasks'] });
    expect((await a.call('POST', '/suggestions/refresh')).json()).toEqual([]);
  });

  it('offers to repeat what was asked for three times, with its accepted plan', async () => {
    const { user, call } = await person();
    for (let i = 0; i < 3; i++) await prisma.mission.create({ data: { userId: user.id, goal: i ? 'Resumir mis pendientes' : 'resumir  mis PENDIENTES', title: 'Resumir', status: 'completed', approvedAt: new Date(), steps: { create: [{ position: 0, kind: 'gather', title: 'x', level: 'read', input: {} }] } } });
    const [s] = (await call('POST', '/suggestions/refresh')).json();
    expect(s).toMatchObject({ type: 'recurring_mission', reason: 'Me lo pediste 3 veces en tres semanas.' });
    expect((await call('POST', `/suggestions/${s.id}/accept`)).json()).toEqual({ link: '/schedules' });
    expect(await prisma.schedule.findFirstOrThrow({ where: { kind: 'mission' } })).toMatchObject({ intervalMinutes: 1440, enabled: true });
    expect((await call('POST', '/suggestions/refresh')).json()).toEqual([]);
  });
});
