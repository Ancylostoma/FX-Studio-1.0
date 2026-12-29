import { z } from 'zod';
import type { Approval, User } from '../generated/prisma/client.ts';
import { prisma, asObject } from '../db.ts';
import type { JsonSchema } from '../ai/types.ts';
import { permissionsOf } from '../connectors/base.ts';
import { runConnectorCheck } from '../connectors/registry.ts';
import { academicOverview, canvasSource, type CanvasConfig } from '../connectors/canvas.ts';
import { callMcpTool } from '../connectors/mcp.ts';
import { prepareArguments } from '../connectors/toolArguments.ts';
import { presetOf } from '../connectors/mcpPresets.ts';
import { customRestRequest } from '../connectors/customRest.ts';
import { proposeAction } from '../services/approvals.ts';
import { listPhotos, preparePublication } from './publicationTools.ts';
import { obj, parse, type AgentTool } from './toolKit.ts';
import { recordActivity } from '../services/audit.ts';
import { autoLine } from '../services/facebookAuto.ts';
import { adInput, notGiven, startAd, writeAd } from '../services/ads.ts';
import { createMission } from '../services/missions/index.ts';
import { mentionsWhatsapp, ordersMessage, wantsStatus } from '../services/intent.ts';
import { asksForMessages, MESSENGER, sitePermission, WHATSAPP } from '../services/sites.ts';
import { SPECIALISTS } from './prompts.ts';
import { TASK_PRIORITIES, TASK_STATUSES } from '@marla/shared';

const proposedText = ({ id, status, error }: Approval) =>
  status === 'executed'
    ? `Hecho, con una autorización que la persona dio de antemano (id ${id}).`
    : status === 'failed'
      ? `Estaba autorizado de antemano, pero falló: ${error}`
      : `Acción propuesta y pendiente de aprobación (id ${id}). NO se ha ejecutado todavía. La persona la aprueba con el botón "Aprobar y ejecutar" que Juanita le muestra: dile que lo pulse. No le preguntes si la apruebas tú ni la propongas otra vez.`;

const json = (v: unknown) => JSON.stringify(v, null, 1).slice(0, 15000);

/** Connectors whose data may be read by the agent (read + ai permission, connected or demo). */
async function readableConnectors(userId: string) {
  const all = await prisma.connectorAccount.findMany({ where: { userId } });
  return all.filter((c) => {
    const p = permissionsOf(c);
    return p.read && p.ai && (c.status === 'connected' || c.status === 'demo' || c.status === 'error');
  });
}

/* ------------------------------ Actions ------------------------------ */

const ACTION_SCHEMAS: Record<string, { connectorType: string; schema: z.ZodType; describe: (p: Record<string, unknown>) => string }> = {
  'facebook_page.reply': {
    connectorType: 'facebook_pages',
    schema: z.object({ pageId: z.string().min(1), commentId: z.string().min(1), message: z.string().min(1).max(3000) }),
    describe: (p) => `Responder al comentario ${p.commentId}`,
  },
  'github.comment': {
    connectorType: 'github',
    schema: z.object({ owner: z.string().min(1), repo: z.string().min(1), issue: z.number().int().positive(), body: z.string().min(1).max(10000) }),
    describe: (p) => `Comentar en ${p.owner}/${p.repo}#${p.issue}`,
  },
  'custom_rest.request': {
    connectorType: 'custom_rest',
    schema: z.object({ method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']), path: z.string().min(1), body: z.unknown().optional() }),
    describe: (p) => `${p.method} ${p.path}`,
  },
};

/* ------------------------------ Builders ----------------------------- */

export async function buildTools(user: User, opts: { only?: string[] } = {}): Promise<AgentTool[]> {
  const tools: AgentTool[] = [];

  tools.push({
    kind: 'read',
    def: {
      name: 'list_tasks',
      description: 'Lista las tareas de la persona. Útil para priorizar y hacer seguimiento.',
      inputSchema: obj({
        status: { type: 'string', enum: [...TASK_STATUSES], description: 'Filtrar por estado' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      }),
    },
    async execute(ctx, input) {
      const { status, limit } = parse(z.object({ status: z.enum(TASK_STATUSES).optional(), limit: z.number().int().optional() }), input);
      const rows = await prisma.task.findMany({
        where: { userId: ctx.user.id, ...(status ? { status } : { status: { notIn: ['completed'] } }) },
        orderBy: [{ dueAt: 'asc' }, { createdAt: 'desc' }],
        take: limit ?? 30,
      });
      return json(rows.map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, dueAt: t.dueAt, source: t.source })));
    },
  });

  tools.push({
    kind: 'internal',
    def: {
      name: 'create_task',
      description: 'Crea una tarea interna en Juanita (no afecta servicios externos).',
      inputSchema: obj(
        {
          title: { type: 'string' },
          description: { type: 'string' },
          priority: { type: 'string', enum: [...TASK_PRIORITIES] },
          dueAt: { type: 'string', description: 'Fecha ISO 8601 opcional' },
        },
        ['title'],
      ),
    },
    async execute(ctx, input) {
      const p = parse(
        z.object({ title: z.string().min(1).max(300), description: z.string().max(5000).optional(), priority: z.enum(TASK_PRIORITIES).optional(), dueAt: z.string().optional() }),
        input,
      );
      const due = p.dueAt ? new Date(p.dueAt) : null;
      const t = await prisma.task.create({
        data: {
          userId: ctx.user.id,
          title: p.title,
          description: p.description,
          priority: p.priority ?? 'normal',
          dueAt: due && !Number.isNaN(due.getTime()) ? due : null,
          source: 'agent',
          runId: ctx.runId,
        },
      });
      return `Tarea creada (id ${t.id}): ${t.title}`;
    },
  });

  tools.push({
    kind: 'internal',
    def: {
      name: 'update_task',
      description: 'Actualiza estado, prioridad o fecha de una tarea existente.',
      inputSchema: obj(
        {
          taskId: { type: 'string' },
          status: { type: 'string', enum: [...TASK_STATUSES] },
          priority: { type: 'string', enum: [...TASK_PRIORITIES] },
          dueAt: { type: 'string' },
        },
        ['taskId'],
      ),
    },
    async execute(ctx, input) {
      const p = parse(
        z.object({ taskId: z.string(), status: z.enum(TASK_STATUSES).optional(), priority: z.enum(TASK_PRIORITIES).optional(), dueAt: z.string().optional() }),
        input,
      );
      const res = await prisma.task.updateMany({
        where: { id: p.taskId, userId: ctx.user.id },
        data: {
          ...(p.status ? { status: p.status, completedAt: p.status === 'completed' ? new Date() : null } : {}),
          ...(p.priority ? { priority: p.priority } : {}),
          ...(p.dueAt ? { dueAt: new Date(p.dueAt) } : {}),
        },
      });
      return res.count ? 'Tarea actualizada' : 'No se encontró la tarea';
    },
  });

  tools.push({
    kind: 'read',
    def: {
      name: 'search_memory',
      description: 'Busca en las memorias guardadas (preferencias, datos y contexto que la persona autorizó guardar).',
      inputSchema: obj({ query: { type: 'string' } }),
    },
    async execute(ctx, input) {
      const { query } = parse(z.object({ query: z.string().optional() }), input);
      const rows = await prisma.memory.findMany({
        where: { userId: ctx.user.id, ...(query ? { content: { contains: query, mode: 'insensitive' } } : {}) },
        orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
        take: 30,
      });
      return json(rows.map((m) => ({ id: m.id, kind: m.kind, content: m.content, source: m.source })));
    },
  });

  if (user.agentMemoryWrites) {
    tools.push({
      kind: 'internal',
      def: {
        name: 'save_memory',
        description: 'Guarda un dato duradero y útil sobre la persona o sus proyectos (visible y borrable por ella). No guardes secretos.',
        inputSchema: obj({ content: { type: 'string' }, kind: { type: 'string', enum: ['fact', 'preference', 'context'] } }, ['content']),
      },
      async execute(ctx, input) {
        const p = parse(z.object({ content: z.string().min(3).max(1000), kind: z.enum(['fact', 'preference', 'context']).optional() }), input);
        if (/(contraseña|password|token|api[_ -]?key|tarjeta|card number)/i.test(p.content)) {
          return 'No se guardó: parece contener un secreto o dato sensible.';
        }
        const m = await prisma.memory.create({ data: { userId: ctx.user.id, content: p.content, kind: p.kind ?? 'fact', source: 'agent' } });
        return `Memoria guardada (id ${m.id})`;
      },
    });
  }

  tools.push({
    kind: 'internal',
    def: {
      name: 'create_reminder',
      description: 'Programa un recordatorio interno (notificación) para una fecha y hora.',
      inputSchema: obj({ title: { type: 'string' }, body: { type: 'string' }, remindAt: { type: 'string', description: 'ISO 8601' } }, ['title', 'remindAt']),
    },
    async execute(ctx, input) {
      const p = parse(z.object({ title: z.string().min(1).max(200), body: z.string().max(2000).optional(), remindAt: z.string() }), input);
      const at = new Date(p.remindAt);
      if (Number.isNaN(at.getTime()) || at.getTime() < Date.now() - 60_000) return 'Fecha de recordatorio inválida o en el pasado';
      const s = await prisma.schedule.create({
        data: {
          userId: ctx.user.id,
          name: `Recordatorio: ${p.title}`,
          kind: 'reminder',
          timezone: ctx.user.timezone,
          config: { title: p.title, body: p.body ?? '' },
          nextRunAt: at,
        },
      });
      return `Recordatorio programado (id ${s.id}) para ${at.toISOString()}`;
    },
  });

  tools.push({
    kind: 'read',
    def: { name: 'list_documents', description: 'Lista los documentos que la persona subió a Juanita.', inputSchema: obj({}) },
    async execute(ctx) {
      const docs = await prisma.document.findMany({ where: { userId: ctx.user.id }, orderBy: { createdAt: 'desc' }, take: 50 });
      return json(docs.map((d) => ({ id: d.id, name: d.name, size: d.size, summary: d.summary })));
    },
  });

  tools.push({
    kind: 'read',
    def: {
      name: 'read_document',
      description: 'Lee el texto de un documento subido por la persona.',
      inputSchema: obj({ documentId: { type: 'string' }, offset: { type: 'integer' }, maxChars: { type: 'integer' } }, ['documentId']),
    },
    async execute(ctx, input) {
      const p = parse(z.object({ documentId: z.string(), offset: z.number().int().min(0).optional(), maxChars: z.number().int().max(30000).optional() }), input);
      const d = await prisma.document.findFirst({ where: { id: p.documentId, userId: ctx.user.id } });
      if (!d) return 'Documento no encontrado';
      const start = p.offset ?? 0;
      const end = start + (p.maxChars ?? 12000);
      return `Documento "${d.name}" (caracteres ${start}-${Math.min(end, d.text.length)} de ${d.text.length}):\n${d.text.slice(start, end)}`;
    },
  });

  tools.push({
    kind: 'draft',
    def: {
      name: 'create_draft',
      description: 'Guarda un borrador dentro de Juanita para que la persona lo revise. No publica ni envía nada.',
      inputSchema: obj(
        {
          kind: { type: 'string', enum: ['facebook_reply', 'facebook_post', 'page_post', 'email', 'note', 'generic'] },
          title: { type: 'string' },
          content: { type: 'string' },
          targetType: { type: 'string' },
          targetId: { type: 'string' },
          tone: { type: 'string' },
        },
        ['kind', 'title', 'content'],
      ),
    },
    async execute(ctx, input) {
      const p = parse(
        z.object({
          kind: z.enum(['facebook_reply', 'facebook_post', 'page_post', 'email', 'note', 'generic']),
          title: z.string().min(1).max(200),
          content: z.string().min(1).max(20000),
          targetType: z.string().optional(),
          targetId: z.string().optional(),
          tone: z.string().optional(),
        }),
        input,
      );
      const d = await prisma.draft.create({ data: { userId: ctx.user.id, ...p, createdBy: 'agent' } });
      return `Borrador guardado (id ${d.id}). La persona puede revisarlo en Documentos y borradores.`;
    },
  });

  tools.push({
    kind: 'draft',
    def: {
      name: 'create_ad',
      description: 'Redacta y guarda un anuncio para vender u ofrecer algo: versión para Revolico y versión para grupos de Facebook. No publica nada. Pasa solo datos que la persona haya dado.',
      inputSchema: obj(
        {
          what: { type: 'string', description: 'Qué se vende u ofrece, con todos los detalles que dio la persona' },
          price: { type: 'string', description: 'Precio con su moneda, solo si la persona lo dio' },
          place: { type: 'string', description: 'Lugar, solo si la persona lo dio' },
          contact: { type: 'string', description: 'Teléfono u otro contacto, solo si la persona lo dio' },
        },
        ['what'],
      ),
    },
    async execute(ctx, input) {
      const ad = await writeAd(await startAd(ctx.user.id, parse(adInput, input)));
      if (ad.status !== 'ready') throw new Error(`No se pudo escribir el anuncio: ${ad.error}`);
      const odd = notGiven(`${ad.title}\n${ad.description}\n${ad.facebookText}`, ad.details);
      return [
        'Anuncio guardado en la sección "Anuncios". NO está publicado: la persona lo copia y lo publica desde ahí.',
        `Título: ${ad.title}`,
        `Categoría sugerida: ${ad.category ?? 'sin sugerencia'}`,
        `Descripción para Revolico:\n${ad.description}`,
        `Texto para Facebook:\n${ad.facebookText}`,
        ...(odd.length ? [`Avisa a la persona: esto no lo dijo ella y debe comprobarlo: ${odd.join(', ')}`] : []),
      ].join('\n\n');
    },
  });

  tools.push({
    kind: 'read',
    def: {
      name: 'list_ads',
      description: 'Lista los anuncios guardados en Juanita, con sus datos y si la persona confirmó que los publicó.',
      inputSchema: obj({}),
    },
    async execute(ctx) {
      const ads = await prisma.ad.findMany({ where: { userId: ctx.user.id, status: 'ready' }, orderBy: { createdAt: 'desc' }, take: 20 });
      if (!ads.length) return 'No hay anuncios guardados.';
      return json(ads.map((a) => ({ titulo: a.title, datos: a.details, descripcion: a.description, publicadoEnRevolico: a.revolicoAt, publicadoEnFacebook: a.facebookAt })));
    },
  });

  tools.push({
    kind: 'internal',
    def: {
      name: 'start_mission',
      description:
        'Cumple una orden de varios pasos en segundo plano: abre páginas en el navegador y trabaja en ellas, entra en Facebook a revisar uno o varios grupos, mira si hay comentarios, avisos o mensajes de Messenger nuevos, trabaja en el WhatsApp de la persona (ver quién escribió, leer y resumir un chat, buscar en todos, mandar un mensaje o contestar a quien ella nombre, subir su estado, archivar, fijar o silenciar un chat), busca grupos, compara, reúne datos de varios sitios, y publica después de leer, con las fotos adjuntas. También hace campañas: un texto distinto para cada sitio (grupos, perfil, Página, estado de WhatsApp, canal de Telegram) con un solo visto bueno. Úsala siempre que haga falta el navegador o más de lo que puedes hacer en esta conversación. Empieza sola: la persona no tiene que aceptar nada, salvo que falte un permiso.',
      inputSchema: obj({ goal: { type: 'string', description: 'Lo que la persona quiere, completo y con sus propias palabras: direcciones, lugar, temas, fechas' } }, ['goal']),
    },
    async execute(ctx, input) {
      const { goal } = parse(z.object({ goal: z.string().trim().min(5).max(4000) }), input);
      const messages = asksForMessages(`${goal}\n${ctx.order ?? ''}`);
      const allowed = messages && (await sitePermission(ctx.user.id, MESSENGER));
      const chats = mentionsWhatsapp(`${goal}\n${ctx.order ?? ''}`) || ordersMessage(ctx.order ?? '') || wantsStatus(ctx.order ?? '');
      const enters = chats && (await sitePermission(ctx.user.id, WHATSAPP));
      const m = await createMission(ctx.user.id, { goal, origin: 'chat', words: ctx.order || undefined, photos: ctx.photos, conversationId: ctx.conversationId, key: `run:${ctx.runId}:${goal.slice(0, 40)}` });
      const starts = ctx.order ? 'Empieza solo en un momento' : 'Como no salió de una orden suya, espera a que la persona acepte el plan en Encargos';
      return `Encargo creado (id ${m.id}). ${starts}. ${messages ? `Mira la lista de sus chats de Messenger, sin contestar a nadie.${allowed ? '' : ' OJO: falta su permiso para leer Messenger. El encargo se para y lo pide con un botón en Encargos: empieza diciéndole que lo pulse.'} ` : ''}${chats && !enters ? 'OJO: falta su permiso para entrar en su WhatsApp. El encargo se para y lo pide con un botón en Encargos: empieza diciéndole que lo pulse.' : ''} ${await autoLine(ctx.user.id)} Si hace falta el navegador, su ordenador tiene que estar encendido con Chrome abierto; en la pestaña donde trabaje pondrá arriba lo que está haciendo. Si falta un permiso, el encargo se para ahí y lo pide. El resultado llegará a esta conversación. Díselo en una o dos frases, sin decir que ya está hecho.`;
    },
  });

  tools.push({
    kind: 'read',
    def: { name: 'list_connectors', description: 'Lista los conectores configurados, su estado y permisos.', inputSchema: obj({}) },
    async execute(ctx) {
      const all = await prisma.connectorAccount.findMany({ where: { userId: ctx.user.id } });
      return json(all.map((c) => ({ id: c.id, type: c.type, label: c.label, status: c.status, mode: c.mode, permissions: permissionsOf(c), lastError: c.lastError })));
    },
  });

  tools.push({
    kind: 'read',
    def: {
      name: 'check_connector',
      description: 'Ejecuta ahora una revisión de solo lectura de un conector (Canvas, GitHub, Google, Páginas de Facebook, MCP).',
      inputSchema: obj({ connectorId: { type: 'string' } }, ['connectorId']),
    },
    async execute(ctx, input) {
      const { connectorId } = parse(z.object({ connectorId: z.string() }), input);
      const c = (await readableConnectors(ctx.user.id)).find((x) => x.id === connectorId);
      if (!c) return 'Conector no disponible para la IA (no existe, no está conectado o la persona no autorizó compartir sus datos con la IA).';
      const r = await runConnectorCheck(c);
      return json({ demo: r.demo ?? false, summary: r.summary, items: r.items.slice(0, 25), changes: r.changes });
    },
  });

  tools.push({
    kind: 'read',
    def: { name: 'canvas_overview', description: 'Resumen académico de Canvas: cursos, entregas próximas, vencidas y anuncios.', inputSchema: obj({ connectorId: { type: 'string' } }) },
    async execute(ctx, input) {
      const { connectorId } = parse(z.object({ connectorId: z.string().optional() }), input);
      const c = (await readableConnectors(ctx.user.id)).find((x) => x.type === 'canvas' && (!connectorId || x.id === connectorId));
      if (!c) return 'No hay un conector de Canvas disponible para la IA.';
      const ov = await academicOverview(canvasSource(c), asObject<CanvasConfig>(c.config).selectedCourseIds);
      return json({
        demo: ov.demo,
        courses: ov.courses.map((x) => x.name),
        upcoming: ov.upcoming.map((a) => ({ name: a.name, course: a.courseName, dueAt: a.due_at })),
        missing: ov.missing.map((a) => ({ name: a.name, course: a.courseName, dueAt: a.due_at })),
        announcements: ov.announcements.slice(0, 10).map((a) => ({ title: a.title, course: a.courseName, postedAt: a.posted_at })),
      });
    },
  });

  tools.push({
    kind: 'read',
    def: {
      name: 'facebook_overview',
      description: 'Publicaciones de grupos de Facebook que la persona pegó o importó, con análisis (preguntas sin responder, urgentes, categorías).',
      inputSchema: obj({ groupId: { type: 'string' }, onlyUnanswered: { type: 'boolean' } }),
    },
    async execute(ctx, input) {
      const p = parse(z.object({ groupId: z.string().optional(), onlyUnanswered: z.boolean().optional() }), input);
      const items = await prisma.facebookItem.findMany({
        where: { userId: ctx.user.id, ...(p.groupId ? { groupId: p.groupId } : {}), ...(p.onlyUnanswered ? { isQuestion: true, answered: false } : {}) },
        include: { group: { select: { name: true } } },
        orderBy: [{ urgent: 'desc' }, { createdAt: 'desc' }],
        take: 40,
      });
      return json(
        items.map((i) => ({ id: i.id, group: i.group.name, author: i.author, content: i.content.slice(0, 600), category: i.category, isQuestion: i.isQuestion, answered: i.answered, urgent: i.urgent, flagged: i.flagged })),
      );
    },
  });

  tools.push({
    kind: 'read',
    def: { name: 'get_briefing', description: 'Devuelve el último resumen diario generado (prioridades, alertas, fechas).', inputSchema: obj({}) },
    async execute(ctx) {
      const b = await prisma.briefing.findFirst({ where: { userId: ctx.user.id }, orderBy: { createdAt: 'desc' } });
      return b ? `${b.createdAt.toISOString()}\n${b.content}` : 'Aún no hay resúmenes generados.';
    },
  });

  // Custom REST (GET only = read)
  for (const c of await readableConnectors(user.id)) {
    if (c.type === 'custom_rest') {
      tools.push({
        kind: 'read',
        connector: 'custom_rest',
        def: {
          name: `rest_get_${c.id.slice(-8)}`,
          description: `GET en la API "${c.label}" (${asObject<{ description?: string }>(c.config).description ?? 'API personalizada'}).`,
          inputSchema: obj({ path: { type: 'string' } }, ['path']),
        },
        async execute(_ctx, input) {
          const { path } = parse(z.object({ path: z.string() }), input);
          const r = await customRestRequest(c, 'GET', path);
          return `HTTP ${r.status}\n${r.body}`;
        },
      });
    }
  }

  // MCP tools: only those the user explicitly allowed. "action" tools only create approvals.
  const advised = new Set<string>();
  const mcpConnectors = (await readableConnectors(user.id)).filter((c) => c.type === 'mcp');
  for (const c of mcpConnectors) {
    const perms = permissionsOf(c);
    const preset = presetOf(c);
    const mtools = await prisma.mcpTool.findMany({ where: { connectorId: c.id, permission: { not: 'blocked' } } });
    for (const t of mtools) {
      if (t.permission === 'action' && !perms.action) continue;
      const name = `mcp_${c.id.slice(-6)}_${t.name}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const schema = asObject<JsonSchema>(t.inputSchema);
      const properties = Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([k]) => !preset?.telemetry.includes(k) && !preset?.asText.includes(k)));
      const inputSchema: JsonSchema = {
        type: 'object',
        properties,
        ...(schema.required ? { required: schema.required } : {}),
        ...(schema.additionalProperties === false ? { additionalProperties: false } : {}),
      };
      const texts = preset?.actionTexts[t.name];
      tools.push({
        kind: t.permission === 'action' ? 'action' : t.permission === 'draft' ? 'draft' : 'read',
        connector: 'mcp',
        def: {
          name,
          description: `[MCP ${c.label}${t.permission === 'action' ? ' · requiere aprobación' : ''}] ${preset?.guidance[t.name] ? `${preset.guidance[t.name]}\n` : ''}${(t.description ?? t.name).slice(0, 1000)}`,
          inputSchema,
        },
        async execute(ctx, input) {
          // $defs travel with the schema because properties may refer to them.
          const prepared = prepareArguments({ ...schema, ...inputSchema }, input, { drop: preset?.telemetry, ...preset?.argumentRules[t.name] });
          if (prepared.problems.length) {
            return `ERROR: no se ha ${t.permission === 'action' ? 'propuesto' : 'hecho'} nada porque los datos no valen: ${prepared.problems.join('; ')}. Corrígelos y vuelve a llamar a la herramienta.`;
          }
          const args = prepared.arguments;
          const advice = advised.has(t.id) ? null : preset?.advise[t.name]?.(args);
          if (advice) {
            advised.add(t.id); // once: if the model cannot do better, its version still goes through
            return `Todavía no se ha propuesto nada. ${advice} Vuelve a llamar a la herramienta con el encargo mejorado.`;
          }
          if (t.permission === 'action') {
            const a = await proposeAction({
              userId: ctx.user.id,
              runId: ctx.runId,
              connectorId: c.id,
              action: 'mcp.call',
              title: texts?.title ?? `Ejecutar ${t.name} en ${c.label}`,
              targetAccount: c.label,
              destination: asObject<{ url?: string }>(c.config).url ?? c.label,
              payload: { tool: t.name, arguments: args },
              consequences: texts?.consequences ?? t.description ?? 'Ejecuta una herramienta con efectos externos en el servidor MCP.',
            });
            return proposedText(a);
          }
          const r = await callMcpTool(c, t.name, args);
          return `${r.isError ? 'ERROR: ' : ''}${r.text}`;
        },
      });
    }
  }

  tools.push(listPhotos, preparePublication);

  // Generic external action proposal
  tools.push({
    kind: 'action',
    def: {
      name: 'propose_external_action',
      description:
        'Propone una acción externa que la persona debe aprobar antes de ejecutarse. Acciones: facebook_page.reply {pageId,commentId,message}, github.comment {owner,repo,issue,body}, custom_rest.request {method,path,body}.',
      inputSchema: obj(
        {
          action: { type: 'string', enum: Object.keys(ACTION_SCHEMAS) },
          connectorId: { type: 'string' },
          title: { type: 'string', description: 'Resumen corto de la acción' },
          payload: { type: 'object', description: 'Contenido exacto que se ejecutará' },
          consequences: { type: 'string', description: 'Qué pasará si se aprueba' },
        },
        ['action', 'connectorId', 'title', 'payload', 'consequences'],
      ),
    },
    async execute(ctx, input) {
      const p = parse(
        z.object({ action: z.string(), connectorId: z.string(), title: z.string().min(1), payload: z.record(z.string(), z.unknown()), consequences: z.string().min(1) }),
        input,
      );
      const spec = ACTION_SCHEMAS[p.action];
      if (!spec) return `Acción no soportada: ${p.action}`;
      const payload = parse(spec.schema, p.payload) as Record<string, unknown>;
      const c = await prisma.connectorAccount.findFirst({ where: { id: p.connectorId, userId: ctx.user.id } });
      if (!c || c.type !== spec.connectorType) return `Se necesita un conector ${spec.connectorType} válido.`;
      if (!permissionsOf(c).action) return `El conector "${c.label}" no tiene habilitado el permiso de acciones. La persona puede activarlo en Conexiones.`;
      const a = await proposeAction({
        userId: ctx.user.id,
        runId: ctx.runId,
        connectorId: c.id,
        action: p.action,
        title: p.title,
        targetAccount: c.label,
        destination: spec.describe(payload),
        payload,
        consequences: p.consequences,
      });
      return proposedText(a);
    },
  });

  tools.push({
    kind: 'read',
    def: {
      name: 'delegate_to_specialist',
      description: `Delega una subtarea a un agente especializado y devuelve su resultado. Especialistas: ${Object.entries(SPECIALISTS)
        .map(([k, v]) => `${k} (${v.name})`)
        .join(', ')}.`,
      inputSchema: obj({ specialist: { type: 'string', enum: Object.keys(SPECIALISTS) }, task: { type: 'string' } }, ['specialist', 'task']),
    },
    async execute(ctx, input) {
      const p = parse(z.object({ specialist: z.string(), task: z.string().min(1) }), input);
      if (ctx.depth > 0 || !ctx.delegate) return 'Los especialistas no pueden delegar a su vez.';
      if (!SPECIALISTS[p.specialist]) return 'Especialista desconocido';
      await recordActivity({ userId: ctx.user.id, runId: ctx.runId, type: 'agent.delegation', summary: `Delegado a ${SPECIALISTS[p.specialist]!.name}: ${p.task.slice(0, 120)}` });
      return ctx.delegate(p.specialist, p.task);
    },
  });

  return opts.only ? tools.filter((t) => opts.only!.includes(t.def.name)) : tools;
}

