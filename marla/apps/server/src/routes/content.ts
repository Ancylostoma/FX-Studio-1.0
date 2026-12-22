import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { extractText, getDocumentProxy } from 'unpdf';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { aiComplete } from '../ai/complete.ts';
import { getConnector, permissionsOf } from '../connectors/base.ts';
import { proposeAction } from '../services/approvals.ts';
import { audit } from '../services/audit.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

const TEXT_TYPES = /^(text\/|application\/(json|xml|csv|x-ndjson))/;

/** Drafts and documents. */
export async function contentRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  /* ------------------------------ Drafts ----------------------------- */
  app.get<{ Querystring: { status?: string } }>('/api/drafts', async (req) =>
    prisma.draft.findMany({
      where: { userId: req.user!.id, ...(req.query.status ? { status: req.query.status } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 200,
    }),
  );

  const draftBody = z.object({
    kind: z.enum(['facebook_reply', 'facebook_post', 'page_post', 'email', 'note', 'generic']),
    title: z.string().min(1).max(200),
    content: z.string().min(1).max(20000),
    targetType: z.string().max(40).nullable().optional(),
    targetId: z.string().max(100).nullable().optional(),
    tone: z.string().max(40).nullable().optional(),
  });

  app.post('/api/drafts', async (req) => {
    const b = parseWith(draftBody, req.body);
    return prisma.draft.create({ data: { userId: req.user!.id, ...b, createdBy: 'user' } });
  });

  app.patch<{ Params: { id: string } }>('/api/drafts/:id', async (req) => {
    const b = parseWith(draftBody.partial(), req.body);
    const d = await prisma.draft.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!d) throw notFound('Borrador');
    if (d.status === 'pending_approval') throw badRequest('Este borrador está pendiente de aprobación; recházalo antes de editarlo.');
    return prisma.draft.update({ where: { id: d.id }, data: { ...b, status: ['rejected', 'approved'].includes(d.status) ? 'draft' : d.status } });
  });

  app.delete<{ Params: { id: string } }>('/api/drafts/:id', async (req) => {
    await prisma.draft.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });

  /** AI rewrite suggestion. Returns a proposal; nothing is saved until the user accepts it. */
  app.post<{ Params: { id: string } }>('/api/drafts/:id/improve', async (req) => {
    const b = parseWith(z.object({ instruction: z.enum(['grammar', 'clarity', 'shorter', 'friendlier', 'formal', 'custom']), custom: z.string().max(1000).optional() }), req.body);
    const d = await prisma.draft.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!d) throw notFound('Borrador');
    const map = {
      grammar: 'Corrige ortografía y gramática sin cambiar el estilo.',
      clarity: 'Hazlo más claro y fácil de entender.',
      shorter: 'Hazlo más breve conservando lo esencial.',
      friendlier: 'Dale un tono más cercano y amable.',
      formal: 'Dale un tono más formal y profesional.',
      custom: b.custom ?? 'Mejóralo.',
    } as const;
    const text = await aiComplete(req.user!.id, 'Eres la redactora de Juanita. Devuelve SOLO el texto reescrito, sin comentarios.', `${map[b.instruction]}\n\nTexto:\n"""${d.content}"""`, { purpose: 'mejorar borrador' });
    return { suggestion: text.replace(/^"""|"""$/g, '').trim() };
  });

  /** Official publishing (Pages only): creates an approval with the exact text. */
  app.post<{ Params: { id: string } }>('/api/drafts/:id/request-approval', async (req) => {
    const b = parseWith(z.object({ connectorId: z.string(), pageId: z.string(), pageName: z.string().optional(), commentId: z.string().optional() }), req.body);
    const d = await prisma.draft.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!d) throw notFound('Borrador');
    const c = await getConnector(req.user!.id, b.connectorId);
    if (c.type !== 'facebook_pages') throw badRequest('La publicación directa solo está disponible para Páginas de Facebook');
    if (!permissionsOf(c).action) throw badRequest('Activa el permiso de acciones del conector de Páginas para poder proponer publicaciones');
    const isReply = Boolean(b.commentId);
    const approval = await proposeAction({
      userId: req.user!.id,
      connectorId: c.id,
      action: isReply ? 'facebook_page.reply' : 'facebook_page.publish',
      title: isReply ? `Responder comentario en ${b.pageName ?? b.pageId}` : `Publicar en ${b.pageName ?? b.pageId}`,
      targetAccount: c.label,
      destination: `Página de Facebook: ${b.pageName ?? b.pageId}`,
      payload: isReply ? { pageId: b.pageId, commentId: b.commentId, message: d.content } : { pageId: b.pageId, message: d.content },
      consequences: 'El texto se publicará de forma pública en la Página con tu cuenta. Podrás borrarlo luego desde Facebook.',
    });
    await prisma.draft.update({ where: { id: d.id }, data: { status: 'pending_approval', approvalId: approval.id } });
    return { approvalId: approval.id };
  });

  /** Manual publishing workflow (groups): the user publishes and confirms. */
  app.post<{ Params: { id: string } }>('/api/drafts/:id/mark-published', async (req) => {
    const b = parseWith(z.object({ url: z.string().url().optional() }), req.body);
    const d = await prisma.draft.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!d) throw notFound('Borrador');
    await prisma.draft.update({ where: { id: d.id }, data: { status: 'published_manually' } });
    if (d.targetType === 'facebook_item' && d.targetId) {
      await prisma.facebookItem.updateMany({ where: { id: d.targetId, userId: req.user!.id }, data: { answered: true } });
    }
    await audit({ userId: req.user!.id, actor: 'user', action: 'draft.published_manually', result: 'success', details: { draftId: d.id, kind: d.kind, url: b.url } });
    return { ok: true };
  });

  /* ---------------------------- Documents ---------------------------- */
  app.get('/api/documents', async (req) =>
    prisma.document.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, mimeType: true, size: true, summary: true, createdAt: true },
    }),
  );

  app.get<{ Params: { id: string } }>('/api/documents/:id', async (req) => {
    const d = await prisma.document.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!d) throw notFound('Documento');
    return d;
  });

  app.post('/api/documents', async (req) => {
    if (!req.isMultipart()) throw badRequest('Envía el archivo como multipart/form-data');
    const file = await req.file({ limits: { fileSize: config.UPLOAD_MAX_MB * 1024 * 1024 } });
    if (!file) throw badRequest('Falta el archivo');
    const buf = await file.toBuffer();
    if (file.file.truncated) throw badRequest(`El archivo supera ${config.UPLOAD_MAX_MB} MB`);
    let text: string;
    const mime = file.mimetype || 'application/octet-stream';
    const lower = file.filename.toLowerCase();
    if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const { text: pages } = await extractText(pdf, { mergePages: true });
      text = String(pages);
    } else if (TEXT_TYPES.test(mime) || /\.(txt|md|csv|json|html?|xml)$/.test(lower)) {
      text = buf.toString('utf8');
    } else {
      throw badRequest('Formato no soportado. Usa PDF, TXT, MD, CSV, JSON o HTML.');
    }
    if (!text.trim()) throw badRequest('No se pudo extraer texto del archivo (¿es un PDF escaneado?)');
    const doc = await prisma.document.create({
      data: { userId: req.user!.id, name: file.filename.slice(0, 200), mimeType: mime, size: buf.length, text: text.slice(0, 2_000_000) },
    });
    return { id: doc.id, name: doc.name, size: doc.size, chars: doc.text.length };
  });

  app.post<{ Params: { id: string } }>('/api/documents/:id/summarize', async (req) => {
    const d = await prisma.document.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!d) throw notFound('Documento');
    const summary = await aiComplete(
      req.user!.id,
      'Eres Juanita. Resume el documento en español: idea principal, puntos clave (viñetas), fechas o tareas que contiene. No inventes información.',
      `Documento "${d.name}":\n${d.text.slice(0, 150_000)}`,
      { purpose: `resumen de ${d.name}`, maxTokens: 3000 },
    );
    await prisma.document.update({ where: { id: d.id }, data: { summary } });
    return { summary };
  });

  app.delete<{ Params: { id: string } }>('/api/documents/:id', async (req) => {
    await prisma.document.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    return { ok: true };
  });
}
