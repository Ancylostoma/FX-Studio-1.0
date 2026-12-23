import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma, isUniqueViolation } from '../db.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { aiComplete, extractJson } from '../ai/complete.ts';
import { analyzeText, contentHash, GROUP_CAPABILITIES, parseImport, similarity, type ImportedItem } from '../connectors/facebook.ts';
import { audit, recordActivity } from '../services/audit.ts';
import { groupUrl } from '../services/communities.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

async function insertItems(userId: string, groupId: string, items: ImportedItem[], source: 'assisted' | 'import') {
  let created = 0;
  let duplicates = 0;
  for (const it of items) {
    const a = analyzeText(it.content);
    try {
      await prisma.facebookItem.create({
        data: {
          userId,
          groupId,
          kind: it.kind ?? 'post',
          author: it.author ?? null,
          content: it.content.slice(0, 20000),
          url: it.url ?? null,
          postedAt: it.postedAt ?? null,
          source,
          contentHash: contentHash(it.content, it.author),
          category: a.category,
          isQuestion: a.isQuestion,
          urgent: a.urgent,
          flagged: a.flagged,
          flagReason: a.flagReason,
          summary: a.summary,
          analyzedBy: 'rules',
        },
      });
      created++;
    } catch (err) {
      if (isUniqueViolation(err)) duplicates++;
      else throw err;
    }
  }
  await prisma.facebookGroup.update({ where: { id: groupId }, data: { lastReviewAt: new Date() } });
  return { created, duplicates };
}

export async function facebookRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/facebook/capabilities', async () => ({
    groups: GROUP_CAPABILITIES,
    pages: {
      official: 'Disponible con el conector “Páginas de Facebook” si tu app de Meta tiene aprobados pages_show_list, pages_read_engagement y pages_manage_posts.',
    },
  }));

  app.get('/api/facebook/groups', async (req) => {
    const groups = await prisma.facebookGroup.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
    const counts = await prisma.facebookItem.groupBy({
      by: ['groupId', 'isQuestion', 'answered', 'urgent'],
      where: { userId: req.user!.id },
      _count: { _all: true },
    });
    return groups.map((g) => {
      const mine = counts.filter((c) => c.groupId === g.id);
      const sum = (f: (c: (typeof mine)[number]) => boolean) => mine.filter(f).reduce((n, c) => n + c._count._all, 0);
      return {
        ...g,
        stats: {
          total: sum(() => true),
          openQuestions: sum((c) => c.isQuestion && !c.answered),
          urgent: sum((c) => c.urgent && !c.answered),
        },
        capabilities: {
          official: { status: 'not_supported', reason: GROUP_CAPABILITIES.official.reason },
          assisted: { status: 'available', reason: GROUP_CAPABILITIES.assisted.reason },
          import: { status: 'available', reason: GROUP_CAPABILITIES.import.reason },
        },
      };
    });
  });

  const groupBody = z.object({
    name: z.string().min(1).max(150),
    url: z
      .string()
      .url()
      .refine((u) => /^https:\/\/(www\.|m\.|web\.)?facebook\.com\/groups\//.test(u), 'Debe ser un enlace https://facebook.com/groups/…'),
    notes: z.string().max(2000).optional(),
    monitor: z.boolean().optional(),
    membership: z.enum(['to_join', 'requested', 'member']).optional(),
  });

  app.post('/api/facebook/groups', async (req) => {
    const b = parseWith(groupBody, req.body);
    // Juanita may have noted it before by herself: the same group is never there twice.
    const known = (await prisma.facebookGroup.findMany({ where: { userId: req.user!.id } })).find((g) => groupUrl(g.url) === groupUrl(b.url));
    if (known) return prisma.facebookGroup.update({ where: { id: known.id }, data: { name: b.name, notes: b.notes ?? known.notes, monitor: b.monitor ?? known.monitor, membership: b.membership ?? 'member' } });
    // Groups can never be "official": Meta removed the Groups API in 2024.
    return prisma.facebookGroup.create({ data: { userId: req.user!.id, name: b.name, url: b.url, notes: b.notes ?? null, monitor: b.monitor ?? true, membership: b.membership ?? 'member', mode: 'assisted' } });
  });

  app.patch<{ Params: { id: string } }>('/api/facebook/groups/:id', async (req) => {
    const b = parseWith(groupBody.partial().extend({ mode: z.enum(['assisted', 'import']).optional() }), req.body);
    const r = await prisma.facebookGroup.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: b });
    if (!r.count) throw notFound('Grupo');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/facebook/groups/:id', async (req) => {
    await prisma.facebookGroup.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  app.get<{ Params: { id: string }; Querystring: { filter?: string } }>('/api/facebook/groups/:id/items', async (req) => {
    const g = await prisma.facebookGroup.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!g) throw notFound('Grupo');
    const f = req.query.filter ?? 'all';
    const items = await prisma.facebookItem.findMany({
      where: {
        groupId: g.id,
        ...(f === 'unanswered' ? { isQuestion: true, answered: false } : {}),
        ...(f === 'urgent' ? { urgent: true, answered: false } : {}),
        ...(f === 'flagged' ? { flagged: true } : {}),
      },
      orderBy: [{ urgent: 'desc' }, { postedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 300,
    });
    // Repeated questions: compare each question with earlier ones in the group.
    const questions = items.filter((i) => i.isQuestion);
    const repeats = new Map<string, string>();
    for (let i = 0; i < questions.length; i++) {
      for (let j = i + 1; j < questions.length; j++) {
        if (similarity(questions[i]!.content, questions[j]!.content) >= 0.45) {
          repeats.set(questions[i]!.id, questions[j]!.id);
          break;
        }
      }
    }
    return items.map((i) => ({ ...i, repeatOf: repeats.get(i.id) ?? null }));
  });

  /** Mode B: the user pastes content they can see; Juanita analyzes it. */
  app.post<{ Params: { id: string } }>('/api/facebook/groups/:id/items', async (req) => {
    const item = z.object({
      content: z.string().min(1).max(20000),
      author: z.string().max(150).optional(),
      url: z.string().url().optional().or(z.literal('')),
      postedAt: z.string().optional(),
      kind: z.enum(['post', 'comment']).optional(),
    });
    const b = parseWith(z.object({ items: z.array(item).min(1).max(200) }), req.body);
    const g = await prisma.facebookGroup.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!g) throw notFound('Grupo');
    const result = await insertItems(
      req.user!.id,
      g.id,
      b.items.map((i) => ({ ...i, url: i.url || null, postedAt: i.postedAt ? new Date(i.postedAt) : null })),
      'assisted',
    );
    await recordActivity({ userId: req.user!.id, type: 'facebook.assisted', summary: `${g.name}: ${result.created} publicaciones añadidas (modo asistido)`, connector: 'facebook' });
    return result;
  });

  /** Mode C: authorized import of exports/CSV/text. */
  app.post<{ Params: { id: string } }>('/api/facebook/groups/:id/import', async (req) => {
    const g = await prisma.facebookGroup.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!g) throw notFound('Grupo');
    let filename = 'import.txt';
    let text = '';
    if (req.isMultipart()) {
      const file = await req.file();
      if (!file) throw badRequest('Falta el archivo');
      // The user must confirm they have the right to process this content (field sent before the file).
      const auth = file.fields.authorized as { value?: unknown } | undefined;
      if (auth?.value !== 'true') throw badRequest('Confirma que tienes derecho a procesar este contenido (authorized=true)');
      filename = file.filename;
      text = (await file.toBuffer()).toString('utf8');
    } else {
      const b = parseWith(z.object({ filename: z.string().max(200), text: z.string().min(1).max(10_000_000), authorized: z.literal(true) }), req.body);
      filename = b.filename;
      text = b.text;
    }
    let items: ImportedItem[];
    try {
      items = parseImport(filename, text);
    } catch (err) {
      throw badRequest(`No se pudo leer el archivo: ${(err as Error).message}`);
    }
    if (!items.length) throw badRequest('No se encontraron publicaciones en el archivo');
    const result = await insertItems(req.user!.id, g.id, items, 'import');
    await audit({ userId: req.user!.id, actor: 'user', action: 'facebook.import', result: 'success', details: { groupId: g.id, filename, ...result } });
    await recordActivity({ userId: req.user!.id, type: 'facebook.import', summary: `${g.name}: importadas ${result.created} publicaciones (${result.duplicates} duplicadas)`, connector: 'facebook' });
    return { ...result, parsed: items.length };
  });

  app.patch<{ Params: { id: string } }>('/api/facebook/items/:id', async (req) => {
    const b = parseWith(z.object({ answered: z.boolean().optional(), urgent: z.boolean().optional(), category: z.string().max(40).optional(), flagged: z.boolean().optional() }), req.body);
    const r = await prisma.facebookItem.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: b });
    if (!r.count) throw notFound('Publicación');
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/facebook/items/:id', async (req) => {
    await prisma.facebookItem.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  /** AI reply drafts in several styles. Saved as drafts for manual publishing. */
  app.post<{ Params: { id: string } }>('/api/facebook/items/:id/reply-drafts', async (req) => {
    const b = parseWith(z.object({ guidance: z.string().max(2000).optional(), styles: z.array(z.enum(['amable', 'breve', 'detallado', 'formal'])).min(1).max(4).default(['amable', 'breve', 'detallado']) }), req.body);
    const item = await prisma.facebookItem.findFirst({ where: { id: req.params.id, userId: req.user!.id }, include: { group: true } });
    if (!item) throw notFound('Publicación');
    const text = await aiComplete(
      req.user!.id,
      'Eres la community manager de Juanita. Redactas respuestas para grupos de Facebook: respetuosas, útiles, sin inventar datos y sin prometer cosas que no se sabe. Devuelve SOLO JSON: {"drafts":[{"style":"...","text":"..."}]}',
      `Grupo: ${item.group.name}\nAutor: ${item.author ?? 'desconocido'}\nPublicación:\n"""${item.content}"""\n\nEstilos pedidos: ${b.styles.join(', ')}\n${b.guidance ? `Indicaciones de la persona: ${b.guidance}` : ''}`,
      { purpose: 'borradores de respuesta para Facebook' },
    );
    const parsed = extractJson<{ drafts: Array<{ style: string; text: string }> }>(text);
    const drafts = parsed?.drafts?.length ? parsed.drafts : [{ style: 'general', text }];
    const saved = [];
    for (const d of drafts.slice(0, 4)) {
      saved.push(
        await prisma.draft.create({
          data: {
            userId: req.user!.id,
            kind: 'facebook_reply',
            targetType: 'facebook_item',
            targetId: item.id,
            title: `Respuesta (${d.style}) — ${item.group.name}`,
            content: d.text,
            tone: d.style,
            createdBy: 'agent',
          },
        }),
      );
    }
    return saved;
  });

  /** Drafts the answers to the questions a group asks before letting someone in. The person sends them. */
  app.post<{ Params: { id: string } }>('/api/facebook/groups/:id/join-answers', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const b = parseWith(z.object({ questions: z.string().min(3).max(3000), about: z.string().max(2000).default('') }), req.body);
    const g = await prisma.facebookGroup.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!g) throw notFound('Grupo');
    const text = await aiComplete(
      req.user!.id,
      'Preparas las respuestas a las preguntas que un grupo de Facebook hace antes de aceptar a alguien. Escribe en primera persona, en el idioma de las preguntas, con naturalidad y en una o dos frases por respuesta. Usa SOLO lo que la persona contó de sí misma: donde falte un dato escribe [completar] y no lo inventes. Si piden aceptar normas, responde que las leyó y las acepta solo si la persona lo dice; si no, [completar]. Devuelve SOLO JSON: {"answers":[{"question":"...","answer":"..."}]}',
      `Grupo: ${g.name}\nPreguntas:\n"""${b.questions}"""\n\nLo que la persona cuenta de sí misma:\n"""${b.about || '(nada)'}"""`,
      { purpose: 'respuestas para entrar en un grupo' },
    );
    const parsed = extractJson<{ answers?: { question?: unknown; answer?: unknown }[] }>(text);
    const answers = (parsed?.answers ?? []).filter((a) => a.answer).map((a) => ({ question: String(a.question ?? ''), answer: String(a.answer) }));
    return { answers: answers.length ? answers : [{ question: '', answer: text }] };
  });

  /** Activity summary for a group: deterministic stats + optional AI narrative. */
  app.post<{ Params: { id: string } }>('/api/facebook/groups/:id/summary', async (req) => {
    const g = await prisma.facebookGroup.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!g) throw notFound('Grupo');
    const items = await prisma.facebookItem.findMany({ where: { groupId: g.id }, orderBy: { createdAt: 'desc' }, take: 200 });
    const byCategory: Record<string, number> = {};
    for (const i of items) byCategory[i.category ?? 'general'] = (byCategory[i.category ?? 'general'] ?? 0) + 1;
    const stats = {
      total: items.length,
      questions: items.filter((i) => i.isQuestion).length,
      unanswered: items.filter((i) => i.isQuestion && !i.answered).length,
      urgent: items.filter((i) => i.urgent && !i.answered).length,
      flagged: items.filter((i) => i.flagged).length,
      byCategory,
    };
    let aiSummary: string | null = null;
    let aiError: string | null = null;
    if (items.length) {
      try {
        aiSummary = await aiComplete(
          req.user!.id,
          'Eres Juanita. Resume la actividad de un grupo de Facebook a partir de publicaciones que la persona compartió. Señala temas principales, preguntas sin responder que merecen atención y contenido potencialmente engañoso. Usa etiquetas [Verificado] (sale del contenido) y [Sugerencia]. Máximo 12 viñetas.',
          items
            .slice(0, 80)
            .map((i) => `- (${i.category}${i.isQuestion ? ', pregunta' : ''}${i.answered ? ', respondida' : ''}${i.urgent ? ', URGENTE' : ''}) ${i.author ?? 'anónimo'}: ${i.content.slice(0, 400)}`)
            .join('\n'),
          { purpose: `resumen del grupo ${g.name}` },
        );
      } catch (err) {
        aiError = (err as Error).message;
      }
    }
    return { stats, aiSummary, aiError };
  });
}
