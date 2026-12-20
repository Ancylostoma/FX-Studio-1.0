import type { AiProviderConfig } from '../generated/prisma/client.ts';
import { prisma, asObject } from '../db.ts';
import { decryptSecret } from '../lib/crypto.ts';
import { AppError } from '../lib/errors.ts';
import { config } from '../config.ts';
import { AnthropicProvider, type AnthropicSettings } from './providers/anthropic.ts';
import { OpenAiCompatibleProvider } from './providers/openai.ts';
import { OllamaProvider } from './providers/ollama.ts';
import type { AiProvider } from './types.ts';

/** Hosts considered part of the user's own infrastructure (data does not leave it). */
export function isPrivateEndpoint(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === 'host.docker.internal' ||
      host === 'ollama' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host === '::1'
    );
  } catch {
    return false;
  }
}

export function computeExternal(kind: string, baseUrl: string | null | undefined): boolean {
  if (kind === 'anthropic') return true;
  return !isPrivateEndpoint(baseUrl);
}

/** Test hook: lets tests replace the provider factory with a scripted provider. */
let override: ((cfg: AiProviderConfig) => AiProvider) | null = null;
export function setProviderOverride(fn: ((cfg: AiProviderConfig) => AiProvider) | null) {
  override = fn;
}

export function buildProvider(cfg: AiProviderConfig): AiProvider {
  if (override) return override(cfg);
  const key = cfg.encryptedApiKey ? decryptSecret(cfg.encryptedApiKey) : null;
  const settings = asObject<AnthropicSettings>(cfg.settings);
  switch (cfg.kind) {
    case 'anthropic':
      if (!key) throw new AppError(400, 'provider_missing_key', 'Falta la clave de API de Anthropic');
      return new AnthropicProvider(key, cfg.model, settings, cfg.baseUrl ?? undefined);
    case 'openai_compatible':
      if (!cfg.baseUrl) throw new AppError(400, 'provider_missing_url', 'Falta la URL base del proveedor');
      return new OpenAiCompatibleProvider(cfg.baseUrl, key, cfg.model, cfg.external);
    case 'ollama':
      return new OllamaProvider(cfg.baseUrl ?? 'http://localhost:11434', cfg.model, cfg.external, config.OLLAMA_NUM_CTX);
    default:
      throw new AppError(400, 'provider_unknown', `Proveedor desconocido: ${cfg.kind}`);
  }
}

export interface ResolvedProvider {
  provider: AiProvider;
  config: AiProviderConfig;
}

/**
 * Returns the user's default provider, enforcing the privacy rule:
 * external providers require explicit consent from the user.
 */
export async function resolveProvider(userId: string, providerId?: string | null): Promise<ResolvedProvider> {
  const cfg = providerId
    ? await prisma.aiProviderConfig.findFirst({ where: { id: providerId, userId } })
    : ((await prisma.aiProviderConfig.findFirst({ where: { userId, isDefault: true } })) ??
      (await prisma.aiProviderConfig.findFirst({ where: { userId }, orderBy: { createdAt: 'asc' } })));
  if (!cfg) {
    throw new AppError(
      409,
      'no_provider',
      'No hay ningún proveedor de IA configurado. Añade uno en Ajustes → Proveedores de IA (Anthropic, compatible con OpenAI u Ollama local).',
    );
  }
  if (cfg.external) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user?.aiConsent) {
      throw new AppError(
        403,
        'ai_consent_required',
        'Este proveedor procesa datos fuera de tu servidor. Autoriza el procesamiento en Ajustes → Privacidad antes de usarlo.',
      );
    }
  }
  return { provider: buildProvider(cfg), config: cfg };
}
