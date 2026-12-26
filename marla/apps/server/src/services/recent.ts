import { PROVENANCE_REGEX } from '@marla/shared';
import { prisma } from '../db.ts';

export interface Recent {
  id: string;
  kind: 'mission' | 'publication' | 'chat' | 'review';
  title: string;
  detail: string | null;
  status: string;
  at: Date;
  /** Where the whole of it is, in the web and in the app. */
  link: string;
}

/** The first line with something to read, without labels or marks. */
export const firstLine = (text: string | null | undefined) =>
  (text ?? '')
    .replace(new RegExp(PROVENANCE_REGEX.source, 'g'), '')
    .split('\n')
    .map((l) => l.replace(/^[\s#>*-]+|\*\*|`/g, '').trim())
    .find(Boolean)
    ?.slice(0, 160) ?? null;

/** The last things that Juanita did, is doing or could not do, each one once: what an order started is told by its mission. */
export async function recentWork(userId: string, take = 8): Promise<Recent[]> {
  const [missions, publications, chats, reviews] = await Promise.all([
    prisma.mission.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take, select: { id: true, title: true, status: true, waitDetail: true, error: true, result: true, conversationId: true, updatedAt: true } }),
    prisma.publication.findMany({ where: { userId, missionId: null }, orderBy: { updatedAt: 'desc' }, take, select: { id: true, text: true, status: true, destinationName: true, updatedAt: true } }),
    prisma.agentRun.findMany({
      where: { userId, trigger: 'chat', parentRunId: null, conversationId: { not: null } },
      orderBy: { createdAt: 'desc' },
      distinct: ['conversationId'],
      take: take * 2,
      select: { id: true, conversationId: true, status: true, output: true, error: true, createdAt: true, finishedAt: true, conversation: { select: { title: true } } },
    }),
    prisma.jobRun.findMany({ where: { userId, schedule: { isNot: null } }, orderBy: { createdAt: 'desc' }, take, select: { id: true, status: true, error: true, createdAt: true, finishedAt: true, schedule: { select: { name: true } } } }),
  ]);
  const told = new Set(missions.map((m) => m.conversationId));
  const list: Recent[] = [
    ...missions.map((m) => ({ id: m.id, kind: 'mission' as const, title: m.title, detail: firstLine(m.waitDetail ?? m.error ?? m.result), status: m.status, at: m.updatedAt, link: `/control/${m.id}` })),
    ...publications.map((p) => ({ id: p.id, kind: 'publication' as const, title: firstLine(p.text) ?? 'Fotografías', detail: p.destinationName, status: p.status, at: p.updatedAt, link: `/publications?id=${p.id}` })),
    ...chats.filter((r) => !told.has(r.conversationId)).map((r) => ({ id: r.id, kind: 'chat' as const, title: r.conversation!.title, detail: firstLine(r.error ?? r.output), status: r.status, at: r.finishedAt ?? r.createdAt, link: `/assistant/${r.conversationId}` })),
    ...reviews.map((r) => ({ id: r.id, kind: 'review' as const, title: r.schedule!.name, detail: firstLine(r.error), status: r.status, at: r.finishedAt ?? r.createdAt, link: '/schedules' })),
  ];
  return list.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, take);
}
