import { z } from 'zod';
import type { BrowserDevice, BrowserJob, Prisma } from '../generated/prisma/client.ts';
import { prisma, isUniqueViolation } from '../db.ts';
import { AppError, notFound } from '../lib/errors.ts';
import { recordActivity } from './audit.ts';
import { onUserEvent, publishEvent } from './events.ts';
import { FACEBOOK, originsOf } from './sites.ts';
import { wakeMission } from './missions/wake.ts';

/* What Juanita asks the browser to do, one thing at a time in each site: reading Facebook does not keep a message
 * of WhatsApp waiting. The extension takes a job, does it and reports. Opening and writing can be repeated if the browser goes away halfway; pressing a button
 * or sending a message cannot: nobody knows whether it was done, so it is never tried twice. */

const LEASE_MS = 120_000;
const TRIES = 3;
/** What cannot be taken back nor done twice. */
const ONCE = ['press', 'message', 'status'];

const clip = (n: number) => z.string().transform((s) => s.slice(0, n));
const element = z.object({
  ref: z.string().max(12),
  role: z.enum(['link', 'button', 'box', 'choice', 'check']),
  name: clip(160),
  value: clip(500).optional(),
  href: clip(1000).optional(),
  options: z.array(clip(80)).max(30).optional(),
  /** Which form of the page it belongs to. */
  form: z.string().max(12).optional(),
});
export const pageInput = z.object({
  url: z.string().max(2000),
  title: clip(300),
  /** Why Juanita must not go on alone: a check for humans, a sign-in, a payment, a refusal… */
  barrier: z.enum(['captcha', 'login', 'payment', 'blocked', 'elsewhere', 'error']).nullish(),
  detail: clip(300).nullish(),
  text: clip(20_000),
  elements: z.array(element).max(160),
  /** On Facebook: the groups that the page lists. `member`: whether the page says that the person is in it. */
  groups: z.array(z.object({ title: clip(150), url: z.string().max(500), note: clip(200).nullish(), member: z.boolean().nullish() })).max(500).nullish(),
  /** On Facebook: the posts of the page that have an address, and how many comments each one says it has. */
  posts: z.array(z.object({ url: z.string().max(1000), comments: z.number().int().min(0).nullish() })).max(80).nullish(),
  /** Her window was covered all the time: the page did not draw everything, and something may be missing. */
  partial: z.boolean().nullish(),
});
export type Page = z.infer<typeof pageInput>;
export type PageElement = z.infer<typeof element>;

export const jobResult = z.object({
  ok: z.boolean(),
  /** stale: the page is no longer open. changed: it does not say what was approved. uncertain: interrupted while
   * pressing. covered: nobody can see her window, so the page does not draw itself. Nothing was done yet. */
  problem: z.enum(['stale', 'changed', 'uncertain', 'no_permission', 'refused', 'covered', 'error']).nullish(),
  detail: clip(500).nullish(),
  page: pageInput.nullish(),
  /** Read back from the box after writing in it. */
  value: clip(5000).nullish(),
  /** In WhatsApp: the chats that its list, or its search, shows. `message`: it is a message that has those words. */
  chats: z.array(z.object({ name: clip(150), unread: z.boolean().default(false), says: clip(400), message: z.boolean().default(false) })).max(80).nullish(),
});
export type Chat = NonNullable<z.infer<typeof jobResult>['chats']>[number];
export type JobResult = z.infer<typeof jobResult>;

export interface NewJob {
  userId: string;
  missionId: string;
  stepId: string;
  /** `chats`, `message`, `status` and `tidy` are of WhatsApp: looking at the list or at one chat, writing in one, posting a status, and putting a chat in order. */
  kind: 'open' | 'fill' | 'press' | 'chats' | 'message' | 'status' | 'tidy';
  site: string;
  payload: Record<string, unknown>;
  key: string;
  deviceId?: string;
}

export async function createJob(j: NewJob): Promise<BrowserJob> {
  const { key, payload, ...rest } = j;
  try {
    const job = await prisma.browserJob.create({ data: { ...rest, payload: payload as Prisma.InputJsonValue, idempotencyKey: key } });
    await publishEvent(j.userId, { type: 'browser', change: 'job' });
    return job;
  } catch (err) {
    if (isUniqueViolation(err)) return prisma.browserJob.findUniqueOrThrow({ where: { idempotencyKey: key } });
    throw err;
  }
}

/** The next thing for this browser: only on sites where Chrome gave it permission, and that it has free. */
export async function claimJob(device: BrowserDevice, busy: string[] = []): Promise<BrowserJob | null> {
  const waiting = await prisma.browserJob.findMany({ where: { userId: device.userId, status: 'queued', site: { notIn: busy }, OR: [{ deviceId: null }, { deviceId: device.id }] }, orderBy: { createdAt: 'asc' }, take: 10 });
  // Reading takes the tab of Facebook to other pages, and a post is being written there.
  const writing = waiting.some((j) => j.site === FACEBOOK) && (await prisma.publication.count({ where: { userId: device.userId, status: 'publishing', way: 'browser' } }));
  for (const job of waiting) {
    if (writing && job.site === FACEBOOK) continue;
    if (!originsOf(job.site).some((o) => device.grantedOrigins.includes(o))) continue;
    const r = await prisma.browserJob.updateMany({ where: { id: job.id, status: 'queued' }, data: { status: 'leased', deviceId: device.id, leaseUntil: new Date(Date.now() + LEASE_MS), attempts: { increment: 1 } } });
    if (r.count) return prisma.browserJob.findUniqueOrThrow({ where: { id: job.id } });
  }
  return null;
}

const back = (where: Prisma.BrowserJobWhereInput) => prisma.browserJob.updateMany({ where: { ...where, status: 'leased' }, data: { status: 'queued', leaseUntil: null, attempts: { decrement: 1 } } });

/**
 * Work that was handed to this browser and never got there: its worker stopped, or the connection dropped,
 * while it waited. The browser says which ones it has, so any other can be given again without doing it twice,
 * even pressing a button. The ones that it has are its own for a while more.
 */
export async function giveBack(device: BrowserDevice, holding: string[]) {
  await back({ deviceId: device.id, id: { notIn: holding } });
  if (holding.length) await prisma.browserJob.updateMany({ where: { deviceId: device.id, status: 'leased', id: { in: holding } }, data: { leaseUntil: new Date(Date.now() + LEASE_MS) } });
}

/**
 * Waits a little for a job while a mission is under way, so that each step does not take half a minute. `changed`
 * says if there is already something that the browser does not know: what happened before it asked gives no event.
 */
export async function waitForJob(device: BrowserDevice, seconds: number, gone: () => boolean, changed: () => Promise<boolean>, busy: string[] = []): Promise<BrowserJob | null> {
  const until = Date.now() + seconds * 1000;
  let over = false;
  let news = false;
  let wake = () => {};
  // It listens from before the first look: a job that comes between looking and waiting would be seen 5 seconds later.
  const off = onUserEvent(device.userId, (e) => {
    // A mission that begins another step, ended or waits for the person: the browser must say so now, not when
    // the time is up. The same when there is a publication to take, which is not one of these jobs.
    over ||= e.type === 'automation' || (e.type === 'publication' && e.status === 'ready_to_publish') || (e.type === 'mission' && !['planning', 'ready', 'verifying'].includes(e.status));
    if (!over && !(e.type === 'browser' && e.change === 'job')) return;
    news = true;
    wake();
  });
  try {
    for (;;) {
      if (gone()) return null;
      news = false;
      const job = await claimJob(device, busy);
      if (job && gone()) {
        await back({ id: job.id }); // it went away in that moment, and will ask again
        return null;
      }
      const left = until - Date.now();
      if (job || left <= 0 || over || (await changed())) return job;
      if (news) continue;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, 5000));
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  } finally {
    off();
  }
}

const VERB = { open: 'Abrí', fill: 'Escribí en', press: 'Pulsé un botón en', chats: 'Miré', message: 'Mandé un mensaje en', status: 'Subí un estado en', tidy: 'Ordené un chat en' } as const;

export async function finishJob(device: BrowserDevice, id: string, result: JobResult) {
  const job = await prisma.browserJob.findFirst({ where: { id, userId: device.userId, deviceId: device.id } });
  if (!job) throw notFound('Trabajo');
  if (['done', 'failed'].includes(job.status)) return { ok: true, repeated: true }; // the first report counts
  if (job.status === 'cancelled') {
    // It was stopped while the browser was at it. If the button was already pressed, the person must know.
    if (result.ok && ONCE.includes(job.kind) && !job.result) {
      await prisma.browserJob.update({ where: { id }, data: { result: { ok: true } } });
      await recordActivity({ userId: job.userId, missionId: job.missionId, type: 'browser.done', summary: job.kind === 'message' ? 'Cuando paraste, el mensaje de WhatsApp ya había salido' : job.kind === 'status' ? 'Cuando paraste, el estado de WhatsApp ya había salido' : `Cuando paraste, ya había pulsado el botón en ${job.site}`, connector: 'browser' });
    }
    return { ok: true, cancelled: true };
  }
  // Nothing was done: it waits, and the browser asks for it again when that page can be seen.
  if (result.problem === 'covered' && job.status === 'leased') return { ok: true, waits: (await back({ id })).count > 0 };
  if (job.status === 'queued') throw new AppError(409, 'not_yours', 'Este trabajo ya no es de este navegador');
  const uncertain = !result.ok && result.problem === 'uncertain';
  const r = await prisma.browserJob.updateMany({
    where: { id, status: job.status },
    data: { status: result.ok ? 'done' : uncertain ? 'uncertain' : 'failed', result: result as Prisma.InputJsonValue, error: result.ok ? null : (result.detail ?? result.problem ?? 'error'), finishedAt: new Date(), leaseUntil: null },
  });
  if (r.count) {
    await recordActivity({
      userId: job.userId,
      missionId: job.missionId,
      type: result.ok ? 'browser.done' : 'browser.failed',
      summary: result.ok ? `${VERB[job.kind as keyof typeof VERB]} ${job.site}${result.page?.title ? `: ${result.page.title}` : ''}` : `No salió en ${job.site}: ${result.detail ?? result.problem}`,
      connector: 'browser',
      dataAccessed: result.page?.url ?? null,
    });
    await wakeMission(job.missionId);
  }
  return { ok: true };
}

/** A browser that took a job and went silent: closed, asleep or without connection. */
export async function recoverJobs(now = new Date()) {
  const lost = await prisma.browserJob.findMany({ where: { status: 'leased', leaseUntil: { lt: now } } });
  for (const job of lost) {
    const data =
      ONCE.includes(job.kind)
        ? { status: 'uncertain', error: 'El navegador se fue justo al pulsar', finishedAt: now }
        : job.attempts < TRIES
          ? { status: 'queued', deviceId: job.kind === 'fill' ? job.deviceId : null }
          : { status: 'failed', error: 'El navegador no respondió', finishedAt: now };
    const r = await prisma.browserJob.updateMany({ where: { id: job.id, status: 'leased' }, data: { ...data, leaseUntil: null } });
    if (r.count) await wakeMission(job.missionId);
  }
  return lost.length;
}

export const cancelJobs = (where: { id?: string; userId?: string; missionId?: string }, reason: string) =>
  prisma.browserJob.updateMany({ where: { ...where, status: { in: ['queued', 'leased'] } }, data: { status: 'cancelled', error: reason, finishedAt: new Date(), leaseUntil: null } });
