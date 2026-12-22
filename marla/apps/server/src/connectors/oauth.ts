import { config } from '../config.ts';
import { prisma, asObject } from '../db.ts';
import { decryptSecret, encryptSecret, pkcePair, randomToken } from '../lib/crypto.ts';
import { AppError, badRequest } from '../lib/errors.ts';
import { fetchJson } from '../lib/http.ts';
import { getConnector, saveCredentials } from './base.ts';
import { discoverMcpTools } from './mcp.ts';
import { beginMcpOAuth, finishMcpOAuth } from './mcpOAuth.ts';
import { audit } from '../services/audit.ts';

/* Generic OAuth 2.0 authorization-code flow with state validation and PKCE (S256) where supported. */

export type OAuthProviderId = 'google' | 'canvas' | 'meta';

interface ProviderSpec {
  authUrl: string;
  tokenUrl: string;
  clientId?: string;
  clientSecret?: string;
  scopes: string[];
  pkce: boolean;
  extraAuthParams?: Record<string, string>;
  /** How the token endpoint expects the request. */
  tokenMethod: 'POST_FORM' | 'GET_QUERY';
}

const overrides: Partial<Record<OAuthProviderId, Partial<ProviderSpec>>> = {};
/** Test hook to point a provider at a mock authorization server. */
export function setOAuthOverride(provider: OAuthProviderId, spec: Partial<ProviderSpec> | null) {
  if (spec) overrides[provider] = spec;
  else delete overrides[provider];
}

function spec(provider: OAuthProviderId, canvasBaseUrl?: string): ProviderSpec {
  let s: ProviderSpec;
  if (provider === 'google') {
    s = {
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      clientId: config.GOOGLE_CLIENT_ID,
      clientSecret: config.GOOGLE_CLIENT_SECRET,
      scopes: [
        'openid',
        'email',
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/calendar.readonly',
      ],
      pkce: true,
      extraAuthParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
      tokenMethod: 'POST_FORM',
    };
  } else if (provider === 'canvas') {
    const base = canvasBaseUrl ?? config.CANVAS_OAUTH_BASE_URL;
    if (!base) throw badRequest('Falta la URL de Canvas para OAuth');
    s = {
      authUrl: new URL('/login/oauth2/auth', base).toString(),
      tokenUrl: new URL('/login/oauth2/token', base).toString(),
      clientId: config.CANVAS_OAUTH_CLIENT_ID,
      clientSecret: config.CANVAS_OAUTH_CLIENT_SECRET,
      scopes: [],
      pkce: false,
      tokenMethod: 'POST_FORM',
    };
  } else {
    const v = config.META_GRAPH_VERSION;
    s = {
      authUrl: `https://www.facebook.com/${v}/dialog/oauth`,
      tokenUrl: `https://graph.facebook.com/${v}/oauth/access_token`,
      clientId: config.META_APP_ID,
      clientSecret: config.META_APP_SECRET,
      // Pages only. Group permissions (publish_to_groups, groups_access_member_info) were removed by Meta in 2024.
      scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
      pkce: false,
      tokenMethod: 'GET_QUERY',
    };
  }
  return { ...s, ...(overrides[provider] ?? {}) };
}

export function oauthConfigured(provider: OAuthProviderId): boolean {
  try {
    const s = spec(provider, provider === 'canvas' ? 'https://example.invalid' : undefined);
    return Boolean(s.clientId && s.clientSecret);
  } catch {
    return false;
  }
}

export const redirectUri = () => `${config.PUBLIC_API_URL.replace(/\/$/, '')}/api/oauth/callback`;

const STATE_TTL_MS = 10 * 60_000;

/** `mcp` discovers the provider at run time; the others are configured on the server. */
export async function startOAuth(userId: string, provider: OAuthProviderId | 'mcp', connectorId: string) {
  const connector = await prisma.connectorAccount.findFirst({ where: { id: connectorId, userId } });
  if (!connector) throw badRequest('Conector no encontrado');
  if (provider === 'mcp') {
    if (connector.type !== 'mcp' || connector.mode !== 'oauth') throw badRequest('Este conector no usa OAuth');
    const state = randomToken(32);
    const { url, codeVerifier } = await beginMcpOAuth(connector, redirectUri(), state);
    await prisma.oAuthState.create({
      data: { userId, provider, state, connectorId, encryptedVerifier: encryptSecret(codeVerifier), redirectUri: redirectUri(), expiresAt: new Date(Date.now() + STATE_TTL_MS) },
    });
    return { url };
  }
  const canvasBase = provider === 'canvas' ? asObject<{ baseUrl?: string }>(connector.config).baseUrl : undefined;
  const s = spec(provider, canvasBase);
  if (!s.clientId || !s.clientSecret) {
    throw new AppError(
      409,
      'oauth_not_configured',
      `La integración OAuth de ${provider} no está configurada en el servidor (faltan client id/secret). Consulta CONNECTORS.md.`,
    );
  }
  const state = randomToken(32);
  const pkce = s.pkce ? pkcePair() : null;
  await prisma.oAuthState.create({
    data: {
      userId,
      provider,
      state,
      connectorId,
      encryptedVerifier: pkce ? encryptSecret(pkce.verifier) : null,
      redirectUri: redirectUri(),
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    },
  });
  const url = new URL(s.authUrl);
  url.searchParams.set('client_id', s.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri());
  url.searchParams.set('state', state);
  if (s.scopes.length) url.searchParams.set('scope', s.scopes.join(provider === 'meta' ? ',' : ' '));
  if (pkce) {
    url.searchParams.set('code_challenge', pkce.challenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  for (const [k, v] of Object.entries(s.extraAuthParams ?? {})) url.searchParams.set(k, v);
  return { url: url.toString() };
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
}

async function exchange(s: ProviderSpec, params: Record<string, string>): Promise<TokenResponse> {
  if (s.tokenMethod === 'GET_QUERY') {
    const url = new URL(s.tokenUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return (await fetchJson<TokenResponse>(url.toString())).data;
  }
  return (
    await fetchJson<TokenResponse>(s.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams(params),
    })
  ).data;
}

/** Validates state (single use, not expired), exchanges the code and stores encrypted tokens. */
export async function completeOAuth(state: string, code: string) {
  const row = await prisma.oAuthState.findUnique({ where: { state } });
  if (!row) throw badRequest('Estado OAuth inválido o ya utilizado');
  await prisma.oAuthState.delete({ where: { id: row.id } }); // single use
  if (row.expiresAt < new Date()) throw badRequest('La autorización caducó; inténtalo de nuevo');
  const connector = row.connectorId
    ? await prisma.connectorAccount.findFirst({ where: { id: row.connectorId, userId: row.userId } })
    : null;
  if (!connector) throw badRequest('Conector no encontrado');
  if (row.provider === 'mcp') {
    await finishMcpOAuth(connector, code, decryptSecret(row.encryptedVerifier!));
    // "Connected" only after the server accepts the token and lists its tools (it marks the account's health).
    await discoverMcpTools(await getConnector(row.userId, connector.id));
    await audit({ userId: row.userId, actor: 'user', action: 'connector.oauth_connected', connector: 'mcp', result: 'success' });
    return { userId: row.userId, connector };
  }
  const provider = row.provider as OAuthProviderId;
  const canvasBase = provider === 'canvas' ? asObject<{ baseUrl?: string }>(connector.config).baseUrl : undefined;
  const s = spec(provider, canvasBase);
  const params: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: row.redirectUri,
    client_id: s.clientId!,
    client_secret: s.clientSecret!,
  };
  if (row.encryptedVerifier) params.code_verifier = decryptSecret(row.encryptedVerifier);
  if (provider === 'meta') delete params.grant_type;
  let token = await exchange(s, params);

  if (provider === 'meta') {
    // Exchange the short-lived user token for a long-lived one.
    token = await exchange(s, {
      grant_type: 'fb_exchange_token',
      client_id: s.clientId!,
      client_secret: s.clientSecret!,
      fb_exchange_token: token.access_token,
    });
  }

  await saveCredentials(connector.id, {
    accessToken: token.access_token,
    refreshToken: token.refresh_token,
    expiresAt: token.expires_in ? Date.now() + token.expires_in * 1000 : undefined,
    scope: token.scope,
  });
  await prisma.connectorAccount.update({
    where: { id: connector.id },
    data: { status: 'connected', mode: 'oauth', lastError: null },
  });
  await audit({ userId: row.userId, actor: 'user', action: 'connector.oauth_connected', connector: connector.type, result: 'success' });
  return { userId: row.userId, connector };
}

export async function refreshToken(provider: OAuthProviderId, refresh: string, canvasBase?: string) {
  const s = spec(provider, canvasBase);
  const token = await exchange(s, {
    grant_type: 'refresh_token',
    refresh_token: refresh,
    client_id: s.clientId!,
    client_secret: s.clientSecret!,
  });
  return {
    accessToken: token.access_token,
    ...(token.refresh_token ? { refreshToken: token.refresh_token } : {}),
    expiresAt: token.expires_in ? Date.now() + token.expires_in * 1000 : undefined,
  };
}

export const refreshCanvasToken = (base: string, refresh: string) => refreshToken('canvas', refresh, base);
