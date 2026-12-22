import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { AppError } from '../lib/errors.ts';
import { verifyPassword } from '../lib/crypto.ts';
import { audit } from '../services/audit.ts';
import { emergencyStop, resumeAutomation } from '../services/automation.ts';
import { emailConfigured, pushConfigured } from '../services/notifications.ts';
import { isValidTimezone } from '../services/scheduleMath.ts';
import { clearSessionCookies, publicUser, requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';
import { permissionsOf } from '../connectors/base.ts';

export async function settingsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/settings', async (req) => ({
    user: publicUser(req.user!),
    capabilities: { email: emailConfigured(), push: pushConfigured() },
  }));

  app.put('/api/settings', async (req) => {
    const body = parseWith(
      z.object({
        name: z.string().min(1).max(100).optional(),
        locale: z.enum(['es', 'en']).optional(),
        timezone: z.string().refine(isValidTimezone, 'Zona horaria inválida').optional(),
        aiConsent: z.boolean().optional(),
        agentMemoryWrites: z.boolean().optional(),
        retentionDays: z.number().int().min(7).max(3650).optional(),
        notifyEmail: z.boolean().optional(),
        notifyPush: z.boolean().optional(),
      }),
      req.body,
    );
    const consentChanged = body.aiConsent !== undefined && body.aiConsent !== req.user!.aiConsent;
    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: { ...body, ...(consentChanged ? { aiConsentAt: body.aiConsent ? new Date() : null } : {}) },
    });
    if (body.timezone && body.timezone !== req.user!.timezone) {
      // Keep schedules aligned with the new timezone.
      await prisma.schedule.updateMany({ where: { userId: user.id }, data: { timezone: body.timezone } });
    }
    if (consentChanged) {
      await audit({ userId: user.id, actor: 'user', action: body.aiConsent ? 'privacy.ai_consent_granted' : 'privacy.ai_consent_revoked', result: 'success', ip: req.ip });
    }
    return { user: publicUser(user) };
  });

  app.get('/api/automation', async (req) => ({ stopped: req.user!.automationStopped, stoppedAt: req.user!.automationStoppedAt }));
  app.post('/api/automation/stop', async (req) => ({ ok: true, ...(await emergencyStop(req.user!.id, req.ip)) }));
  app.post('/api/automation/resume', async (req) => {
    await resumeAutomation(req.user!.id, req.ip);
    return { ok: true };
  });

  app.post('/api/push/register', async (req) => {
    const body = parseWith(z.object({ token: z.string().min(10).max(4096), platform: z.enum(['android', 'web']) }), req.body);
    await prisma.pushDevice.upsert({
      where: { token: body.token },
      create: { userId: req.user!.id, token: body.token, platform: body.platform },
      update: { userId: req.user!.id, platform: body.platform },
    });
    return { ok: true };
  });

  /** Full data export (credentials are never included). */
  app.get('/api/account/export', async (req, reply) => {
    const userId = req.user!.id;
    const [tasks, projects, memories, conversations, approvals, schedules, notifications, connectors, groups, items, drafts, documents, briefings, activity, auditLogs] =
      await Promise.all([
        prisma.task.findMany({ where: { userId } }),
        prisma.project.findMany({ where: { userId } }),
        prisma.memory.findMany({ where: { userId } }),
        prisma.conversation.findMany({ where: { userId }, include: { messages: { select: { role: true, content: true, createdAt: true, toolName: true } } } }),
        prisma.approval.findMany({ where: { userId } }),
        prisma.schedule.findMany({ where: { userId } }),
        prisma.notification.findMany({ where: { userId } }),
        prisma.connectorAccount.findMany({ where: { userId } }),
        prisma.facebookGroup.findMany({ where: { userId } }),
        prisma.facebookItem.findMany({ where: { userId } }),
        prisma.draft.findMany({ where: { userId } }),
        prisma.document.findMany({ where: { userId } }),
        prisma.briefing.findMany({ where: { userId } }),
        prisma.activityEvent.findMany({ where: { userId } }),
        prisma.auditLog.findMany({ where: { userId } }),
      ]);
    await audit({ userId, actor: 'user', action: 'account.export', result: 'success', ip: req.ip });
    reply.header('content-disposition', `attachment; filename="juanita-export-${new Date().toISOString().slice(0, 10)}.json"`);
    return {
      exportedAt: new Date().toISOString(),
      user: publicUser(req.user!),
      tasks,
      projects,
      memories,
      conversations,
      approvals,
      schedules,
      notifications,
      connectors: connectors.map((c) => ({ id: c.id, type: c.type, label: c.label, status: c.status, mode: c.mode, permissions: permissionsOf(c), createdAt: c.createdAt })),
      facebookGroups: groups,
      facebookItems: items,
      drafts,
      documents,
      briefings,
      activity,
      auditLogs,
    };
  });

  /** Permanently deletes the account and all its data (cascade). */
  app.post('/api/account/delete', async (req, reply) => {
    const body = parseWith(z.object({ password: z.string(), confirm: z.literal('ELIMINAR') }), req.body);
    if (!(await verifyPassword(body.password, req.user!.passwordHash))) {
      throw new AppError(401, 'invalid_credentials', 'Contraseña incorrecta');
    }
    await prisma.user.delete({ where: { id: req.user!.id } });
    await audit({ userId: null, actor: 'user', action: 'account.deleted', result: 'success', details: { userIdHash: req.user!.id.slice(-6) }, ip: req.ip });
    clearSessionCookies(reply);
    return { ok: true };
  });
}
