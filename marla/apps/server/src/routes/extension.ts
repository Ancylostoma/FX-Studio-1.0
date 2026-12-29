import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { AppError, notFound } from '../lib/errors.ts';
import { requireAuth, requireExtension } from '../http/auth.ts';
import { streamEvents } from '../http/sse.ts';
import { parseWith } from '../http/validate.ts';
import { claimJob, finishJob, giveBack, jobResult, waitForJob } from '../services/browserJobs.ts';
import { mediaUrl } from '../services/media.ts';
import { createPairingCode, extensionOrigin, isOnline, pairDevice, refreshDevice, revokeDevice } from '../services/devices.ts';
import { publishEvent } from '../services/events.ts';
import { assistOnPage, panelInput } from '../services/facebookPanel.ts';
import { doingNow, jobWords } from '../services/missions/doing.ts';
import { wakeWaiting } from '../services/missions/index.ts';
import { browserOutcome, claimForBrowser, finishInBrowser, publicationReady } from '../services/publications.ts';

const work = z.object({
  version: z.string().max(20),
  paused: z.boolean().default(false),
  /** Origins that Chrome has granted to the extension. */
  origins: z.array(z.string().max(200)).max(200),
  /** The site that the person has in front, only where the extension has permission. */
  site: z.string().max(200).nullish(),
  /** The jobs that reached it and that it has not reported yet: any other one it was given got lost on the way. */
  holding: z.array(z.string().max(60)).max(50).optional(),
  /** The same, in the versions before 1.10, that did one thing at a time. */
  last: z.string().max(60).optional(),
  /** Sites where it is working now, or that it cannot see: nothing else for them. */
  busy: z.array(z.string().max(200)).max(20).default([]),
  /** The same for publications, and whether it can take one now. */
  lastPublication: z.string().max(60).optional(),
  publishes: z.boolean().default(false),
  /** Seconds that it can wait for a job, while a mission is under way. */
  wait: z.number().int().min(0).max(20).default(0),
  /** What it was told last about what is under way. */
  state: z.string().max(40).optional(),
});

/** What the Chrome extension can do in Juanita, besides the control center. */
export async function extensionRoutes(app: FastifyInstance) {
  /* ------------------------------ Connecting ------------------------------ */
  app.post('/api/extension/code', { preHandler: requireAuth }, async (req) => createPairingCode(req.user!.id));

  app.delete<{ Params: { id: string } }>('/api/extension/devices/:id', { preHandler: requireAuth }, async (req) => {
    if (!(await revokeDevice(req.user!.id, req.params.id, null, req.ip))) throw notFound('Navegador');
    return { ok: true };
  });

  const slow = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };
  app.post('/api/extension/pair', slow, async (req) => {
    const b = parseWith(z.object({ code: z.string().min(6).max(20), name: z.string().trim().min(1).max(60), version: z.string().max(20) }), req.body);
    return pairDevice(b, extensionOrigin(req), req.ip);
  });
  app.post('/api/extension/refresh', slow, async (req) => refreshDevice(parseWith(z.object({ refresh: z.string().min(20).max(100) }), req.body).refresh, extensionOrigin(req), req.ip));

  app.post('/api/extension/disconnect', { preHandler: requireExtension }, async (req) => {
    await revokeDevice(req.user!.id, req.device!.id, null, req.ip);
    return { ok: true };
  });

  app.get('/api/extension/events', { preHandler: requireExtension }, streamEvents);

  /* ------------------------------ Working ------------------------------ */
  /** The browser says that it is there and takes the next thing to do, if there is any. */
  app.post('/api/extension/work', { preHandler: requireExtension, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = parseWith(work, req.body);
    const before = req.device!;
    const userId = req.user!.id;
    const device = await prisma.browserDevice.update({
      where: { id: before.id },
      data: { lastSeenAt: new Date(), version: b.version, paused: b.paused, grantedOrigins: b.origins, currentSite: b.site ?? null },
    });
    const news = isOnline(before) !== isOnline(device) || before.grantedOrigins.join() !== device.grantedOrigins.join();
    if (news) await wakeWaiting(userId, ['waiting_browser', 'waiting_authorization']);
    if (news || before.currentSite !== device.currentSite) await publishEvent(userId, { type: 'browser', change: 'status' });

    const stopped = req.user!.automationStopped;
    let gone = false;
    reply.raw.on('close', () => (gone = !reply.raw.writableFinished));
    const idle = stopped || b.paused;
    await giveBack(device, b.holding ?? (b.last ? [b.last] : []));
    const publication = idle || !b.publishes ? null : await claimForBrowser(device, b.lastPublication);
    /** What happened between the last answer and this question: another step, an end, a post to take. */
    const changed = async () => (b.state !== undefined && (await doingNow(userId)).state !== b.state) || (b.publishes && (await publicationReady(device)));
    const job = idle || publication ? null : b.wait ? await waitForJob(device, b.wait, () => gone, changed, b.busy) : await claimJob(device, b.busy);
    const [now, asks] = await Promise.all([doingNow(userId), attention(userId)]);
    // "more": there is a mission under way that needs the browser, so it is worth asking again soon.
    return {
      job: job && { id: job.id, missionId: job.missionId, kind: job.kind, site: job.site, payload: withPhotos(job.payload), words: jobWords(job, now.missions) },
      publication,
      more: !idle && (Boolean(job) || now.busy),
      stopped,
      asks,
      missions: now.missions.map((m) => m.id),
      // For the sign at the top of the tab where she works.
      doing: now.missions,
      ended: now.ended,
      state: now.state,
    };
  });

  app.post<{ Params: { id: string } }>('/api/extension/jobs/:id/result', { preHandler: requireExtension }, async (req) => finishJob(req.device!, req.params.id, parseWith(jobResult, req.body)));

  app.post<{ Params: { id: string } }>('/api/extension/publications/:id/result', { preHandler: requireExtension }, async (req) => finishInBrowser(req.device!, req.params.id, parseWith(browserOutcome, req.body)));

  /* ------------------------------ Helping on the page that is open ------------------------------ */
  app.post('/api/extension/assist', { preHandler: requireExtension, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    if (req.user!.automationStopped) throw new AppError(409, 'stopped', 'La parada de emergencia está activa. Reanuda para que pueda ayudarte.');
    return assistOnPage(req.user!.id, parseWith(panelInput, req.body));
  });
}

/** The photos of a message travel as addresses that last a while, made when the browser takes it. */
function withPhotos(payload: unknown) {
  const { media, ...rest } = payload as { media?: string[] };
  return media ? { ...rest, photos: media.map((id, i) => ({ name: `foto-${i + 1}`, url: mediaUrl(id, 'publish') })) } : rest;
}

const ASKS: Record<string, string> = { plan: 'Mira el plan', approval: 'Necesito tu aprobación', manual: 'Te toca a ti', choose: '¿En qué grupo?', site: 'Falta un permiso' };

/** What waits for the person, so that the extension can say it once in a notification and count it. */
async function attention(userId: string) {
  const missions = await prisma.mission.findMany({ where: { userId, waitReason: { in: Object.keys(ASKS) } }, orderBy: { updatedAt: 'desc' }, take: 20 });
  return missions.map((m) => ({ id: `${m.id}:${m.waitReason}:${(m.waitDetail ?? '').slice(0, 60)}`, missionId: m.id, title: m.waitReason === 'choose' && m.waitDetail?.includes('WhatsApp') ? '¿Qué chat es?' : ASKS[m.waitReason!]!, body: `${m.title}${m.waitDetail && m.waitReason !== 'plan' ? `: ${m.waitDetail.slice(0, 200)}` : ''}` }));
}
