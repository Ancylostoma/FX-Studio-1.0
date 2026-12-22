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
      // Tailscale: the person's own computers, joined in a private network.
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      host.endsWith('.ts.net') ||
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

