import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.ts';
import { AppError } from '../lib/errors.ts';
import { createSession, requireAuth, requireExtension } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';
import { audit } from '../services/audit.ts';
import { assistOnPage, panelInput } from '../services/facebookPanel.ts';

/** What the Chrome extension can do in Juanita. Its token opens nothing else. */
export async function extensionRoutes(app: FastifyInstance) {
  /** The person connects the extension from Juanita's own page. A new connection replaces the old one. */
  app.post('/api/extension/connect', { preHandler: requireAuth }, async (req) => {
    const userId = req.user!.id;
    await prisma.session.deleteMany({ where: { userId, kind: 'extension' } });
    const { token } = await createSession(null, userId, 'extension', req.headers['user-agent']);
    await audit({ userId, actor: 'user', action: 'extension.connected', result: 'success', ip: req.ip });
    return { token };
  });

  app.post('/api/extension/disconnect', { preHandler: requireExtension }, async (req) => {
    await prisma.session.deleteMany({ where: { id: req.authSession!.id } });
    await audit({ userId: req.user!.id, actor: 'user', action: 'extension.disconnected', result: 'success', ip: req.ip });
    return { ok: true };
  });

  app.post('/api/extension/assist', { preHandler: requireExtension, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    if (req.user!.automationStopped) throw new AppError(409, 'stopped', 'La parada de emergencia está activa. Reanuda en Juanita para que pueda ayudarte.');
    return assistOnPage(req.user!.id, parseWith(panelInput, req.body));
  });
}
