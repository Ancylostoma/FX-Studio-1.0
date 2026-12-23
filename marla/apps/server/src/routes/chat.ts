import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { MAX_PHOTOS } from '@marla/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { AppError, notFound } from '../lib/errors.ts';
import { createPendingRun, runAgent } from '../agent/runner.ts';
import { enqueueChat } from '../queue.ts';
import { conversationApprovals } from '../services/approvals.ts';
import { ownMedia, publicMedia } from '../services/media.ts';
import { listPublications, publicPublication } from '../services/publications.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

export async function chatRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/conversations', async (req) => {
    return prisma.conversation.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      select: { id: true, title: true, projectId: true, updatedAt: true, createdAt: true },
    });
  });

  app.post('/api/conversations', async (req) => {
    const b = parseWith(z.object({ title: z.string().max(120).optional(), projectId: z.string().optional() }), req.body);
    return prisma.conversation.create({ data: { userId: req.user!.id, title: b.title || 'Nueva conversación', projectId: b.projectId ?? null } });
  });

  app.patch<{ Params: { id: string } }>('/api/conversations/:id', async (req) => {
    const b = parseWith(z.object({ title: z.string().min(1).max(120) }), req.body);
    const r = await prisma.conversation.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { title: b.title } });
    if (!r.count) throw notFound('Conversación');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/conversations/:id', async (req) => {
    await prisma.conversation.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>('/api/conversations/:id', async (req) => {
    const conv = await prisma.conversation.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!conv) throw notFound('Conversación');
    const messages = await prisma.message.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, role: true, content: true, toolCalls: true, toolName: true, runId: true, createdAt: true, documentIds: true, media: { orderBy: { position: 'asc' }, include: { asset: true } } },
    });
    const runs = await prisma.agentRun.findMany({ where: { conversationId: conv.id }, orderBy: { createdAt: 'desc' }, take: 5 });
    const [approvals, publications, documents] = await Promise.all([
      conversationApprovals(req.user!.id, conv.id, ['pending', 'executing']),
      listPublications(req.user!.id, { conversationId: conv.id }),
      prisma.document.findMany({ where: { userId: req.user!.id, id: { in: messages.flatMap((m) => m.documentIds) } }, select: { id: true, name: true } }),
    ]);
    return {
      conversation: conv,
      messages: messages.map(({ documentIds, media, ...m }) => ({ ...m, media: media.map((x) => publicMedia(x.asset)), documents: documents.filter((d) => documentIds.includes(d.id)) })),
      runs,
      approvals,
      publications: publications.map((p) => publicPublication(p)),
    };
  });

  /** Sends a message: creates a run and executes it in the worker (or inline). */
  app.post<{ Params: { id: string } }>('/api/conversations/:id/messages', async (req) => {
    const b = parseWith(
      z
        .object({ content: z.string().max(20000), mediaIds: z.array(z.string().max(60)).max(MAX_PHOTOS, `Como mucho ${MAX_PHOTOS} fotos`).default([]), documentIds: z.array(z.string().max(60)).max(5, 'Como mucho 5 archivos').default([]) })
        .refine((x) => x.content.trim() || x.mediaIds.length || x.documentIds.length, 'Escribe algo o adjunta una foto'),
      req.body,
    );
    const userId = req.user!.id;
    const conv = await prisma.conversation.findFirst({ where: { id: req.params.id, userId } });
    if (!conv) throw notFound('Conversación');
    const busy = await prisma.agentRun.findFirst({ where: { conversationId: conv.id, status: { in: ['pending', 'running'] } } });
    if (busy) throw new AppError(409, 'run_in_progress', 'Juanita todavía está trabajando en el mensaje anterior');
    const mediaIds = (await ownMedia(userId, b.mediaIds)).map((m) => m.id);
    const documentIds = [...new Set(b.documentIds)];
    if ((await prisma.document.count({ where: { userId, id: { in: documentIds } } })) !== documentIds.length) throw notFound('Archivo');
    if (conv.title === 'Nueva conversación') {
      await prisma.conversation.update({ where: { id: conv.id }, data: { title: b.content.trim().slice(0, 60) || 'Fotos' } });
    }
    const run = await createPendingRun({ userId, input: b.content, trigger: 'chat', conversationId: conv.id });
    if (config.AGENT_EXECUTION === 'inline') {
      void runAgent({ runId: run.id, userId, input: b.content, trigger: 'chat', conversationId: conv.id, mediaIds, documentIds }).catch((err) =>
        req.log.error({ err }, 'inline agent run failed'),
      );
    } else {
      await enqueueChat({ runId: run.id, userId, input: b.content, conversationId: conv.id, mediaIds, documentIds });
    }
    return { runId: run.id };
  });

  app.get<{ Params: { id: string } }>('/api/runs/:id', async (req) => {
    const run = await prisma.agentRun.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!run) throw notFound('Ejecución');
    const activity = await prisma.activityEvent.findMany({ where: { runId: run.id }, orderBy: { createdAt: 'asc' } });
    const approvals = await prisma.approval.findMany({ where: { runId: run.id } });
    return { run, activity, approvals };
  });

  app.get('/api/runs', async (req) => {
    return prisma.agentRun.findMany({ where: { userId: req.user!.id, parentRunId: null }, orderBy: { createdAt: 'desc' }, take: 50 });
  });

  app.post<{ Params: { id: string } }>('/api/runs/:id/cancel', async (req) => {
    const r = await prisma.agentRun.updateMany({
      where: { id: req.params.id, userId: req.user!.id, status: { in: ['pending', 'running'] } },
      data: { status: 'paused', error: 'Cancelado por la persona', finishedAt: new Date() },
    });
    return { ok: r.count > 0 };
  });
}
