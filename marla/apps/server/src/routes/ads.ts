import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { notFound } from '../lib/errors.ts';
import { audit } from '../services/audit.ts';
import { adChecks, adInput, composeAd, replyToBuyer, reviewAd } from '../services/ads.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

/** Classified ads: Marla writes, the person publishes. */
export async function adRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  const own = async (userId: string, id: string) => {
    const ad = await prisma.ad.findFirst({ where: { id, userId } });
    if (!ad) throw notFound('Anuncio');
    return ad;
  };

  app.get('/api/ads', async (req) => {
    const ads = await prisma.ad.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' }, take: 200 });
    return ads.map((a) => ({ ...a, checks: adChecks(a, ads) }));
  });

  app.post('/api/ads', async (req) => composeAd(req.user!.id, parseWith(adInput, req.body)));

  app.post('/api/ads/review', async (req) => reviewAd(req.user!.id, parseWith(z.object({ text: z.string().trim().min(10).max(10000) }), req.body).text));

  app.patch<{ Params: { id: string } }>('/api/ads/:id', async (req) => {
    const b = parseWith(z.object({ title: z.string().trim().min(1).max(200), description: z.string().trim().min(1).max(10000), facebookText: z.string().trim().min(1).max(10000) }).partial(), req.body);
    const ad = await own(req.user!.id, req.params.id);
    return prisma.ad.update({ where: { id: ad.id }, data: b });
  });

  app.delete<{ Params: { id: string } }>('/api/ads/:id', async (req) => {
    await prisma.ad.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/ads/:id/reply', async (req) => {
    const b = parseWith(z.object({ message: z.string().trim().min(1).max(5000) }), req.body);
    return replyToBuyer(req.user!.id, await own(req.user!.id, req.params.id), b.message);
  });

  /** The person says whether they published it by hand. Marla never claims it on its own. */
  app.post<{ Params: { id: string } }>('/api/ads/:id/published', async (req) => {
    const b = parseWith(z.object({ site: z.enum(['revolico', 'facebook']), published: z.boolean() }), req.body);
    const ad = await own(req.user!.id, req.params.id);
    const at = b.published ? new Date() : null;
    await audit({ userId: req.user!.id, actor: 'user', action: b.published ? 'ad.published_manually' : 'ad.unpublished', result: 'success', details: { adId: ad.id, site: b.site } });
    return prisma.ad.update({ where: { id: ad.id }, data: b.site === 'revolico' ? { revolicoAt: at } : { facebookAt: at } });
  });
}
