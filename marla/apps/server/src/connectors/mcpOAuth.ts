import {
  discoverOAuthServerInfo,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { OAuthError, ServerError, TemporarilyUnavailableError, TooManyRequestsError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AuthorizationServerMetadata, OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js';
import { checkResourceAllowed, resourceUrlFromServerUrl } from '@modelcontextprotocol/sdk/shared/auth-utils.js';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { prisma, asObject } from '../db.ts';
import { decryptJson, encryptJson } from '../lib/crypto.ts';
import { AppError, badRequest, errorMessage } from '../lib/errors.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, saveCredentials } from './base.ts';
import { validateMcpUrl } from './mcpUrl.ts';

/* OAuth for remote MCP servers, as the MCP specification describes it: protected resource metadata
 * (RFC 9728) → authorization server metadata (RFC 8414) → dynamic client registration (RFC 7591)
 * unless the user supplied a client id → authorization code + PKCE → refresh with rotation.
 * Client data and tokens live in the connector's encrypted credentials. */

export interface McpOAuthConfig {
  url?: string;
  oauthClientId?: string;
}

export interface McpOAuthSession {
  /** MCP URL the authorization is for. Tokens are never sent anywhere else. */
  serverUrl: string;
  authorizationServerUrl: string;
  metadata: AuthorizationServerMetadata;
  resource?: string;
  redirectUri: string;
  client: OAuthClientInformationMixed;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
}

export interface McpCredentials {
  headers?: Record<string, string>;
  /** Secret of a client the user registered by hand with the provider (optional). */
  oauthClientSecret?: string;
  oauth?: McpOAuthSession;
}

const REAUTHORIZE = 'La autorización caducó o fue revocada. Pulsa "Autorizar con OAuth" para volver a conectar.';

/** Every discovered endpoint goes through here: https only, and never waits forever. */
const safeFetch = (url: string | URL, init?: RequestInit) => {
  validateMcpUrl(String(url));
  return fetch(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(20_000) });
};

function withTokens(session: McpOAuthSession, tokens: OAuthTokens): McpOAuthSession {
  return {
    ...session,
    accessToken: tokens.access_token,
    // Servers that do not rotate refresh tokens omit it: keep the one we have.
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: tokens.expires_in ? Date.now() + tokens.expires_in * 1000 : undefined,
  };
}

/** Discovers the server's login, registers Juanita if needed and returns the page where the user signs in. */
export async function beginMcpOAuth(c: ConnectorAccount, redirectUri: string, state: string) {
  const cfg = asObject<McpOAuthConfig>(c.config);
  if (!cfg.url) throw badRequest('El conector MCP no tiene URL');
  const serverUrl = validateMcpUrl(cfg.url);
  const creds = credentialsOf<McpCredentials>(c) ?? {};
  try {
    const info = await discoverOAuthServerInfo(serverUrl, { fetchFn: safeFetch });
    const metadata = info.authorizationServerMetadata;
    if (!metadata) throw badRequest('Este servidor MCP no ofrece inicio de sesión OAuth.');
    validateMcpUrl(metadata.authorization_endpoint);
    validateMcpUrl(metadata.token_endpoint);

    let resource: string | undefined;
    if (info.resourceMetadata) {
      resource = info.resourceMetadata.resource;
      if (!checkResourceAllowed({ requestedResource: resourceUrlFromServerUrl(serverUrl), configuredResource: resource })) {
        throw badRequest('El servidor MCP anuncia un recurso distinto al de su URL; no es seguro autorizarlo.');
      }
    }
    const scope = info.resourceMetadata?.scopes_supported?.join(' ') || undefined;

    let client: OAuthClientInformationMixed;
    const previous = creds.oauth;
    const secretExpiry = previous && 'client_secret_expires_at' in previous.client ? previous.client.client_secret_expires_at : 0;
    if (cfg.oauthClientId) {
      client = { client_id: cfg.oauthClientId, ...(creds.oauthClientSecret ? { client_secret: creds.oauthClientSecret } : {}) };
    } else if (
      previous?.authorizationServerUrl === info.authorizationServerUrl &&
      previous.redirectUri === redirectUri &&
      (!secretExpiry || secretExpiry * 1000 > Date.now())
    ) {
      client = previous.client;
    } else {
      if (!metadata.registration_endpoint) {
        throw badRequest('Este servidor no registra aplicaciones automáticamente: crea una en el portal del proveedor e introduce su Client ID.');
      }
      const methods = metadata.token_endpoint_auth_methods_supported;
      const authMethod = !methods || methods.includes('none') ? 'none' : methods.includes('client_secret_post') ? 'client_secret_post' : methods[0]!;
      client = await registerClient(info.authorizationServerUrl, {
        metadata,
        clientMetadata: {
          client_name: 'Juanita AI Assistant',
          redirect_uris: [redirectUri],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: authMethod,
        },
        scope,
        fetchFn: safeFetch,
      });
    }

    const { authorizationUrl, codeVerifier } = await startAuthorization(info.authorizationServerUrl, {
      metadata,
      clientInformation: client,
      redirectUrl: redirectUri,
      scope,
      state,
      resource,
    });
    // Same client: keep the current tokens, so cancelling a re-authorization does not break a working connection.
    const kept = previous && previous.client === client && previous.serverUrl === serverUrl.href ? previous : undefined;
    await saveCredentials(c.id, {
      ...creds,
      oauth: { ...kept, serverUrl: serverUrl.href, authorizationServerUrl: info.authorizationServerUrl, metadata, resource, redirectUri, client },
    } satisfies McpCredentials);
    return { url: authorizationUrl.toString(), codeVerifier };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw badRequest(`No se pudo iniciar la autorización: ${redactString(errorMessage(err)).slice(0, 300)}`);
  }
}

/** Exchanges the authorization code and stores the tokens. */
export async function finishMcpOAuth(c: ConnectorAccount, code: string, codeVerifier: string) {
  const creds = credentialsOf<McpCredentials>(c);
  const session = creds?.oauth;
  if (!session) throw badRequest('La autorización no se inició correctamente; inténtalo de nuevo');
  const tokens = await exchangeAuthorization(session.authorizationServerUrl, {
    metadata: session.metadata,
    clientInformation: session.client,
    authorizationCode: code,
    codeVerifier,
    redirectUri: session.redirectUri,
    resource: session.resource,
    fetchFn: safeFetch,
  });
  await saveCredentials(c.id, { ...creds, oauth: withTokens(session, tokens) } satisfies McpCredentials);
}

/**
 * Returns a usable access token, refreshing it when it is about to expire or was rejected.
 * The row lock matters: the API and the worker share the account, and servers that rotate refresh
 * tokens revoke the whole authorization if the same one is used twice.
 */
export async function mcpAccessToken(c: Pick<ConnectorAccount, 'id' | 'config' | 'encryptedCredentials'>, rejected?: string): Promise<string> {
  const usable = (s: McpOAuthSession | undefined) =>
    s?.accessToken && s.accessToken !== rejected && (!s.expiresAt || s.expiresAt > Date.now() + 60_000) ? s.accessToken : null;

  const current = credentialsOf<McpCredentials>(c)?.oauth;
  const url = asObject<McpOAuthConfig>(c.config).url;
  if (!current?.accessToken || !url || new URL(url).href !== current.serverUrl) throw new Error(REAUTHORIZE);
  const token = usable(current);
  if (token) return token;

  return prisma.$transaction(
    async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ encryptedCredentials: string | null }>>`
        SELECT "encryptedCredentials" FROM "ConnectorAccount" WHERE id = ${c.id} FOR UPDATE`;
      const creds = decryptJson<McpCredentials>(row?.encryptedCredentials ?? null);
      const session = creds?.oauth;
      // Another process may have refreshed it while we waited for the lock.
      const fresh = usable(session);
      if (fresh) return fresh;
      if (!creds || !session?.refreshToken) throw new Error(REAUTHORIZE);
      let tokens: OAuthTokens;
      try {
        tokens = await refreshAuthorization(session.authorizationServerUrl, {
          metadata: session.metadata,
          clientInformation: session.client,
          refreshToken: session.refreshToken,
          resource: session.resource,
          fetchFn: safeFetch,
        });
      } catch (err) {
        const temporary = !(err instanceof OAuthError) || err instanceof ServerError || err instanceof TemporarilyUnavailableError || err instanceof TooManyRequestsError;
        throw new Error(temporary ? `No se pudo renovar la autorización: ${redactString(errorMessage(err)).slice(0, 200)}` : REAUTHORIZE);
      }
      const next = withTokens(session, tokens);
      await tx.connectorAccount.update({ where: { id: c.id }, data: { encryptedCredentials: encryptJson({ ...creds, oauth: next } satisfies McpCredentials) } });
      return next.accessToken!;
    },
    { timeout: 40_000, maxWait: 10_000 },
  );
}
