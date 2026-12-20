import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { asObject } from '../db.ts';
import { fetchWithRetry, HttpError } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, upsertSnapshot, type ConnectorCheckResult } from './base.ts';

/* GitHub REST API with a fine-grained personal access token (read-only scopes recommended). */

export interface GithubCredentials {
  token: string;
}

export class GithubClient {
  constructor(
    private token: string,
    private baseUrl = 'https://api.github.com',
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async req<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchWithRetry(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'marla-ai-assistant',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
      },
      fetchImpl: this.fetchImpl,
    });
    const text = await res.text();
    if (!res.ok) throw new HttpError(res.status, `GitHub ${res.status} en ${path}`, redactString(text.slice(0, 300)));
    return (text ? JSON.parse(text) : null) as T;
  }

  viewer() {
    return this.req<{ login: string; name: string | null }>('/user');
  }
  notifications() {
    return this.req<
      Array<{ id: string; reason: string; unread: boolean; updated_at: string; subject: { title: string; type: string; url: string | null }; repository: { full_name: string; html_url: string } }>
    >('/notifications?per_page=30');
  }
  assignedIssues() {
    return this.req<Array<{ id: number; title: string; html_url: string; state: string; repository?: { full_name: string }; pull_request?: unknown; updated_at: string }>>(
      '/issues?filter=assigned&state=open&per_page=30',
    );
  }
  reviewRequests(login: string) {
    return this.req<{ items: Array<{ id: number; title: string; html_url: string; repository_url: string }> }>(
      `/search/issues?q=${encodeURIComponent(`is:pr is:open review-requested:${login}`)}&per_page=20`,
    );
  }
  /** External action: only ever called by the approval executor. */
  createIssueComment(owner: string, repo: string, issue: number, body: string) {
    return this.req<{ id: number; html_url: string }>(`/repos/${owner}/${repo}/issues/${issue}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  }
}

export function githubClient(c: ConnectorAccount, fetchImpl?: typeof fetch) {
  const creds = credentialsOf<GithubCredentials>(c);
  if (!creds?.token) throw new Error('GitHub no tiene token configurado');
  const cfg = asObject<{ baseUrl?: string }>(c.config);
  return new GithubClient(creds.token, cfg.baseUrl ?? 'https://api.github.com', fetchImpl);
}

export async function checkGithub(c: ConnectorAccount, fetchImpl?: typeof fetch): Promise<ConnectorCheckResult> {
  const gh = githubClient(c, fetchImpl);
  const me = await gh.viewer();
  const [notifs, issues, reviews] = await Promise.all([
    gh.notifications(),
    gh.assignedIssues(),
    gh.reviewRequests(me.login).catch(() => ({ items: [] })),
  ]);
  const snap = await upsertSnapshot(c.id, 'notifications', notifs.map((n) => n.id).sort());
  const changes: string[] = [];
  if (snap.changed && !snap.firstSeen) {
    const prev = new Set((snap.previous as string[] | null) ?? []);
    for (const n of notifs) if (!prev.has(n.id)) changes.push(`GitHub: ${n.repository.full_name} — ${n.subject.title}`);
  }
  return {
    ok: true,
    summary: `@${me.login}: ${notifs.length} notificaciones · ${issues.length} asignadas · ${reviews.items.length} revisiones pendientes`,
    items: [
      ...reviews.items.map((r) => ({ title: `Revisión solicitada: ${r.title}`, url: r.html_url, urgent: true })),
      ...issues.map((i) => ({ title: i.title, detail: i.repository?.full_name, url: i.html_url })),
      ...notifs.slice(0, 10).map((n) => ({ title: n.subject.title, detail: `${n.repository.full_name} · ${n.reason}`, url: n.repository.html_url })),
    ],
    changes,
  };
}
