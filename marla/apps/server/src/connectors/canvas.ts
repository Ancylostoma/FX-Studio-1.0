import type { ConnectorAccount } from '../generated/prisma/client.ts';
import { asObject } from '../db.ts';
import { fetchWithRetry, HttpError, parseLinkHeader } from '../lib/http.ts';
import { redactString } from '../lib/redact.ts';
import { credentialsOf, saveCredentials, upsertSnapshot, type ConnectorCheckResult } from './base.ts';

/* Canvas LMS REST API client (https://developerdocs.instructure.com/services/canvas).
 * Auth: personal access token (Account → Settings → New access token, when the institution allows it)
 * or OAuth2 with a developer key issued by the institution's Canvas admin. */

export interface CanvasCourse {
  id: number;
  name: string;
  course_code?: string;
  workflow_state?: string;
  html_url?: string;
}
export interface CanvasAssignment {
  id: number;
  name: string;
  due_at: string | null;
  html_url?: string;
  points_possible?: number | null;
  course_id: number;
  has_submitted_submissions?: boolean;
  submission?: { workflow_state?: string; submitted_at?: string | null; missing?: boolean } | null;
}
export interface CanvasAnnouncement {
  id: number;
  title: string;
  message?: string;
  posted_at: string | null;
  context_code: string;
  html_url?: string;
}
export interface CanvasModule {
  id: number;
  name: string;
  items_count?: number;
  state?: string;
}
export interface CanvasEvent {
  id: number | string;
  title: string;
  start_at: string | null;
  html_url?: string;
  type?: string;
  context_code?: string;
}

export interface CanvasCredentials {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
}

export interface CanvasSource {
  demo: boolean;
  courses(): Promise<CanvasCourse[]>;
  assignments(courseId: number): Promise<CanvasAssignment[]>;
  announcements(courseIds: number[]): Promise<CanvasAnnouncement[]>;
  modules(courseId: number): Promise<CanvasModule[]>;
  upcomingEvents(): Promise<CanvasEvent[]>;
  missingSubmissions(): Promise<CanvasAssignment[]>;
  self(): Promise<{ id: number; name: string }>;
}

export class CanvasClient implements CanvasSource {
  demo = false;
  constructor(
    private baseUrl: string,
    private getToken: () => Promise<string>,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  private async get<T>(path: string, params: Record<string, string | string[]> = {}, maxPages = 10): Promise<T[]> {
    const url = new URL(`/api/v1${path}`, this.baseUrl);
    url.searchParams.set('per_page', '50');
    for (const [k, v] of Object.entries(params)) {
      if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
      else url.searchParams.set(k, v);
    }
    const out: T[] = [];
    let next: string | undefined = url.toString();
    let pages = 0;
    while (next && pages < maxPages) {
      // Only follow pagination links on the same Canvas host.
      if (new URL(next).origin !== new URL(this.baseUrl).origin) break;
      const res = await fetchWithRetry(next, {
        headers: { authorization: `Bearer ${await this.getToken()}`, accept: 'application/json' },
        fetchImpl: this.fetchImpl,
      });
      const body = await res.text();
      if (!res.ok) {
        throw new HttpError(res.status, `Canvas ${res.status} en ${path}`, redactString(body.slice(0, 300)));
      }
      const data = JSON.parse(body) as T | T[];
      if (Array.isArray(data)) out.push(...data);
      else out.push(data);
      next = parseLinkHeader(res.headers.get('link')).next;
      pages++;
    }
    return out;
  }

  async self() {
    const [me] = await this.get<{ id: number; name: string }>('/users/self', {}, 1);
    return me!;
  }
  courses() {
    return this.get<CanvasCourse>('/courses', { enrollment_state: 'active', 'include[]': 'term' });
  }
  assignments(courseId: number) {
    return this.get<CanvasAssignment>(`/courses/${courseId}/assignments`, {
      bucket: 'future',
      order_by: 'due_at',
      'include[]': 'submission',
    });
  }
  announcements(courseIds: number[]) {
    if (!courseIds.length) return Promise.resolve([]);
    const since = new Date(Date.now() - 14 * 86400_000).toISOString();
    return this.get<CanvasAnnouncement>('/announcements', {
      'context_codes[]': courseIds.map((id) => `course_${id}`),
      start_date: since.slice(0, 10),
    });
  }
  modules(courseId: number) {
    return this.get<CanvasModule>(`/courses/${courseId}/modules`);
  }
  upcomingEvents() {
    return this.get<CanvasEvent>('/users/self/upcoming_events', {}, 1);
  }
  missingSubmissions() {
    return this.get<CanvasAssignment>('/users/self/missing_submissions', { 'include[]': 'planner_overrides' }, 3);
  }
}

/* --------------------------- Demo data source -------------------------- */
/** Clearly-labelled sample data for trying the academic dashboard without a Canvas account. */
export class CanvasDemoSource implements CanvasSource {
  demo = true;
  private now = Date.now();
  private iso(days: number) {
    return new Date(this.now + days * 86400_000).toISOString();
  }
  async self() {
    return { id: 0, name: 'Estudiante de demostración' };
  }
  async courses() {
    return [
      { id: 101, name: '[DEMO] Anatomía y Fisiología I', course_code: 'BIO-201' },
      { id: 102, name: '[DEMO] Estadística Aplicada', course_code: 'MAT-210' },
      { id: 103, name: '[DEMO] Comunicación Profesional', course_code: 'COM-105' },
    ];
  }
  async assignments(courseId: number) {
    const base: Record<number, CanvasAssignment[]> = {
      101: [
        { id: 1, course_id: 101, name: 'Laboratorio 4: sistema cardiovascular', due_at: this.iso(1.5), points_possible: 20 },
        { id: 2, course_id: 101, name: 'Examen parcial (en Canvas)', due_at: this.iso(6), points_possible: 100 },
      ],
      102: [
        { id: 3, course_id: 102, name: 'Tarea 7: regresión lineal', due_at: this.iso(3), points_possible: 15 },
        { id: 4, course_id: 102, name: 'Proyecto final: propuesta', due_at: this.iso(10), points_possible: 50 },
      ],
      103: [{ id: 5, course_id: 103, name: 'Ensayo reflexivo', due_at: this.iso(0.6), points_possible: 25 }],
    };
    return base[courseId] ?? [];
  }
  async announcements(courseIds: number[]) {
    const all: CanvasAnnouncement[] = [
      { id: 11, title: 'Cambio de aula para el laboratorio', posted_at: this.iso(-1), context_code: 'course_101', message: 'El laboratorio del jueves será en el aula B-12.' },
      { id: 12, title: 'Material extra para el parcial', posted_at: this.iso(-2), context_code: 'course_102', message: 'Se publicó una guía de repaso en Módulos.' },
    ];
    return all.filter((a) => courseIds.includes(Number(a.context_code.replace('course_', ''))));
  }
  async modules(courseId: number) {
    return [
      { id: courseId * 10 + 1, name: 'Semana 1: Introducción', items_count: 4, state: 'completed' },
      { id: courseId * 10 + 2, name: 'Semana 2: Fundamentos', items_count: 6, state: 'started' },
    ];
  }
  async upcomingEvents() {
    return [{ id: 'e1', title: '[DEMO] Tutoría grupal de Estadística', start_at: this.iso(2), type: 'event', context_code: 'course_102' }];
  }
  async missingSubmissions() {
    return [{ id: 6, course_id: 102, name: 'Tarea 6: correlación (vencida)', due_at: this.iso(-2), points_possible: 15 }];
  }
}

/* ------------------------------ Factory ------------------------------- */

export interface CanvasConfig {
  baseUrl?: string;
  selectedCourseIds?: number[];
}

export function canvasSource(c: ConnectorAccount, fetchImpl: typeof fetch = fetch): CanvasSource {
  if (c.mode === 'demo') return new CanvasDemoSource();
  const cfg = asObject<CanvasConfig>(c.config);
  if (!cfg.baseUrl) throw new Error('Falta la URL de tu Canvas (por ejemplo https://tuinstitucion.instructure.com)');
  const getToken = async () => {
    const creds = credentialsOf<CanvasCredentials>(c);
    if (!creds?.accessToken) throw new Error('Canvas no tiene token. Vuelve a conectar la cuenta.');
    if (c.mode === 'oauth' && creds.expiresAt && creds.expiresAt < Date.now() + 60_000 && creds.refreshToken) {
      const { refreshCanvasToken } = await import('./oauth.ts');
      const refreshed = await refreshCanvasToken(cfg.baseUrl!, creds.refreshToken);
      const next = { ...creds, ...refreshed };
      await saveCredentials(c.id, next);
      return next.accessToken;
    }
    return creds.accessToken;
  };
  return new CanvasClient(cfg.baseUrl, getToken, fetchImpl);
}

/* ------------------------- Academic overview -------------------------- */

export interface AcademicOverview {
  demo: boolean;
  courses: CanvasCourse[];
  upcoming: Array<CanvasAssignment & { courseName: string }>;
  missing: Array<CanvasAssignment & { courseName: string }>;
  announcements: Array<CanvasAnnouncement & { courseName: string }>;
  events: CanvasEvent[];
}

export async function academicOverview(source: CanvasSource, selected?: number[]): Promise<AcademicOverview> {
  const allCourses = await source.courses();
  const courses = selected?.length ? allCourses.filter((c) => selected.includes(c.id)) : allCourses;
  const name = (id: number) => courses.find((c) => c.id === id)?.name ?? allCourses.find((c) => c.id === id)?.name ?? `Curso ${id}`;
  const assignmentLists = await Promise.all(courses.map((c) => source.assignments(c.id)));
  const horizon = Date.now() + 14 * 86400_000;
  const upcoming = assignmentLists
    .flat()
    .filter((a) => a.due_at && new Date(a.due_at).getTime() >= Date.now() - 3600_000 && new Date(a.due_at).getTime() <= horizon)
    .filter((a) => !a.submission?.submitted_at)
    .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime())
    .map((a) => ({ ...a, courseName: name(a.course_id) }));
  const ids = courses.map((c) => c.id);
  const [announcements, events, missing] = await Promise.all([
    source.announcements(ids),
    source.upcomingEvents().catch(() => []),
    source.missingSubmissions().catch(() => []),
  ]);
  return {
    demo: source.demo,
    courses,
    upcoming,
    missing: missing.filter((m) => !selected?.length || ids.includes(m.course_id)).map((m) => ({ ...m, courseName: name(m.course_id) })),
    announcements: announcements
      .map((a) => ({ ...a, courseName: name(Number(a.context_code.replace('course_', ''))) }))
      .sort((a, b) => new Date(b.posted_at ?? 0).getTime() - new Date(a.posted_at ?? 0).getTime()),
    events,
  };
}

/** Periodic check: deadlines within 72h are urgent; new announcements are reported as changes. */
export async function checkCanvas(c: ConnectorAccount, fetchImpl?: typeof fetch): Promise<ConnectorCheckResult> {
  const source = canvasSource(c, fetchImpl);
  const cfg = asObject<CanvasConfig>(c.config);
  const ov = await academicOverview(source, cfg.selectedCourseIds);
  const changes: string[] = [];
  const annSnap = await upsertSnapshot(c.id, 'announcements', ov.announcements.map((a) => a.id).sort());
  if (annSnap.changed && !annSnap.firstSeen) {
    const prevIds = new Set((annSnap.previous as number[] | null) ?? []);
    for (const a of ov.announcements) if (!prevIds.has(a.id)) changes.push(`Nuevo anuncio en ${a.courseName}: ${a.title}`);
  }
  const asgSnap = await upsertSnapshot(c.id, 'assignments', ov.upcoming.map((a) => [a.id, a.due_at]));
  if (asgSnap.changed && !asgSnap.firstSeen) changes.push('Cambiaron las tareas o fechas de entrega en Canvas');

  const items = [
    ...ov.missing.map((a) => ({ title: `Entrega pendiente vencida: ${a.name}`, detail: a.courseName, dueAt: a.due_at, url: a.html_url ?? null, urgent: true })),
    ...ov.upcoming.map((a) => ({
      title: a.name,
      detail: a.courseName,
      dueAt: a.due_at,
      url: a.html_url ?? null,
      urgent: new Date(a.due_at!).getTime() - Date.now() < 72 * 3600_000,
    })),
  ];
  return {
    ok: true,
    demo: ov.demo,
    summary: `${ov.courses.length} cursos · ${ov.upcoming.length} entregas en 14 días · ${ov.missing.length} vencidas`,
    items,
    changes,
  };
}
