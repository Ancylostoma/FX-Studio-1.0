import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { PUBLICATION_STATUSES } from '@marla/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { AppError, badRequest, notFound } from '../lib/errors.ts';
import type { requireAuth, requireExtension } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';
import { listDestinations } from '../services/destinations.ts';
import { deleteMedia, openSigned, originalOf, publicMedia, saveMedia, storageUsed } from '../services/media.ts';
import { cancelPublication, checkPublication, confirmByPerson, createPublication, deletePublication, getPublication, listPublications, prepareInBrowser, publicationChange, publicationInput, publicPublication, publishNow, updatePublication } from '../services/publications.ts';

const MB = 1024 * 1024;
const go = z.object({ version: z.number().int().optional(), again: z.boolean().default(false) });

/** Photos and publications: the same doors for the web, the Android app and the extension's panel. */
export function publicationRoutes(prefix: string, guard: typeof requireAuth | typeof requireExtension) {
  return async (app: FastifyInstance) => {
    app.addHook('preHandler', guard);
    const me = (req: FastifyRequest) => req.user!.id;
    type Id = { Params: { id: string } };

    /* ------------------------------ Photos ------------------------------ */
    app.get(`${prefix}/media`, async (req) => {
      const [rows, used] = await Promise.all([prisma.mediaAsset.findMany({ where: { userId: me(req) }, orderBy: { createdAt: 'desc' }, take: 200 }), storageUsed(me(req))]);
      return { media: rows.map(publicMedia), used, quota: config.MEDIA_QUOTA_MB * MB, maxBytes: config.MEDIA_MAX_MB * MB, keepDays: config.MEDIA_KEEP_DAYS };
    });

    /** One photo in each request: this way each has its own progress and can be cancelled or sent again alone. */
    app.post(`${prefix}/media`, { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
      const file = await req.file({ limits: { fileSize: config.MEDIA_MAX_MB * MB, files: 1 } });
      if (!file) throw badRequest('Falta la foto');
      let data: Buffer;
      try {
        data = await file.toBuffer();
      } catch (err) {
        if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw new AppError(413, 'too_big', `La foto pesa más de ${config.MEDIA_MAX_MB} MB`);
        throw err;
      }
      return publicMedia(await saveMedia(me(req), file.filename || 'foto', data));
    });

    app.get<Id>(`${prefix}/media/:id`, async (req) => {
      const row = await prisma.mediaAsset.findFirst({ where: { id: req.params.id, userId: me(req) } });
      if (!row) throw notFound('Foto');
      return publicMedia(row);
    });

    app.get<Id>(`${prefix}/media/:id/original`, async (req, reply) => {
      const row = await prisma.mediaAsset.findFirst({ where: { id: req.params.id, userId: me(req) } });
      if (!row) throw notFound('Foto');
      const f = await originalOf(row.id);
      return reply.type(f.mimeType).header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(row.name)}`).send(f.data);
    });

    app.delete<Id>(`${prefix}/media/:id`, async (req) => {
      await deleteMedia(me(req), req.params.id);
      return { ok: true };
    });

    /* ------------------------------ Publications ------------------------------ */
    app.get(`${prefix}/destinations`, async (req) => listDestinations(me(req)));

    app.get(`${prefix}/publications`, async (req) => {
      const q = parseWith(z.object({ conversationId: z.string().max(60).optional(), status: z.enum(PUBLICATION_STATUSES).optional() }), req.query);
      return (await listPublications(me(req), q)).map((p) => publicPublication(p));
    });
    app.post(`${prefix}/publications`, async (req) => publicPublication(await createPublication(me(req), parseWith(publicationInput, req.body))));
    app.get<Id>(`${prefix}/publications/:id`, async (req) => publicPublication(await getPublication(me(req), req.params.id)));
    app.patch<Id>(`${prefix}/publications/:id`, async (req) => publicPublication(await updatePublication(me(req), req.params.id, parseWith(publicationChange, req.body))));
    app.delete<Id>(`${prefix}/publications/:id`, async (req) => {
      await deletePublication(me(req), req.params.id);
      return { ok: true };
    });

    /** What can be done with it in the place it is for, asked now. */
    app.post<Id>(`${prefix}/publications/:id/check`, async (req) => {
      const { publication, check } = await checkPublication(me(req), req.params.id);
      return publicPublication(publication, check);
    });
    app.post<Id>(`${prefix}/publications/:id/publish`, async (req) => publicPublication(await publishNow(me(req), req.params.id, parseWith(go, req.body ?? {}), req.ip)));
    app.post<Id>(`${prefix}/publications/:id/prepare`, async (req) => publicPublication(await prepareInBrowser(me(req), req.params.id, parseWith(go, req.body ?? {}))));
    app.post<Id>(`${prefix}/publications/:id/cancel`, async (req) => publicPublication(await cancelPublication(me(req), req.params.id)));
    app.post<Id>(`${prefix}/publications/:id/confirm`, async (req) => {
      const b = parseWith(z.object({ published: z.boolean(), url: z.string().url().max(500).nullish() }), req.body);
      return publicPublication(await confirmByPerson(me(req), req.params.id, b, req.ip));
    });
  };
}

/** Opens a signed, temporary address of a photo. Without the signature, or once it expires, there is nothing here. */
export async function mediaFiles(app: FastifyInstance) {
  app.get<{ Params: { id: string }; Querystring: { v?: string; e?: string; s?: string } }>('/api/media/:id/file', async (req, reply) => {
    const f = await openSigned(req.params.id, req.query);
    return reply
      .type(f.mimeType)
      .header('cache-control', `private, max-age=${Math.max(0, f.seconds)}, immutable`)
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('x-robots-tag', 'noindex')
      .send(f.data);
  });
}
