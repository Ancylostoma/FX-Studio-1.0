import { createHash } from 'node:crypto';
import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { config } from '../config.ts';
import { fetchWithRetry, HttpError } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, type ConnectorCheckResult } from './base.ts';

/* ======================================================================
 * Facebook Community Manager
 *
 * Mode A (official): Meta Graph API for Facebook PAGES the user manages
 *   (pages_show_list, pages_read_engagement, pages_manage_posts — require Meta App Review).
 * Groups: Meta removed the Groups API and the publish_to_groups / groups_access_member_info
 *   permissions in April 2024. There is NO official way to read or post in groups, so groups
 *   only support Mode B (user-assisted) and Mode C (authorized import). No scraping, no
 *   session reuse, no hidden endpoints.
 * ==================================================================== */

export const GROUP_CAPABILITIES = {
  official: {
    available: false,
    reason:
      'Meta retiró la API de Grupos (publish_to_groups y groups_access_member_info) en abril de 2024. No existe integración oficial para grupos.',
  },
  assisted: { available: true, reason: 'Pegas o compartes publicaciones que puedes ver y Juanita las analiza y redacta respuestas. Tú publicas manualmente.' },
  import: { available: true, reason: 'Importas archivos que tienes derecho a procesar (exportación "Descarga tu información", CSV o texto).' },
} as const;

/* ------------------------------ Graph API ------------------------------ */

let graphBase = 'https://graph.facebook.com';
export function setGraphBase(url: string) {
  graphBase = url;
}

export interface FbPage {
  id: string;
  name: string;
  access_token: string;
  tasks?: string[];
}

export class GraphClient {
  constructor(
    private userToken: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async call<T>(path: string, token: string, init: RequestInit = {}, params: Record<string, string> = {}): Promise<T> {
    const url = new URL(`${graphBase}/${config.META_GRAPH_VERSION}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetchWithRetry(url.toString(), {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
      fetchImpl: this.fetchImpl,
    });
    const text = await res.text();
    if (!res.ok) throw new HttpError(res.status, `Meta Graph ${res.status} en ${path}`, redactString(text.slice(0, 300)));
    return JSON.parse(text) as T;
  }

  async pages(): Promise<FbPage[]> {
    const data = await this.call<{ data: FbPage[] }>('/me/accounts', this.userToken, {}, { fields: 'id,name,access_token,tasks' });
    return data.data ?? [];
  }

  async pagePosts(page: FbPage, limit = 15) {
    const data = await this.call<{
      data: Array<{ id: string; message?: string; created_time: string; permalink_url?: string; comments?: { summary?: { total_count?: number } } }>;
    }>(`/${page.id}/posts`, page.access_token, {}, {
      fields: 'id,message,created_time,permalink_url,comments.summary(true).limit(0)',
      limit: String(limit),
    });
    return data.data ?? [];
  }

  async postComments(page: FbPage, postId: string) {
    const data = await this.call<{ data: Array<{ id: string; message?: string; created_time: string; from?: { id: string; name: string }; comment_count?: number }> }>(
      `/${postId}/comments`,
      page.access_token,
      {},
      { fields: 'id,message,created_time,from,comment_count', filter: 'toplevel', limit: '50' },
    );
    return data.data ?? [];
  }

  /** External action — only invoked by the approval executor. */
  async publishPagePost(page: FbPage, message: string) {
    return this.call<{ id: string }>(`/${page.id}/feed`, page.access_token, { method: 'POST', body: JSON.stringify({ message }) });
  }

  /** External action — only invoked by the approval executor. */
  async replyToComment(page: FbPage, commentId: string, message: string) {
    return this.call<{ id: string }>(`/${commentId}/comments`, page.access_token, { method: 'POST', body: JSON.stringify({ message }) });
  }
}

export function graphClient(c: ConnectorAccount, fetchImpl?: typeof fetch) {
  const creds = credentialsOf<{ accessToken: string }>(c);
  if (!creds?.accessToken) throw new Error('La cuenta de Meta no está conectada');
  return new GraphClient(creds.accessToken, fetchImpl);
}

export async function checkFacebookPages(c: ConnectorAccount, fetchImpl?: typeof fetch): Promise<ConnectorCheckResult> {
  const g = graphClient(c, fetchImpl);
  const pages = await g.pages();
  const items: ConnectorCheckResult['items'] = [];
  for (const p of pages.slice(0, 5)) {
    const posts = await g.pagePosts(p, 5);
    for (const post of posts) {
      const count = post.comments?.summary?.total_count ?? 0;
      if (count > 0) {
        items.push({ title: `${p.name}: ${count} comentarios`, detail: (post.message ?? '').slice(0, 100), url: post.permalink_url ?? null });
      }
    }
  }
  return { ok: true, summary: `${pages.length} páginas administradas`, items, changes: [] };
}

/* -------------------- Rule-based community analysis -------------------- */

/** Unicode-aware word boundaries: JS `\b` is ASCII-only, so "qué", "perdí" or "dónde" would not match. */
const word = (body: string) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${body})(?![\\p{L}\\p{N}_])`, 'iu');

const QUESTION_START = new RegExp(
  '^\\s*(?:¿|(?:qu[eé]|c[oó]mo|cu[aá]ndo|d[oó]nde|cu[aá]l(?:es)?|qui[eé]n(?:es)?|por\\s?qu[eé]|alguien|saben|sabe|hay|puedo|se puede|how|what|when|where|who|why|which|does|do|is|are|can|anyone)(?![\\p{L}\\p{N}_]))',
  'iu',
);
const URGENT = word(
  'urgente|urgencia|emergencia|ayuda\\s+ya|lo antes posible|hoy mismo|asap|urgent|emergency|help\\s+now|perd[ií]|robaron|robo|accidente',
);
const SPAM = [
  /gana(r)?\s+(dinero|\$)/iu,
  word('crypto|bitcoin|forex|inversi[oó]n\\s+garantizada'),
  /(whats?app|telegram)\s*[:+]?\s*\+?\d{6,}/iu,
  word('100%\\s*gratis|oferta\\s+incre[ií]ble|haz\\s+clic|click\\s+here'),
];
const CATEGORIES: Array<[string, RegExp]> = [
  ['venta', word('vendo|venta|precio|cu[aá]nto\\s+cuesta|compro|\\$\\s?\\d+|for sale|price')],
  ['evento', word('evento|reuni[oó]n|taller|webinar|encuentro|fecha|event|meeting')],
  ['empleo', word('empleo|trabajo|vacante|contratando|busco\\s+trabajo|job|hiring')],
  ['recomendación', word('recomienda[ns]?|recomiendan|recomendaci[oó]n|alguien\\s+conoce|sugerencia|recommend')],
  ['soporte', word('ayuda|problema|no\\s+funciona|error|c[oó]mo\\s+hago|help|issue|problem')],
  ['anuncio', word('aviso|anuncio|importante|recordatorio|announcement|reminder')],
];

export interface ItemAnalysis {
  isQuestion: boolean;
  urgent: boolean;
  category: string;
  flagged: boolean;
  flagReason: string | null;
  summary: string;
}

export function analyzeText(text: string): ItemAnalysis {
  const clean = text.trim();
  const firstLine = clean.split(/\n/)[0] ?? '';
  const isQuestion = clean.includes('?') || QUESTION_START.test(firstLine);
  const urgent = URGENT.test(clean);
  const category = CATEGORIES.find(([, re]) => re.test(clean))?.[0] ?? 'general';
  const spamHit = SPAM.find((re) => re.test(clean));
  const letters = clean.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  const shouting = letters.length > 30 && letters === letters.toUpperCase();
  const flagged = Boolean(spamHit) || shouting;
  const summary = clean.length > 160 ? `${clean.slice(0, 157)}…` : clean;
  return {
    isQuestion,
    urgent,
    category,
    flagged,
    flagReason: spamHit ? 'Posible spam o contenido engañoso' : shouting ? 'Mensaje en mayúsculas (posible tono agresivo)' : null,
    summary,
  };
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9ñ\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 3),
  );
}

/** Jaccard similarity between two texts (0..1); used to detect repeated questions. */
export function similarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export function contentHash(text: string, author?: string | null): string {
  return createHash('sha256')
    .update(`${(author ?? '').trim().toLowerCase()}|${text.trim().replace(/\s+/g, ' ').toLowerCase()}`)
    .digest('hex');
}

/* --------------------------- Import parsing --------------------------- */

export interface ImportedItem {
  author?: string | null;
  content: string;
  postedAt?: Date | null;
  url?: string | null;
  kind?: 'post' | 'comment';
}

/** Facebook exports encode UTF-8 as Latin-1 escapes ("Ã©" instead of "é"). */
export function fixMojibake(s: string): string {
  if (!/Ã|Â|â€/.test(s)) return s;
  try {
    const fixed = Buffer.from(s, 'latin1').toString('utf8');
    return fixed.includes('\uFFFD') ? s : fixed;
  } catch {
    return s;
  }
}

function parseDate(v: unknown): Date | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v);
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function fromGenericObject(o: Record<string, unknown>): ImportedItem | null {
  const content = o.content ?? o.message ?? o.text ?? o.post ?? o.body;
  if (typeof content !== 'string' || !content.trim()) return null;
  const author = o.author ?? o.from ?? o.name;
  return {
    content: fixMojibake(content),
    author: typeof author === 'string' ? fixMojibake(author) : typeof author === 'object' && author ? String((author as { name?: string }).name ?? '') : null,
    postedAt: parseDate(o.date ?? o.created_time ?? o.timestamp ?? o.postedAt),
    url: typeof o.url === 'string' ? o.url : typeof o.permalink_url === 'string' ? o.permalink_url : null,
    kind: o.kind === 'comment' ? 'comment' : 'post',
  };
}

/** Parses "Download Your Information" JSON (group posts / comments) and generic JSON arrays. */
function parseJson(data: unknown): ImportedItem[] {
  const out: ImportedItem[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    // DYI format: { timestamp, title, data: [{ post: "..." }] } or data: [{ comment: { comment, author } }]
    if (Array.isArray(o.data) && ('timestamp' in o || 'title' in o)) {
      for (const d of o.data as Array<Record<string, unknown>>) {
        if (typeof d.post === 'string') {
          out.push({ content: fixMojibake(d.post), postedAt: parseDate(o.timestamp), author: null, kind: 'post' });
        } else if (d.comment && typeof d.comment === 'object') {
          const cm = d.comment as { comment?: string; author?: string; timestamp?: number };
          if (cm.comment) {
            out.push({
              content: fixMojibake(cm.comment),
              author: cm.author ? fixMojibake(cm.author) : null,
              postedAt: parseDate(cm.timestamp ?? o.timestamp),
              kind: 'comment',
            });
          }
        }
      }
      return;
    }
    const generic = fromGenericObject(o);
    if (generic) {
      out.push(generic);
      return;
    }
    for (const v of Object.values(o)) if (typeof v === 'object') visit(v);
  };
  visit(data);
  return out;
}

function parseCsv(text: string): ImportedItem[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!header) return [];
  const idx = (names: string[]) => header.findIndex((h) => names.includes(h.trim().toLowerCase()));
  const ci = idx(['content', 'message', 'text', 'contenido', 'mensaje', 'texto', 'post']);
  const ai = idx(['author', 'autor', 'from', 'name', 'nombre']);
  const di = idx(['date', 'fecha', 'created_time', 'timestamp']);
  const ui = idx(['url', 'link', 'enlace']);
  if (ci < 0) throw new Error('El CSV necesita una columna "content" (o "contenido"/"mensaje")');
  return body
    .map((r) => ({
      content: (r[ci] ?? '').trim(),
      author: ai >= 0 ? r[ai]?.trim() || null : null,
      postedAt: di >= 0 ? parseDate(r[di]) : null,
      url: ui >= 0 ? r[ui]?.trim() || null : null,
      kind: 'post' as const,
    }))
    .filter((i) => i.content);
}

function parsePlainText(text: string): ImportedItem[] {
  return text
    .split(/\n\s*(?:-{3,}|={3,})\s*\n|\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const m = block.match(/^([^:\n]{2,60}):\s+([\s\S]+)$/);
      return m ? { author: m[1]!.trim(), content: m[2]!.trim(), kind: 'post' as const } : { content: block, kind: 'post' as const };
    });
}

export function parseImport(filename: string, text: string): ImportedItem[] {
  const lower = filename.toLowerCase();
  const trimmed = text.trim();
  let items: ImportedItem[];
  if (lower.endsWith('.json') || trimmed.startsWith('[') || trimmed.startsWith('{')) items = parseJson(JSON.parse(trimmed));
  else if (lower.endsWith('.csv')) items = parseCsv(text);
  else items = parsePlainText(text);
  return items.slice(0, 2000);
}
