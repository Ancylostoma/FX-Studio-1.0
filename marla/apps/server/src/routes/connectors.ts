import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { customRestRequest } from '../connectors/customRest.ts';
import { MCP_TOOL_PERMISSIONS, DEFAULT_CONNECTOR_PERMISSIONS } from '@marla/shared';
import { config } from '../config.ts';
import { prisma, asObject, Prisma, isUniqueViolation } from '../db.ts';
import { encryptJson } from '../lib/crypto.ts';
import { badRequest, errorMessage, notFound } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { getConnector, markHealth, permissionsOf } from '../connectors/base.ts';
import { connectorCatalog, connectorType, runConnectorCheck } from '../connectors/registry.ts';
import { academicOverview, canvasSource, CanvasClient, type CanvasConfig } from '../connectors/canvas.ts';
import { GithubClient } from '../connectors/github.ts';
import { graphClient } from '../connectors/facebook.ts';
import { addChat, botToken, chatsOf, findChats, verifyTelegram, type TelegramConfig } from '../connectors/telegram.ts';
import { callMcpTool, discoverMcpTools, validateMcpUrl } from '../connectors/mcp.ts';
import { completeOAuth, startOAuth, type OAuthProviderId } from '../connectors/oauth.ts';
import { isMcpPreset, MCP_PRESETS, presetOf } from '../connectors/mcpPresets.ts';
import { proposeAction } from '../services/approvals.ts';
import { audit, recordActivity } from '../services/audit.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

const permissionsSchema = z.object({ read: z.boolean(), draft: z.boolean(), action: z.boolean(), ai: z.boolean() }).partial();

function publicConnector(c: Awaited<ReturnType<typeof prisma.connectorAccount.findFirstOrThrow>>) {
  const t = connectorType(c.type);
  const connected = c.status === 'connected';
  return {
    id: c.id,
    type: c.type,
    name: presetOf(c)?.name ?? t?.name ?? c.type,
    preset: presetOf(c)?.id ?? null,
    label: c.label,
    status: c.status,
    mode: c.mode,
    config: c.config,
    permissions: permissionsOf(c),
    hasCredentials: Boolean(c.encryptedCredentials),
    lastCheckedAt: c.lastCheckedAt,
    lastSuccessAt: c.lastSuccessAt,
    lastError: c.lastError,
    // Honest runtime maturity, layered on top of the code maturity from the catalog.
    maturity: c.status === 'demo' ? 'tested_mock' : connected && c.lastError === null && c.lastSuccessAt ? 'operational' : connected ? 'connected_real' : (t?.maturity ?? 'implemented'),
    createdAt: c.createdAt,
  };
}

/** Pointing a preset (e.g. Canva) at another URL turns it into an ordinary MCP server: it is no longer the official one. */
function mergeConfig(current: Record<string, unknown>, change: Record<string, unknown>): Prisma.InputJsonValue {
  const { preset: _ignored, ...rest } = change;
  const next: Record<string, unknown> = { ...current, ...rest };
  if (next.url !== current.url) delete next.preset;
  return next as Prisma.InputJsonValue;
}

export async function connectorRoutes(app: FastifyInstance) {
  /* OAuth callback is public: the single-use state identifies the user and connector. */
  app.get<{ Querystring: { state?: string; code?: string; error?: string; error_description?: string } }>('/api/oauth/callback', async (req, reply) => {
    const web = config.PUBLIC_WEB_URL.replace(/\/$/, '');
    if (req.query.error) {
      return reply.redirect(`${web}/#/connectors?oauth=error&message=${encodeURIComponent(req.query.error_description ?? req.query.error)}`);
    }
    if (!req.query.state || !req.query.code) return reply.redirect(`${web}/#/connectors?oauth=error&message=missing_code`);
    try {
      const { connector } = await completeOAuth(req.query.state, req.query.code);
      return reply.redirect(`${web}/#/connectors?oauth=ok&connector=${connector.id}`);
    } catch (err) {
      return reply.redirect(`${web}/#/connectors?oauth=error&message=${encodeURIComponent(redactString(errorMessage(err)))}`);
    }
  });

  app.register(async (r) => {
    r.addHook('preHandler', requireAuth);

    r.get('/api/connectors/catalog', async () => connectorCatalog());

    r.get('/api/connectors', async (req) => {
      const rows = await prisma.connectorAccount.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
      return rows.map(publicConnector);
    });

    r.post('/api/connectors', async (req) => {
      const b = parseWith(
        z.object({
          type: z.enum(['canvas', 'github', 'google', 'facebook_pages', 'telegram', 'mcp', 'custom_rest', 'canva']),
          label: z.string().min(1).max(80),
          mode: z.enum(['token', 'oauth', 'demo', 'header']),
          config: z.record(z.string(), z.unknown()).optional(),
          credentials: z
            .object({ token: z.string().max(4000).optional(), headers: z.record(z.string(), z.string().max(4000)).optional(), clientSecret: z.string().max(4000).optional() })
            .optional(),
          permissions: permissionsSchema.optional(),
        }),
        req.body,
      );
      const userId = req.user!.id;
      let cfg = { ...(b.config ?? {}) } as Record<string, unknown>;
      delete cfg.preset; // set by the server only: it stands for the provider's official URL
      // Catalog entries backed by an official MCP server are stored as ordinary MCP connectors.
      let type: string = b.type;
      if (isMcpPreset(b.type)) {
        if (b.mode !== 'oauth') throw badRequest('Esta conexión usa OAuth');
        type = 'mcp';
        cfg = { url: MCP_PRESETS[b.type].url(), preset: b.type };
      }
      if (b.type === 'canvas' && b.mode !== 'demo') {
        const url = String(cfg.baseUrl ?? '');
        if (!/^https:\/\//.test(url) && !(config.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)/.test(url))) {
          throw badRequest('La URL de Canvas debe empezar por https://');
        }
        cfg.baseUrl = url.replace(/\/+$/, '');
      }
      if (type === 'mcp') validateMcpUrl(String(cfg.url ?? ''));
      if (b.type === 'custom_rest' && !/^https:\/\//.test(String(cfg.baseUrl ?? '')) && config.NODE_ENV === 'production') {
        throw badRequest('La URL base debe usar https://');
      }

      let creds: Record<string, unknown> | null = null;
      if (b.mode === 'token') {
        if (!b.credentials?.token) throw badRequest('Falta el token');
        creds = b.type === 'canvas' ? { accessToken: b.credentials.token.trim() } : { token: b.type === 'telegram' ? botToken(b.credentials.token) : b.credentials.token.trim() };
      } else if (b.mode === 'header') {
        creds = { headers: b.credentials?.headers ?? {} };
      } else if (type === 'mcp' && b.credentials?.clientSecret) {
        creds = { oauthClientSecret: b.credentials.clientSecret.trim() };
      }

      if (type === 'telegram') {
        if (!creds) throw badRequest('Telegram se conecta con la clave de tu bot');
        cfg = {}; // the bot and its channels are what Telegram says
        // The same bot with another key: it is the one that was there, with its channels.
        const bot = (creds.token as string).split(':')[0];
        const same = (await prisma.connectorAccount.findMany({ where: { userId, type } })).find((x) => asObject<TelegramConfig>(x.config).bot?.id === bot);
        if (same) {
          await prisma.connectorAccount.update({ where: { id: same.id }, data: { encryptedCredentials: encryptJson(creds), label: b.label } });
          return verifyConnector(same.id, userId);
        }
      }

      const c = await prisma.connectorAccount.create({
        data: {
          userId,
          type,
          label: b.label,
          mode: b.mode,
          status: b.mode === 'demo' ? 'demo' : 'not_configured',
          config: cfg as Prisma.InputJsonValue,
          encryptedCredentials: creds ? encryptJson(creds) : null,
          permissions: { ...DEFAULT_CONNECTOR_PERMISSIONS, ...(b.mode === 'demo' ? { ai: true } : {}), ...(type === 'telegram' ? { action: true, ai: true } : {}), ...(b.permissions ?? {}) },
        },
      });
      await audit({ userId, actor: 'user', action: 'connector.created', connector: b.type, result: 'success', details: { mode: b.mode } });

      // Validate credentials right away (never report "connected" without a successful call).
      if (b.mode === 'token' || b.mode === 'header') {
        const verified = await verifyConnector(c.id, userId);
        return verified;
      }
      return publicConnector(c);
    });

    async function verifyConnector(id: string, userId: string) {
      const c = await getConnector(userId, id);
      try {
        if (c.type === 'canvas') {
          const src = canvasSource(c);
          if (src instanceof CanvasClient) await src.self();
        } else if (c.type === 'github') {
          const token = (await import('../connectors/base.ts')).credentialsOf<{ token: string }>(c)?.token ?? '';
          await new GithubClient(token, asObject<{ baseUrl?: string }>(c.config).baseUrl ?? 'https://api.github.com').viewer();
        } else if (c.type === 'telegram') {
          await verifyTelegram(c);
        } else if (c.type === 'mcp') {
          await discoverMcpTools(c);
        } else if (c.type === 'custom_rest') {
          // Reachability + auth check against the optional health path (default: base URL).
          const healthPath = String(asObject<{ healthPath?: string }>(c.config).healthPath ?? '');
          const r = await customRestRequest(c, 'GET', healthPath || '.');
          if (r.status === 401 || r.status === 403) throw new Error(`El servicio rechazó las credenciales (HTTP ${r.status})`);
          if (r.status >= 500) throw new Error(`El servicio respondió con error (HTTP ${r.status})`);
          if (healthPath && !r.ok) throw new Error(`La ruta de comprobación devolvió HTTP ${r.status}`);
        }
        await prisma.connectorAccount.update({ where: { id }, data: { status: 'connected' } });
        await markHealth(id, true);
      } catch (err) {
        await markHealth(id, false, redactString(errorMessage(err)));
      }
      return publicConnector(await getConnector(userId, id));
    }

    r.patch<{ Params: { id: string } }>('/api/connectors/:id', async (req) => {
      const b = parseWith(
        z.object({
          label: z.string().min(1).max(80).optional(),
          config: z.record(z.string(), z.unknown()).optional(),
          permissions: permissionsSchema.optional(),
          credentials: z.object({ token: z.string().max(4000).optional(), headers: z.record(z.string(), z.string()).optional() }).optional(),
        }),
        req.body,
      );
      const userId = req.user!.id;
      const c = await getConnector(userId, req.params.id);
      const before = permissionsOf(c);
      const permissions = { ...before, ...(b.permissions ?? {}) };
      let encryptedCredentials: string | undefined;
      if (b.credentials?.token) encryptedCredentials = encryptJson(c.type === 'canvas' ? { accessToken: b.credentials.token } : { token: c.type === 'telegram' ? botToken(b.credentials.token) : b.credentials.token });
      if (b.credentials?.headers) encryptedCredentials = encryptJson({ headers: b.credentials.headers });
      await prisma.connectorAccount.update({
        where: { id: c.id },
        data: {
          ...(b.label ? { label: b.label } : {}),
          ...(b.config && c.type !== 'telegram' ? { config: mergeConfig(asObject(c.config), b.config) } : {}),
          permissions,
          ...(encryptedCredentials ? { encryptedCredentials } : {}),
        },
      });
      if (b.permissions) {
        await audit({ userId, actor: 'user', action: 'connector.permissions_changed', connector: c.type, result: 'success', details: { before, after: permissions } });
      }
      if (encryptedCredentials) return verifyConnector(c.id, userId);
      return publicConnector(await getConnector(userId, c.id));
    });

    r.post<{ Params: { id: string } }>('/api/connectors/:id/test', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      try {
        const result = await runConnectorCheck(c);
        await markHealth(c.id, result.ok, result.ok ? undefined : result.summary);
        await recordActivity({ userId: c.userId, type: 'connector.check', summary: `${c.label}: ${result.summary}`, connector: c.type, dataAccessed: c.label });
        return { ok: result.ok, result, connector: publicConnector(await getConnector(c.userId, c.id)) };
      } catch (err) {
        const msg = redactString(errorMessage(err));
        await markHealth(c.id, false, msg);
        return { ok: false, error: msg, connector: publicConnector(await getConnector(c.userId, c.id)) };
      }
    });

    r.post<{ Params: { id: string } }>('/api/connectors/:id/disconnect', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      await prisma.connectorAccount.update({ where: { id: c.id }, data: { encryptedCredentials: null, status: 'disconnected' } });
      await audit({ userId: c.userId, actor: 'user', action: 'connector.disconnected', connector: c.type, result: 'success' });
      return { ok: true };
    });

    r.delete<{ Params: { id: string } }>('/api/connectors/:id', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      await prisma.connectorAccount.delete({ where: { id: c.id } });
      await prisma.schedule.updateMany({ where: { connectorId: c.id }, data: { enabled: false, connectorId: null } });
      await audit({ userId: c.userId, actor: 'user', action: 'connector.deleted', connector: c.type, result: 'success' });
      return { ok: true };
    });

    /* ----------------------------- Telegram ----------------------------- */
    const telegram = async (userId: string, id: string) => {
      const c = await getConnector(userId, id);
      if (c.type !== 'telegram') throw badRequest('No es un bot de Telegram');
      return c;
    };

    /** The channels and groups where the person put the bot. */
    r.post<{ Params: { id: string } }>('/api/connectors/:id/telegram/find', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => publicConnector(await findChats(await telegram(req.user!.id, req.params.id))));

    /** One by its public name. */
    r.post<{ Params: { id: string } }>('/api/connectors/:id/telegram/chats', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
      const b = parseWith(z.object({ name: z.string().trim().min(1).max(200) }), req.body);
      return publicConnector(await addChat(await telegram(req.user!.id, req.params.id), b.name));
    });

    r.delete<{ Params: { id: string; chat: string } }>('/api/connectors/:id/telegram/chats/:chat', async (req) => {
      const c = await telegram(req.user!.id, req.params.id);
      const chats = chatsOf(c).filter((x) => x.id !== req.params.chat);
      return publicConnector(await prisma.connectorAccount.update({ where: { id: c.id }, data: { config: { ...asObject<TelegramConfig>(c.config), chats } as unknown as Prisma.InputJsonValue } }));
    });

    /* ------------------------------ OAuth ------------------------------ */
    // POST (not GET): starting OAuth creates server-side state, so it is CSRF-protected like any write.
    r.post<{ Params: { provider: string } }>('/api/oauth/:provider/start', async (req) => {
      const provider = req.params.provider as OAuthProviderId | 'mcp';
      if (!['google', 'canvas', 'meta', 'mcp'].includes(provider)) throw badRequest('Proveedor OAuth desconocido');
      const b = parseWith(z.object({ connectorId: z.string().min(1) }), req.body);
      return startOAuth(req.user!.id, provider, b.connectorId);
    });

    /* ---------------------------- MCP tools ---------------------------- */
    r.get<{ Params: { id: string } }>('/api/connectors/:id/mcp-tools', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      return prisma.mcpTool.findMany({ where: { connectorId: c.id }, orderBy: { name: 'asc' } });
    });

    r.post<{ Params: { id: string } }>('/api/connectors/:id/mcp-tools/refresh', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      if (c.type !== 'mcp') throw badRequest('No es un conector MCP');
      return discoverMcpTools(c);
    });

    /** Applies the preset's recommended permissions. Only on request: until then every tool stays blocked. */
    r.post<{ Params: { id: string } }>('/api/connectors/:id/mcp-tools/recommended', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      const preset = presetOf(c);
      if (!preset) throw badRequest('Este conector no tiene permisos recomendados: elige el permiso de cada herramienta');
      const tools = await prisma.mcpTool.findMany({ where: { connectorId: c.id } });
      const allowed = tools.filter((t) => preset.recommended[t.name]);
      if (!allowed.length) throw badRequest('El servidor no ofrece ninguna de las herramientas recomendadas: elige el permiso de cada herramienta');
      const before = permissionsOf(c);
      await prisma.$transaction([
        ...tools.map((t) => prisma.mcpTool.update({ where: { id: t.id }, data: { permission: preset.recommended[t.name] ?? 'blocked' } })),
        prisma.connectorAccount.update({ where: { id: c.id }, data: { permissions: { ...before, action: true } } }),
      ]);
      await audit({
        userId: c.userId, actor: 'user', action: 'mcp.recommended_permissions', connector: 'mcp', result: 'success',
        details: { preset: preset.id, read: allowed.filter((t) => preset.recommended[t.name] === 'read').map((t) => t.name), action: allowed.filter((t) => preset.recommended[t.name] === 'action').map((t) => t.name) },
      });
      return { read: allowed.filter((t) => preset.recommended[t.name] === 'read').length, action: allowed.filter((t) => preset.recommended[t.name] === 'action').length, blocked: tools.length - allowed.length };
    });

    r.patch<{ Params: { id: string; toolId: string } }>('/api/connectors/:id/mcp-tools/:toolId', async (req) => {
      const b = parseWith(z.object({ permission: z.enum(MCP_TOOL_PERMISSIONS) }), req.body);
      const c = await getConnector(req.user!.id, req.params.id);
      const r2 = await prisma.mcpTool.updateMany({ where: { id: req.params.toolId, connectorId: c.id }, data: { permission: b.permission } });
      if (!r2.count) throw notFound('Herramienta');
      await audit({ userId: c.userId, actor: 'user', action: 'mcp.tool_permission', connector: 'mcp', result: 'success', details: { toolId: req.params.toolId, permission: b.permission } });
      return { ok: true };
    });

    /** Manual tool call from the UI. Action tools still go through an approval. */
    r.post<{ Params: { id: string; toolId: string } }>('/api/connectors/:id/mcp-tools/:toolId/call', async (req) => {
      const b = parseWith(z.object({ arguments: z.record(z.string(), z.unknown()).default({}) }), req.body);
      const c = await getConnector(req.user!.id, req.params.id);
      const tool = await prisma.mcpTool.findFirst({ where: { id: req.params.toolId, connectorId: c.id } });
      if (!tool) throw notFound('Herramienta');
      if (tool.permission === 'blocked') throw badRequest('Esta herramienta está bloqueada');
      if (tool.permission === 'action') {
        const texts = presetOf(c)?.actionTexts[tool.name];
        const a = await proposeAction({
          userId: c.userId,
          connectorId: c.id,
          action: 'mcp.call',
          title: texts?.title ?? `Ejecutar ${tool.name} en ${c.label}`,
          targetAccount: c.label,
          destination: asObject<{ url?: string }>(c.config).url ?? c.label,
          payload: { tool: tool.name, arguments: b.arguments },
          consequences: texts?.consequences ?? tool.description ?? 'Herramienta con efectos externos.',
        });
        return { approvalId: a.id };
      }
      const res = await callMcpTool(c, tool.name, b.arguments);
      await recordActivity({ userId: c.userId, type: 'tool.call', summary: `MCP ${tool.name} (manual)`, connector: 'mcp', dataAccessed: c.label });
      return res;
    });

    /* ------------------------------ Canvas ----------------------------- */
    r.get<{ Params: { id: string } }>('/api/canvas/:id/overview', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      if (c.type !== 'canvas') throw badRequest('No es un conector de Canvas');
      if (!permissionsOf(c).read) throw badRequest('El conector no tiene permiso de lectura');
      try {
        const cfg = asObject<CanvasConfig>(c.config);
        const src = canvasSource(c);
        const [overview, allCourses] = await Promise.all([academicOverview(src, cfg.selectedCourseIds), src.courses()]);
        await markHealth(c.id, true);
        return { ...overview, allCourses, selectedCourseIds: cfg.selectedCourseIds ?? [] };
      } catch (err) {
        const msg = redactString(errorMessage(err));
        await markHealth(c.id, false, msg);
        throw badRequest(`No se pudo leer Canvas: ${msg}`);
      }
    });

    r.put<{ Params: { id: string } }>('/api/canvas/:id/courses', async (req) => {
      const b = parseWith(z.object({ selectedCourseIds: z.array(z.number().int()) }), req.body);
      const c = await getConnector(req.user!.id, req.params.id);
      await prisma.connectorAccount.update({ where: { id: c.id }, data: { config: { ...asObject(c.config), selectedCourseIds: b.selectedCourseIds } } });
      return { ok: true };
    });

    r.get<{ Params: { id: string; courseId: string } }>('/api/canvas/:id/courses/:courseId/modules', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      return canvasSource(c).modules(Number(req.params.courseId));
    });

    /** Study plan: one preparation task per upcoming assignment (idempotent). Never submits anything. */
    r.post<{ Params: { id: string } }>('/api/canvas/:id/study-plan', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      const ov = await academicOverview(canvasSource(c), asObject<CanvasConfig>(c.config).selectedCourseIds);
      let created = 0;
      for (const a of ov.upcoming) {
        const due = new Date(a.due_at!);
        const prep = new Date(Math.max(Date.now() + 3600_000, due.getTime() - 2 * 86400_000));
        try {
          await prisma.task.create({
            data: {
              userId: c.userId,
              title: `Preparar: ${a.name}`,
              description: `${a.courseName}${ov.demo ? ' [DEMO]' : ''}\nEntrega: ${due.toLocaleString('es-ES')}${a.html_url ? `\n${a.html_url}` : ''}\nJuanita no entrega trabajos por ti.`,
              priority: due.getTime() - Date.now() < 72 * 3600_000 ? 'high' : 'normal',
              dueAt: prep,
              source: 'canvas',
              externalRef: `canvas:${c.id}:${a.id}:prep`,
            },
          });
          created++;
        } catch (err) {
          if (!isUniqueViolation(err)) throw err;
        }
      }
      await recordActivity({ userId: c.userId, type: 'canvas.study_plan', summary: `Plan de estudio: ${created} tareas nuevas`, connector: 'canvas' });
      return { created, considered: ov.upcoming.length };
    });

    /* ------------------------- Facebook Pages -------------------------- */
    r.get<{ Params: { id: string } }>('/api/facebook-pages/:id/pages', async (req) => {
      const c = await getConnector(req.user!.id, req.params.id);
      if (c.type !== 'facebook_pages') throw badRequest('No es un conector de Páginas');
      const pages = await graphClient(c).pages();
      return pages.map((p) => ({ id: p.id, name: p.name, canPublish: (p.tasks ?? []).includes('CREATE_CONTENT') }));
    });
  });
}
