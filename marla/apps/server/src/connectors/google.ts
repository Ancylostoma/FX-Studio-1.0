import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { fetchWithRetry, HttpError } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, saveCredentials, upsertSnapshot, type ConnectorCheckResult } from './base.ts';
import { refreshToken } from './oauth.ts';

/* Gmail + Google Calendar, read-only scopes, via Google OAuth 2.0 (PKCE). */

interface GoogleCredentials {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
}

const endpoints = { gmail: 'https://gmail.googleapis.com', calendar: 'https://www.googleapis.com' };
export function setGoogleEndpoints(e: Partial<typeof endpoints>) {
  Object.assign(endpoints, e);
}

export class GoogleClient {
  constructor(
    private connector: ConnectorAccount,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async token(): Promise<string> {
    const creds = credentialsOf<GoogleCredentials>(this.connector);
    if (!creds?.accessToken) throw new Error('Google no está conectado');
    if (creds.expiresAt && creds.expiresAt < Date.now() + 60_000 && creds.refreshToken) {
      const next = { ...creds, ...(await refreshToken('google', creds.refreshToken)) };
      await saveCredentials(this.connector.id, next);
      this.connector = { ...this.connector };
      return next.accessToken;
    }
    return creds.accessToken;
  }

  private async get<T>(url: string): Promise<T> {
    const res = await fetchWithRetry(url, { headers: { authorization: `Bearer ${await this.token()}` }, fetchImpl: this.fetchImpl });
    const text = await res.text();
    if (!res.ok) throw new HttpError(res.status, `Google ${res.status}`, redactString(text.slice(0, 300)));
    return JSON.parse(text) as T;
  }

  async unreadImportant(max = 10) {
    const list = await this.get<{ messages?: Array<{ id: string }> }>(
      `${endpoints.gmail}/gmail/v1/users/me/messages?q=${encodeURIComponent('is:unread is:important newer_than:3d')}&maxResults=${max}`,
    );
    const out: Array<{ id: string; subject: string; from: string; snippet: string }> = [];
    for (const m of list.messages ?? []) {
      const msg = await this.get<{ id: string; snippet: string; payload?: { headers?: Array<{ name: string; value: string }> } }>(
        `${endpoints.gmail}/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`,
      );
      const h = (n: string) => msg.payload?.headers?.find((x) => x.name.toLowerCase() === n)?.value ?? '';
      out.push({ id: msg.id, subject: h('subject') || '(sin asunto)', from: h('from'), snippet: msg.snippet });
    }
    return out;
  }

  async upcomingEvents(days = 3) {
    const now = new Date();
    const max = new Date(now.getTime() + days * 86400_000);
    const data = await this.get<{ items?: Array<{ id: string; summary?: string; start?: { dateTime?: string; date?: string }; htmlLink?: string }> }>(
      `${endpoints.calendar}/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&timeMin=${now.toISOString()}&timeMax=${max.toISOString()}&maxResults=20`,
    );
    return (data.items ?? []).map((e) => ({
      id: e.id,
      title: e.summary ?? '(sin título)',
      start: e.start?.dateTime ?? e.start?.date ?? null,
      url: e.htmlLink ?? null,
    }));
  }
}

export async function checkGoogle(c: ConnectorAccount, fetchImpl?: typeof fetch): Promise<ConnectorCheckResult> {
  const g = new GoogleClient(c, fetchImpl);
  const [mails, events] = await Promise.all([g.unreadImportant(), g.upcomingEvents()]);
  const snap = await upsertSnapshot(c.id, 'gmail_unread', mails.map((m) => m.id).sort());
  const changes = snap.changed && !snap.firstSeen ? [`${mails.length} correos importantes sin leer`] : [];
  return {
    ok: true,
    summary: `${mails.length} correos importantes sin leer · ${events.length} eventos en 3 días`,
    items: [
      ...events.map((e) => ({ title: `📅 ${e.title}`, dueAt: e.start, url: e.url })),
      ...mails.map((m) => ({ title: `✉️ ${m.subject}`, detail: m.from })),
    ],
    changes,
  };
}
