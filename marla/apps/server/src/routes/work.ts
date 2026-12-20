import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { TASK_PRIORITIES, TASK_STATUSES } from '@marla/shared';
import { prisma } from '../db.ts';
import { notFound } from '../lib/errors.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

/** Tasks, projects and memory. */
export async function workRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  /* ------------------------------ Tasks ------------------------------ */
  app.get<{ Querystring: { status?: string; projectId?: string; includeCompleted?: string } }>('/api/tasks', async (req) => {
    const { status, projectId, includeCompleted } = req.query;
    return prisma.task.findMany({
      where: {
        userId: req.user!.id,
        ...(status ? { status } : includeCompleted === 'true' ? {} : { status: { not: 'completed' } }),
        ...(projectId ? { projectId } : {}),
      },
      orderBy: [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 300,
    });
  });

  const taskBody = z.object({
    title: z.string().min(1).max(300),
    description: z.string().max(5000).nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    dueAt: z.string().datetime({ offset: true }).nullable().optional(),
    projectId: z.string().nullable().optional(),
    parentId: z.string().nullable().optional(),
    assignedAgent: z.string().max(40).nullable().optional(),
  });

  app.post('/api/tasks', async (req) => {
    const b = parseWith(taskBody, req.body);
    return prisma.task.create({
      data: {
        userId: req.user!.id,
        title: b.title,
        description: b.description ?? null,
        status: b.status ?? 'pending',
        priority: b.priority ?? 'normal',
        dueAt: b.dueAt ? new Date(b.dueAt) : null,
        projectId: b.projectId ?? null,
        parentId: b.parentId ?? null,
        assignedAgent: b.assignedAgent ?? null,
        source: 'user',
      },
    });
  });

  app.patch<{ Params: { id: string } }>('/api/tasks/:id', async (req) => {
    const b = parseWith(taskBody.partial(), req.body);
    const existing = await prisma.task.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!existing) throw notFound('Tarea');
    return prisma.task.update({
      where: { id: existing.id },
      data: {
        ...b,
        dueAt: b.dueAt === undefined ? undefined : b.dueAt ? new Date(b.dueAt) : null,
        ...(b.status ? { completedAt: b.status === 'completed' ? new Date() : null } : {}),
      },
    });
  });

  app.delete<{ Params: { id: string } }>('/api/tasks/:id', async (req) => {
    await prisma.task.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  /* ----------------------------- Projects ---------------------------- */
  app.get('/api/projects', async (req) => {
    const projects = await prisma.project.findMany({
      where: { userId: req.user!.id },
      include: { tasks: { select: { status: true } } },
      orderBy: { updatedAt: 'desc' },
    });
    return projects.map(({ tasks, ...p }) => ({
      ...p,
      taskCount: tasks.length,
      completedCount: tasks.filter((t) => t.status === 'completed').length,
    }));
  });

  app.post('/api/projects', async (req) => {
    const b = parseWith(z.object({ name: z.string().min(1).max(120), description: z.string().max(2000).optional() }), req.body);
    return prisma.project.create({ data: { userId: req.user!.id, name: b.name, description: b.description ?? null } });
  });

  app.patch<{ Params: { id: string } }>('/api/projects/:id', async (req) => {
    const b = parseWith(
      z.object({ name: z.string().min(1).max(120).optional(), description: z.string().max(2000).nullable().optional(), status: z.enum(['active', 'archived']).optional() }),
      req.body,
    );
    const r = await prisma.project.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: b });
    if (!r.count) throw notFound('Proyecto');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (req) => {
    await prisma.project.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  /* ------------------------------ Memory ----------------------------- */
  app.get('/api/memory', async (req) =>
    prisma.memory.findMany({ where: { userId: req.user!.id }, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }] }),
  );

  app.post('/api/memory', async (req) => {
    const b = parseWith(z.object({ content: z.string().min(1).max(1000), kind: z.enum(['fact', 'preference', 'context']).optional(), pinned: z.boolean().optional() }), req.body);
    return prisma.memory.create({ data: { userId: req.user!.id, content: b.content, kind: b.kind ?? 'fact', pinned: b.pinned ?? false, source: 'user' } });
  });

  app.patch<{ Params: { id: string } }>('/api/memory/:id', async (req) => {
    const b = parseWith(z.object({ content: z.string().min(1).max(1000).optional(), pinned: z.boolean().optional(), kind: z.enum(['fact', 'preference', 'context']).optional() }), req.body);
    const r = await prisma.memory.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: b });
    if (!r.count) throw notFound('Memoria');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/memory/:id', async (req) => {
    await prisma.memory.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  app.delete('/api/memory', async (req) => {
    const r = await prisma.memory.deleteMany({ where: { userId: req.user!.id } });
    return { deleted: r.count };
  });
}
