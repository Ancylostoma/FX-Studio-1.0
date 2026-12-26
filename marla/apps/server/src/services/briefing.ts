import { prisma, Prisma } from '../db.ts';
import { resolveProvider } from '../ai/router.ts';
import { permissionsOf, markHealth } from '../connectors/base.ts';
import { runConnectorCheck } from '../connectors/registry.ts';
import { errorMessage } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { notify } from './notifications.ts';
import { recordActivity } from './audit.ts';

interface Section {
  title: string;
  lines: string[];
  /** Connector that produced the data (null = Juanita's own data). */
  connectorId: string | null;
  aiAllowed: boolean;
}

function fmtDate(d: Date | string | null | undefined, tz: string) {
  if (!d) return '';
  return new Date(d).toLocaleString('es-ES', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * Builds the daily briefing / weekly report deterministically from Juanita's data and read-only
 * connector checks. Works without any AI provider; if one is available (and the user consented),
 * an AI "top priorities" summary is added using only data the user allowed to share with AI.
 */
export async function generateBriefing(userId: string, kind: 'daily' | 'weekly' = 'daily', opts: { notifyUser?: boolean } = {}) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const tz = user.timezone;
  const now = new Date();
  const horizon = new Date(now.getTime() + (kind === 'weekly' ? 7 : 2) * 86400_000);
  const sections: Section[] = [];
  const data: Record<string, unknown> = { generatedAt: now.toISOString(), kind };

  // ---- Tasks ----
  const [overdue, dueSoon, urgent] = await Promise.all([
    prisma.task.findMany({ where: { userId, status: { notIn: ['completed'] }, dueAt: { lt: now } }, orderBy: { dueAt: 'asc' }, take: 20 }),
    prisma.task.findMany({ where: { userId, status: { notIn: ['completed'] }, dueAt: { gte: now, lte: horizon } }, orderBy: { dueAt: 'asc' }, take: 20 }),
    prisma.task.findMany({ where: { userId, status: { notIn: ['completed'] }, priority: { in: ['urgent', 'high'] }, dueAt: null }, take: 10 }),
  ]);
  const taskLines = [
    ...overdue.map((t) => `🔴 Vencida: ${t.title} (${fmtDate(t.dueAt, tz)})`),
    ...dueSoon.map((t) => `🟡 ${t.title} — ${fmtDate(t.dueAt, tz)}`),
    ...urgent.map((t) => `⚡ Prioridad ${t.priority === 'urgent' ? 'urgente' : 'alta'}: ${t.title}`),
  ];
  sections.push({ title: 'Tareas y fechas', lines: taskLines.length ? taskLines : ['Sin tareas vencidas ni próximas.'], connectorId: null, aiAllowed: true });
  data.tasks = { overdue: overdue.length, dueSoon: dueSoon.length, urgent: urgent.length };

  // ---- Approvals ----
  const approvals = await prisma.approval.findMany({ where: { userId, status: 'pending' }, orderBy: { createdAt: 'asc' }, take: 10 });
  if (approvals.length) {
    sections.push({ title: 'Esperan tu aprobación', lines: approvals.map((a) => `✋ ${a.title} → ${a.destination}`), connectorId: null, aiAllowed: true });
  }
  data.pendingApprovals = approvals.length;

  // ---- Connectors ----
  const connectors = await prisma.connectorAccount.findMany({ where: { userId } });
  const attention: string[] = [];
  const connectorResults: Array<{ id: string; type: string; ok: boolean; summary: string }> = [];
  for (const c of connectors) {
    const perms = permissionsOf(c);
    if (c.status === 'not_configured' || c.status === 'disconnected') {
      attention.push(`🔌 ${c.label}: no conectado`);
      continue;
    }
    if (!perms.read || c.type === 'mcp' || c.type === 'custom_rest') continue;
    try {
      const r = await runConnectorCheck(c);
      await markHealth(c.id, true);
      connectorResults.push({ id: c.id, type: c.type, ok: true, summary: r.summary });
      const lines = [
        `${r.demo ? '[DEMO] ' : ''}${r.summary}`,
        ...r.changes.map((x) => `🆕 ${x}`),
        ...r.items.filter((i) => i.urgent || kind === 'weekly').slice(0, 8).map((i) => `${i.urgent ? '⏰' : '•'} ${i.title}${i.detail ? ` (${i.detail})` : ''}${i.dueAt ? ` — ${fmtDate(i.dueAt, tz)}` : ''}`),
      ];
      sections.push({ title: c.label, lines, connectorId: c.id, aiAllowed: perms.ai });
    } catch (err) {
      const msg = redactString(errorMessage(err));
      await markHealth(c.id, false, msg);
      attention.push(`⚠️ ${c.label}: ${msg.slice(0, 120)}`);
      connectorResults.push({ id: c.id, type: c.type, ok: false, summary: msg });
    }
  }
  data.connectors = connectorResults;

  // ---- Facebook communities (user-provided content) ----
  const fbOpen = await prisma.facebookItem.findMany({
    where: { userId, isQuestion: true, answered: false },
    include: { group: { select: { name: true } } },
    orderBy: [{ urgent: 'desc' }, { createdAt: 'desc' }],
    take: 50,
  });
  if (fbOpen.length) {
    const byGroup = new Map<string, number>();
    for (const i of fbOpen) byGroup.set(i.group.name, (byGroup.get(i.group.name) ?? 0) + 1);
    sections.push({
      title: 'Comunidades de Facebook',
      lines: [
        ...[...byGroup.entries()].map(([g, n]) => `💬 ${g}: ${n} pregunta(s) sin responder`),
        ...fbOpen.filter((i) => i.urgent).slice(0, 5).map((i) => `🚨 Urgente en ${i.group.name}: ${i.content.slice(0, 100)}`),
      ],
      connectorId: null,
      aiAllowed: true,
    });
  }
  data.facebookOpenQuestions = fbOpen.length;

  // ---- Scheduler health ----
  const failing = await prisma.schedule.findMany({ where: { userId, lastStatus: 'failed', enabled: true } });
  for (const s of failing) attention.push(`⏱️ Revisión "${s.name}" falló: ${s.lastError?.slice(0, 100) ?? ''}`);
  if (attention.length) sections.unshift({ title: 'Requiere atención', lines: attention, connectorId: null, aiAllowed: true });

  // ---- Weekly extras ----
  if (kind === 'weekly') {
    const weekAgo = new Date(now.getTime() - 7 * 86400_000);
    const [done, runs, projects] = await Promise.all([
      prisma.task.findMany({ where: { userId, status: 'completed', completedAt: { gte: weekAgo } }, take: 30 }),
      prisma.agentRun.count({ where: { userId, createdAt: { gte: weekAgo } } }),
      prisma.project.findMany({ where: { userId, status: 'active' }, include: { tasks: { select: { status: true } } } }),
    ]);
    sections.push({
      title: 'Resumen de la semana',
      lines: [
        `✅ ${done.length} tareas completadas`,
        `🤖 ${runs} ejecuciones del agente`,
        ...projects.map((p) => {
          const total = p.tasks.length;
          const completed = p.tasks.filter((t) => t.status === 'completed').length;
          return `📁 ${p.name}: ${completed}/${total} tareas completadas`;
        }),
      ],
      connectorId: null,
      aiAllowed: true,
    });
  }

  const greeting = `${kind === 'weekly' ? 'Informe semanal' : 'Resumen del día'} — ${now.toLocaleDateString('es-ES', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' })}`;
  const render = (secs: Section[]) => [`# ${greeting}`, ...secs.map((s) => `\n## ${s.title}\n${s.lines.map((l) => `- ${l}`).join('\n')}`)].join('\n');
  const content = render(sections);

  // ---- Optional AI priorities (only AI-allowed sections are sent) ----
  let aiSummary: string | null = null;
  try {
    const { provider } = await resolveProvider({ userId, purpose: 'resumen diario' }, 'light');
    const res = await provider.chat({
      system:
        'Eres Juanita. A partir del resumen, escribe en español como máximo 5 viñetas con las prioridades de hoy, de mayor a menor importancia. Marca cada viñeta con [Verificado] si sale del resumen o [Sugerencia] si es una recomendación tuya. No inventes datos.',
      messages: [{ role: 'user', content: render(sections.filter((s) => s.aiAllowed)) }],
      maxTokens: 2000,
    });
    aiSummary = res.text || null;
  } catch {
    aiSummary = null; // No provider / no consent: the deterministic briefing is still complete.
  }

  data.title = greeting;
  data.sections = sections;
  const briefing = await prisma.briefing.create({
    data: { userId, kind, content, aiSummary, data: data as Prisma.InputJsonValue },
  });
  await recordActivity({ userId, type: 'briefing.generated', summary: `${greeting} generado`, details: { briefingId: briefing.id } });
  if (opts.notifyUser !== false) {
    await notify({
      userId,
      kind: 'briefing',
      title: greeting,
      body: (aiSummary ?? sections.map((s) => `${s.title}: ${s.lines[0] ?? ''}`).join('\n')).slice(0, 1000),
      link: '/day',
      dedupeKey: `briefing:${kind}:${now.toISOString().slice(0, 13)}`,
    });
  }
  return briefing;
}
