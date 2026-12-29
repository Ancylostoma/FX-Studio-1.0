import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Mission, MissionStep } from '../generated/prisma/client.ts';
import { MISSION_OVER, SITE_LEVELS, SUGGESTION_TYPES } from '@marla/shared';
import { prisma } from '../db.ts';
import { conflict, notFound } from '../lib/errors.ts';
import { requireAuth, requireExtension } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';
import { approveAndExecute, editApproval, rejectApproval } from '../services/approvals.ts';
import { audit } from '../services/audit.ts';
import { authorizationInput, authorizeLike, ON_FACEBOOK, ON_STATUS, ON_TELEGRAM, ON_WHATSAPP, revokeAuthorization } from '../services/authorizations.ts';
import { emergencyStop, resumeAutomation } from '../services/automation.ts';
import { monthTotals, getBudget } from '../services/budget.ts';
import { groupUrl } from '../services/communities.ts';
import { devicesOf, publicDevice } from '../services/devices.ts';
import { autoInput, facebookAuto, turnOff, turnOn } from '../services/facebookAuto.ts';
import { campaignInput, cancelMission, createCampaign, createMission, missionCosts, pauseMission, readMyGroups, repeatMission, replanMission, reportStep, resumeMission, retryMission, startMission, wakeWaiting } from '../services/missions/index.ts';
import { optionsOf, pickGroups } from '../services/missions/choose.ts';
import { allowMessages, allowSite, forgetMessages, MESSENGER, noAutomation, originsOf, revokeSite, WHATSAPP } from '../services/sites.ts';
import { allowTelegram, forgetTelegram, telegramInput, telegramState } from '../services/telegram.ts';
import { allowWhatsapp, forgetWhatsapp, whatsappInput, whatsappState } from '../services/whatsapp.ts';
import { acceptSuggestion, listSuggestions, muteSuggestions, postponeSuggestion, refreshSuggestions, rejectSuggestion } from '../services/suggestions.ts';

const goal = z.object({ goal: z.string().trim().min(5, 'Cuéntame un poco más').max(4000), key: z.string().max(64).optional() });
const report = z.object({
  done: z.boolean(),
  text: z.string().max(20_000).optional(),
  items: z.array(z.object({ title: z.string().trim().min(1).max(200), url: z.string().url().max(1000).optional(), note: z.string().max(500).optional() })).max(60).optional(),
});

type WithSteps = Mission & { steps: MissionStep[] };

/** The person's view of a mission. The checkpoint of each step (which includes pages) stays in the server. */
async function view(missions: WithSteps[]) {
  const costs = await missionCosts(missions.map((m) => m.id));
  return missions.map(({ leaseId: _l, leaseUntil: _u, idempotencyKey: _k, ...m }) => ({
    ...m,
    cost: costs.get(m.id) ?? { usd: 0, inputTokens: 0, outputTokens: 0, requests: 0 },
    steps: m.steps.map(({ state, attempts: _a, ...s }) => {
      const manual = (state as { manual?: { url: string; capture: boolean; resume: boolean } } | null)?.manual;
      const { marks: _m, ...output } = (s.output ?? {}) as { marks?: string[] };
      return { ...s, output: s.output && output, options: optionsOf({ kind: s.kind, state }) ?? null, manual: manual ? { url: manual.url, capture: manual.capture, resume: manual.resume } : null };
    }),
  }));
}

/**
 * The control center: the same doors for the web, the Android app and the extension's panel. Each one enters
 * with its own key (`guard`), and the extension's opens nothing else in Juanita.
 */
export function controlRoutes(prefix: string, guard: typeof requireAuth | typeof requireExtension, origin: 'web' | 'extension') {
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', guard);
    const me = (req: FastifyRequest) => req.user!.id;
    type Id = { Params: { id: string } };
    const steps = { steps: { orderBy: { position: 'asc' as const } } };

    app.get(prefix, async (req) => {
      const userId = me(req);
      const open = { userId, status: { notIn: [...MISSION_OVER] } };
      const [active, recent, approvals, devices, sites, authorizations, suggestions, jobs, schedules, budget, month, auto, whatsapp, telegram] = await Promise.all([
        prisma.mission.findMany({ where: open, include: steps, orderBy: { updatedAt: 'desc' } }),
        prisma.mission.findMany({ where: { userId, status: { in: [...MISSION_OVER] } }, include: steps, orderBy: { finishedAt: 'desc' }, take: 8 }),
        prisma.approval.findMany({ where: { userId, status: 'pending', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, orderBy: { createdAt: 'asc' } }),
        devicesOf(userId),
        prisma.sitePermission.findMany({ where: { userId, site: { notIn: [MESSENGER, WHATSAPP] } }, orderBy: { site: 'asc' } }), // these two have their own card
        prisma.authorization.findMany({ where: { userId, service: { not: ON_FACEBOOK.service }, AND: [{ NOT: { ...ON_WHATSAPP } }, { NOT: { ...ON_STATUS } }, { NOT: { ...ON_TELEGRAM } }], revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: 'desc' } }),
        listSuggestions(userId),
        prisma.browserJob.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 15, select: { id: true, kind: true, site: true, status: true, error: true, createdAt: true, missionId: true } }),
        prisma.schedule.findMany({ where: { userId, enabled: true, paused: false }, orderBy: { nextRunAt: 'asc' }, take: 6, select: { id: true, name: true, nextRunAt: true, lastStatus: true } }),
        getBudget(userId),
        monthTotals(userId),
        facebookAuto(userId),
        whatsappState(userId),
        telegramState(userId),
      ]);
      return {
        stopped: req.user!.automationStopped,
        missions: await view([...active, ...recent]),
        approvals,
        devices: devices.map(publicDevice),
        sites: sites.map((s) => ({ ...s, origins: originsOf(s.site), inChrome: devices.some((d) => originsOf(s.site).some((o) => d.grantedOrigins.includes(o))) })),
        authorizations,
        facebookAuto: auto,
        whatsapp: { ...whatsapp, inChrome: devices.some((d) => originsOf(WHATSAPP).some((o) => d.grantedOrigins.includes(o))) },
        telegram,
        suggestions,
        mutedSuggestions: req.user!.mutedSuggestions,
        browser: jobs,
        schedules,
        budget: { spentUsd: month.spent / 1_000_000, limitUsd: budget.stopMicros / 1_000_000 },
      };
    });

    /* ------------------------------ Missions ------------------------------ */
    app.get(`${prefix}/missions`, async (req) => view(await prisma.mission.findMany({ where: { userId: me(req) }, include: steps, orderBy: { createdAt: 'desc' }, take: 100 })));
    app.post(`${prefix}/missions`, { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (req) => ({ id: (await createMission(me(req), { ...parseWith(goal, req.body), origin })).id }));
    /** The same thing for several places, chosen in a form: nothing to plan, only to write. */
    app.post(`${prefix}/campaigns`, { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } }, async (req) => ({ id: (await createCampaign(me(req), parseWith(campaignInput, req.body), origin)).id }));
    app.get<Id>(`${prefix}/missions/:id`, async (req) => {
      const m = await prisma.mission.findFirst({ where: { id: req.params.id, userId: me(req) }, include: steps });
      if (!m) throw notFound('Encargo');
      const [activity, approvals] = await Promise.all([
        prisma.activityEvent.findMany({ where: { missionId: m.id }, orderBy: { createdAt: 'desc' }, take: 100 }),
        prisma.approval.findMany({ where: { missionId: m.id }, orderBy: { createdAt: 'desc' } }),
      ]);
      return { ...(await view([m]))[0]!, activity, approvals };
    });
    const act = (name: string, fn: (req: FastifyRequest<Id>) => Promise<unknown>) =>
      app.post<Id>(`${prefix}/missions/:id/${name}`, async (req) => {
        await fn(req);
        return { ok: true };
      });
    act('start', (req) => startMission(me(req), req.params.id, parseWith(z.object({ skip: z.array(z.string()).max(20).default([]) }), req.body ?? {}).skip, req.ip));
    act('replan', (req) => replanMission(me(req), req.params.id, parseWith(goal, req.body).goal));
    act('pause', (req) => pauseMission(me(req), req.params.id));
    act('resume', (req) => resumeMission(me(req), req.params.id));
    act('cancel', (req) => cancelMission(me(req), req.params.id, req.ip));
    act('retry', (req) => retryMission(me(req), req.params.id));
    act('repeat', (req) => repeatMission(me(req), req.params.id, parseWith(z.object({ intervalMinutes: z.number().int().min(60).max(43_200) }), req.body).intervalMinutes));
    app.post<{ Params: { id: string; stepId: string } }>(`${prefix}/missions/:id/steps/:stepId`, async (req) => {
      await reportStep(me(req), req.params.id, req.params.stepId, parseWith(report, req.body));
      return { ok: true };
    });

    /** "¿En qué grupo?": the answer, with one or with several. */
    app.post<{ Params: { id: string; stepId: string } }>(`${prefix}/missions/:id/steps/:stepId/choose`, async (req) => {
      await pickGroups(me(req), req.params.id, req.params.stepId, parseWith(z.object({ groups: z.array(z.string().max(60)).min(1).max(40) }), req.body).groups);
      return { ok: true };
    });

    /* ------------------------------ Approvals ------------------------------ */
    const version = z.object({ version: z.number().int().optional() });
    app.post<Id>(`${prefix}/approvals/:id/approve`, async (req) => approveAndExecute(me(req), req.params.id, req.ip, parseWith(version, req.body ?? {}).version));
    app.post<Id>(`${prefix}/approvals/:id/reject`, async (req) => rejectApproval(me(req), req.params.id, req.ip));
    app.patch<Id>(`${prefix}/approvals/:id`, async (req) => {
      const b = parseWith(z.object({ version: z.number().int(), fields: z.record(z.string().max(40), z.string().max(20_000)) }), req.body);
      return editApproval(me(req), req.params.id, b.version, b.fields, req.ip);
    });
    /** Approves this one and lets the same action pass by itself, within the limits given. */
    app.post<Id>(`${prefix}/approvals/:id/authorize`, async (req) => {
      const b = parseWith(authorizationInput.extend({ version: z.number().int().optional() }), req.body);
      const a = await prisma.approval.findFirst({ where: { id: req.params.id, userId: me(req) } });
      if (!a) throw notFound('Solicitud');
      if (a.status !== 'pending') throw conflict('La solicitud ya no está pendiente');
      const { version: seen, ...limits } = b;
      if (seen !== undefined && seen !== a.version) throw conflict('El contenido cambió desde que lo viste. Míralo otra vez antes de aprobar.');
      const rule = await authorizeLike(me(req), a, limits, req.ip);
      return { authorization: rule, approval: await approveAndExecute(me(req), a.id, req.ip, seen) };
    });
    app.delete<Id>(`${prefix}/authorizations/:id`, async (req) => {
      await revokeAuthorization(me(req), req.params.id, req.ip);
      return { ok: true };
    });

    /* ------------------------------ Sites ------------------------------ */
    app.post(`${prefix}/sites`, async (req) => {
      const b = parseWith(z.object({ site: z.string().min(3).max(300), level: z.enum(SITE_LEVELS), account: z.string().max(100).optional(), days: z.number().int().min(1).max(365).optional() }), req.body);
      const row = await allowSite(me(req), b, req.ip);
      // The missions that were waiting for this go on.
      await wakeWaiting(me(req), ['waiting_authorization']);
      return { ...row, origins: originsOf(row.site) };
    });
    app.delete<Id>(`${prefix}/sites/:id`, async (req) => {
      const row = await revokeSite(me(req), req.params.id, req.ip);
      if (!row) throw notFound('Permiso');
      return { ok: true, origins: originsOf(row.site) };
    });
    app.get<{ Querystring: { site?: string } }>(`${prefix}/sites/check`, async (req) => ({ blocked: noAutomation(String(req.query.site ?? ''), 'read') }));

    /* ------------------------------ Suggestions ------------------------------ */
    app.post(`${prefix}/suggestions/refresh`, async (req) => {
      await refreshSuggestions(me(req));
      return listSuggestions(me(req));
    });
    app.post<Id>(`${prefix}/suggestions/:id/accept`, async (req) => acceptSuggestion(me(req), req.params.id, origin));
    app.post<Id>(`${prefix}/suggestions/:id/reject`, async (req) => {
      await rejectSuggestion(me(req), req.params.id);
      return { ok: true };
    });
    app.post<Id>(`${prefix}/suggestions/:id/postpone`, async (req) => {
      await postponeSuggestion(me(req), req.params.id, parseWith(z.object({ days: z.number().int().min(1).max(60).default(3) }), req.body ?? {}).days);
      return { ok: true };
    });
    app.put(`${prefix}/suggestions/muted`, async (req) => {
      const b = parseWith(z.object({ type: z.enum(SUGGESTION_TYPES), muted: z.boolean() }), req.body);
      return { mutedSuggestions: await muteSuggestions(me(req), b.type, b.muted) };
    });

    /* ------------------------------ Facebook ------------------------------ */
    app.get(`${prefix}/facebook-auto`, async (req) => facebookAuto(me(req)));
    app.put(`${prefix}/facebook-auto`, async (req) => {
      const state = await turnOn(me(req), parseWith(autoInput, req.body), req.ip);
      await wakeWaiting(me(req), ['waiting_authorization']);
      return state;
    });
    app.delete(`${prefix}/facebook-auto`, async (req) => turnOff(me(req), req.ip));
    /** Reading the chats of Messenger: apart from the rest, and until a date. */
    app.put(`${prefix}/messenger`, async (req) => {
      await allowMessages(me(req), parseWith(z.object({ days: z.number().int().min(1).max(90).default(30) }), req.body ?? {}).days, req.ip);
      await wakeWaiting(me(req), ['waiting_authorization']);
      return facebookAuto(me(req));
    });
    app.delete(`${prefix}/messenger`, async (req) => {
      await forgetMessages(me(req), req.ip);
      return facebookAuto(me(req));
    });
    /** The person's WhatsApp Web: to read it, or also to write what they order. Until a date. */
    app.put(`${prefix}/whatsapp`, async (req) => {
      const state = await allowWhatsapp(me(req), parseWith(whatsappInput, req.body), req.ip);
      await wakeWaiting(me(req), ['waiting_authorization']);
      return state;
    });
    app.delete(`${prefix}/whatsapp`, async (req) => forgetWhatsapp(me(req), req.ip));
    /** Their Telegram channels: to publish there what they order without asking each time. Until a date. */
    app.put(`${prefix}/telegram`, async (req) => allowTelegram(me(req), parseWith(telegramInput, req.body ?? {}), req.ip));
    app.delete(`${prefix}/telegram`, async (req) => forgetTelegram(me(req), req.ip));
    app.post(`${prefix}/facebook-auto/groups`, async (req) => ({ id: (await readMyGroups(me(req))).id }));

    /** The person says how it went. Nothing is noted as "member" without their word. */
    app.post(`${prefix}/groups/membership`, async (req) => {
      const b = parseWith(z.object({ url: z.string().url(), name: z.string().trim().min(1).max(150), membership: z.enum(['to_join', 'requested', 'member']) }), req.body);
      const url = groupUrl(b.url);
      if (!url) throw notFound('Grupo');
      const mine = (await prisma.facebookGroup.findMany({ where: { userId: me(req) } })).find((g) => groupUrl(g.url) === url);
      if (mine) await prisma.facebookGroup.update({ where: { id: mine.id }, data: { membership: b.membership } });
      else await prisma.facebookGroup.create({ data: { userId: me(req), name: b.name, url, membership: b.membership, mode: 'assisted' } });
      await audit({ userId: me(req), actor: 'user', action: 'facebook.membership_told', result: 'success', details: { url, membership: b.membership }, ip: req.ip });
      return { ok: true };
    });

    /* ------------------------------ STOP ------------------------------ */
    app.post(`${prefix}/stop`, async (req) => emergencyStop(me(req), req.ip));
    app.post(`${prefix}/go-on`, async (req) => {
      await resumeAutomation(me(req), req.ip);
      return { ok: true };
    });
  };
}
