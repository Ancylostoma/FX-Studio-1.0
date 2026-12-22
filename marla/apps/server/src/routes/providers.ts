import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AI_PROVIDER_KINDS } from '@marla/shared';
import { prisma } from '../db.ts';
import { encryptSecret } from '../lib/crypto.ts';
import { errorMessage, notFound } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { buildProvider, computeExternal } from '../ai/index.ts';
import { costsMoney, MODELS, testProvider } from '../ai/router.ts';
import { getBudget, unblockPaid } from '../services/budget.ts';
import { ANTHROPIC_DEFAULT_MODEL, ANTHROPIC_SUGGESTED_MODELS } from '../ai/providers/anthropic.ts';
import { OllamaProvider } from '../ai/providers/ollama.ts';
import { audit } from '../services/audit.ts';
import { requireAuth } from '../http/auth.ts';
import { parseWith } from '../http/validate.ts';

/**
 * Inside a container, localhost is the container itself: Ollama running on the host machine
 * (Docker Desktop on Windows/macOS) is reached through host.docker.internal.
 */
const OLLAMA_DEFAULT_URL = existsSync('/.dockerenv') ? 'http://host.docker.internal:11434' : 'http://localhost:11434';

const publicProvider = (p: Awaited<ReturnType<typeof prisma.aiProviderConfig.findFirstOrThrow>>) => ({
  id: p.id,
  kind: p.kind,
  label: p.label,
  baseUrl: p.baseUrl,
  model: p.model,
  external: p.external,
  isDefault: p.isDefault,
  hasApiKey: Boolean(p.encryptedApiKey),
  settings: p.settings,
  lastTestAt: p.lastTestAt,
  lastTestOk: p.lastTestOk,
  lastTestError: p.lastTestError,
});

export async function providerRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/api/providers/catalog', async () => {
    // Suggest the models already installed in a local Ollama, if one answers quickly.
    const installed = await new OllamaProvider(OLLAMA_DEFAULT_URL, '', false).listModels(1500).catch(() => [] as string[]);
    return {
      anthropic: { defaultModel: ANTHROPIC_DEFAULT_MODEL, models: ANTHROPIC_SUGGESTED_MODELS, needsKey: true },
      openai_compatible: { defaultModel: '', models: [], needsKey: false, note: 'Cualquier servidor con API /chat/completions compatible' },
      ollama: { defaultModel: installed[0] ?? 'llama3.1', models: installed, needsKey: false, defaultBaseUrl: OLLAMA_DEFAULT_URL },
    };
  });

  app.get('/api/providers', async (req) => {
    const rows = await prisma.aiProviderConfig.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
    return rows.map(publicProvider);
  });

  const body = z.object({
    kind: z.enum(AI_PROVIDER_KINDS),
    label: z.string().min(1).max(80),
    model: z.string().min(1).max(120),
    baseUrl: z.string().url().optional().or(z.literal('')),
    apiKey: z.string().max(500).optional(),
    isDefault: z.boolean().optional(),
    settings: z
      .object({
        effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
        /** US dollars per million tokens, for paid services that are not Anthropic. */
        price: z.object({ input: z.number().min(0).max(1000), output: z.number().min(0).max(1000) }).optional(),
      })
      .optional(),
  });

  app.post('/api/providers', async (req) => {
    const b = parseWith(body, req.body);
    const userId = req.user!.id;
    const baseUrl = b.baseUrl || (b.kind === 'ollama' ? OLLAMA_DEFAULT_URL : null);
    const count = await prisma.aiProviderConfig.count({ where: { userId } });
    const makeDefault = b.isDefault || count === 0;
    if (makeDefault) await prisma.aiProviderConfig.updateMany({ where: { userId }, data: { isDefault: false } });
    const p = await prisma.aiProviderConfig.create({
      data: {
        userId,
        kind: b.kind,
        label: b.label,
        model: b.model,
        baseUrl,
        encryptedApiKey: b.apiKey ? encryptSecret(b.apiKey.trim()) : null,
        external: computeExternal(b.kind, baseUrl),
        isDefault: makeDefault,
        settings: b.settings ?? {},
      },
    });
    await audit({ userId, actor: 'user', action: 'provider.created', result: 'success', details: { kind: b.kind, model: b.model } });
    return publicProvider(p);
  });

  app.put<{ Params: { id: string } }>('/api/providers/:id', async (req) => {
    const b = parseWith(body.partial(), req.body);
    const userId = req.user!.id;
    const existing = await prisma.aiProviderConfig.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) throw notFound('Proveedor');
    if (b.isDefault) await prisma.aiProviderConfig.updateMany({ where: { userId }, data: { isDefault: false } });
    const baseUrl = b.baseUrl === undefined ? existing.baseUrl : b.baseUrl || null;
    const p = await prisma.aiProviderConfig.update({
      where: { id: existing.id },
      data: {
        ...(b.label ? { label: b.label } : {}),
        ...(b.model ? { model: b.model } : {}),
        baseUrl,
        external: computeExternal(b.kind ?? existing.kind, baseUrl),
        ...(b.apiKey ? { encryptedApiKey: encryptSecret(b.apiKey.trim()) } : {}),
        ...(b.isDefault !== undefined ? { isDefault: b.isDefault } : {}),
        ...(b.settings ? { settings: b.settings } : {}),
      },
    });
    return publicProvider(p);
  });

  app.delete<{ Params: { id: string } }>('/api/providers/:id', async (req) => {
    await prisma.aiProviderConfig.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    await audit({ userId: req.user!.id, actor: 'user', action: 'provider.deleted', result: 'success' });
    return { ok: true };
  });

  /** Sends a tiny request to verify credentials and model. Respects the AI consent rule. */
  app.post<{ Params: { id: string } }>('/api/providers/:id/test', async (req) => {
    const p = await prisma.aiProviderConfig.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!p) throw notFound('Proveedor');
    if (p.external && !req.user!.aiConsent) {
      return { ok: false, error: 'Autoriza el procesamiento con proveedores externos en Ajustes → Privacidad antes de probarlo.' };
    }
    try {
      // With automatic routing Claude works with Haiku and Sonnet, whatever model is written here.
      const { strategy } = await getBudget(p.userId);
      const res = await testProvider(p, p.kind === 'anthropic' && strategy !== 'fixed' ? MODELS.light : p.model);
      if (costsMoney(p)) await unblockPaid(p.userId);
      await prisma.aiProviderConfig.update({ where: { id: p.id }, data: { lastTestAt: new Date(), lastTestOk: true, lastTestError: null } });
      return { ok: true, model: res.model, reply: res.text.slice(0, 200) };
    } catch (err) {
      const msg = redactString(errorMessage(err));
      await prisma.aiProviderConfig.update({ where: { id: p.id }, data: { lastTestAt: new Date(), lastTestOk: false, lastTestError: msg } });
      return { ok: false, error: msg };
    }
  });

  app.get<{ Params: { id: string } }>('/api/providers/:id/models', async (req) => {
    const p = await prisma.aiProviderConfig.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!p) throw notFound('Proveedor');
    try {
      const provider = buildProvider(p);
      return { models: (await provider.listModels?.()) ?? [] };
    } catch (err) {
      return { models: [], error: redactString(errorMessage(err)) };
    }
  });
}
