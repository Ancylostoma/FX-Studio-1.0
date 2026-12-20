import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, CalendarClock, ExternalLink, GraduationCap, Megaphone, ShieldAlert, Sparkles } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { CatalogEntry, Connector } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Notice, PageHeader, Spinner } from '../components/ui.tsx';
import { When } from '../components/common.tsx';

interface Course {
  id: number;
  name: string;
  course_code?: string;
  html_url?: string;
}
interface Assignment {
  id: number;
  name: string;
  due_at: string | null;
  html_url?: string;
  points_possible?: number | null;
  course_id: number;
  courseName: string;
}
interface Overview {
  demo: boolean;
  courses: Course[];
  allCourses: Course[];
  selectedCourseIds: number[];
  upcoming: Assignment[];
  missing: Assignment[];
  announcements: { id: number; title: string; message?: string; posted_at: string | null; html_url?: string; courseName: string }[];
  events: { id: number | string; title: string; start_at: string | null; html_url?: string }[];
}

export default function AcademicPage() {
  const { t } = useI18n();
  const connectors = useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });
  const canvas = (connectors.data ?? []).filter((c) => c.type === 'canvas');
  const [selected, setSelected] = useState<string | null>(null);
  const current = canvas.find((c) => c.id === selected) ?? canvas[0];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={t('acad.title')}
        actions={
          canvas.length > 1 && (
            <select aria-label="Canvas" value={current?.id} onChange={(e) => setSelected(e.target.value)}>
              {canvas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          )
        }
      />
      <div className="mb-4">
        <Notice tone="blue" icon={<ShieldAlert className="h-4 w-4" />}>
          {t('acad.never')}
        </Notice>
      </div>
      {connectors.isLoading && <Spinner />}
      {connectors.isError && <ErrorState error={connectors.error} onRetry={() => void connectors.refetch()} />}
      {connectors.data && !current && <ConnectCanvas />}
      {current && <CanvasDashboard key={current.id} connector={current} />}
    </div>
  );
}

function ConnectCanvas() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ['connector-catalog'], queryFn: () => api<CatalogEntry[]>('/api/connectors/catalog') });
  const entry = catalog.data?.find((c) => c.type === 'canvas');
  const [baseUrl, setBaseUrl] = useState('');
  const [token, setToken] = useState('');
  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Connector>('/api/connectors', { body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['connectors'] }),
  });
  const oauth = useMutation({
    mutationFn: async () => {
      const c = await api<Connector>('/api/connectors', { body: { type: 'canvas', label: 'Canvas', mode: 'oauth', config: { baseUrl } } });
      const { url } = await api<{ url: string }>('/api/oauth/canvas/start', { body: { connectorId: c.id } });
      window.location.assign(url);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ type: 'canvas', label: 'Canvas', mode: 'token', config: { baseUrl }, credentials: { token } });
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('acad.connect')}>
        <p className="mb-3 text-sm text-slate-500">{t('acad.none')}</p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Field label={t('conn.baseUrl')} hint="https://tuinstitucion.instructure.com">
            {(id) => <input id={id} type="url" required value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://" />}
          </Field>
          <Field label={t('conn.token')} hint="Canvas → Cuenta → Configuración → Nuevo token de acceso">
            {(id) => <input id={id} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />}
          </Field>
          {create.isError && <p className="text-sm text-red-600">{errMsg(create.error)}</p>}
          {create.data?.status === 'error' && <p className="text-sm text-red-600">{create.data.lastError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={!token || !baseUrl} loading={create.isPending}>
              {t('acad.connect')}
            </Button>
            <Button disabled={!baseUrl || !entry?.oauthReady} loading={oauth.isPending} onClick={() => oauth.mutate()} title={entry?.oauthReady ? undefined : t('conn.oauthNotReady')}>
              {t('conn.oauth')}
            </Button>
          </div>
          {entry && !entry.oauthReady && <p className="text-xs text-slate-500">{t('conn.oauthNotReady')}</p>}
          {oauth.isError && <p className="text-sm text-red-600">{errMsg(oauth.error)}</p>}
        </form>
      </Card>
      <Card title={t('acad.demo')}>
        <p className="mb-3 text-sm text-slate-500">{t('acad.demoBanner')}</p>
        <Button onClick={() => create.mutate({ type: 'canvas', label: 'Canvas (demo)', mode: 'demo' })} loading={create.isPending}>
          {t('acad.demo')}
        </Button>
      </Card>
    </div>
  );
}

function CanvasDashboard({ connector }: { connector: Connector }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const ov = useQuery({ queryKey: ['canvas', connector.id], queryFn: () => api<Overview>(`/api/canvas/${connector.id}/overview`), retry: false });
  const [editing, setEditing] = useState(false);
  const [courseSel, setCourseSel] = useState<number[]>([]);
  const saveCourses = useMutation({
    mutationFn: () => api(`/api/canvas/${connector.id}/courses`, { method: 'PUT', body: { selectedCourseIds: courseSel } }),
    onSuccess: () => {
      setEditing(false);
      void qc.invalidateQueries({ queryKey: ['canvas', connector.id] });
    },
  });
  const plan = useMutation({
    mutationFn: () => api<{ created: number; considered: number }>(`/api/canvas/${connector.id}/study-plan`, { body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['tasks'] }),
  });
  const schedule = useMutation({
    mutationFn: () =>
      api('/api/schedules', {
        body: {
          name: `${connector.label}: revisión`,
          kind: 'connector_check',
          cron: '0 7,19 * * *',
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          connectorId: connector.id,
        },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['schedules'] }),
  });

  if (ov.isLoading) return <Spinner />;
  if (ov.isError)
    return (
      <div className="flex flex-col gap-3">
        <ErrorState error={ov.error} onRetry={() => void ov.refetch()} />
        <Link to="/connectors" className="text-sm text-brand-600 hover:underline">
          {t('nav.connectors')}
        </Link>
      </div>
    );
  const d = ov.data!;
  return (
    <div className="flex flex-col gap-4">
      {d.demo && <Notice tone="amber">{t('acad.demoBanner')}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={plan.isPending} onClick={() => plan.mutate()} icon={<Sparkles className="h-4 w-4" />}>
          {t('acad.studyPlan')}
        </Button>
        <Button loading={schedule.isPending} disabled={schedule.isSuccess} onClick={() => schedule.mutate()} icon={<CalendarClock className="h-4 w-4" />}>
          {t('acad.schedule')} (7:00 / 19:00)
        </Button>
      </div>
      {plan.isSuccess && <Notice tone="green">{t('acad.studyPlanDone', { n: plan.data.created })}</Notice>}
      {plan.isError && <ErrorState error={plan.error} />}
      {schedule.isError && <ErrorState error={schedule.error} />}
      {schedule.isSuccess && <Notice tone="green">✓ {t('nav.schedules')}</Notice>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {d.missing.length > 0 && (
            <Card title={<span className="text-red-700 dark:text-red-400">{t('acad.missing')}</span>}>
              <AssignmentList items={d.missing} />
            </Card>
          )}
          <Card title={t('acad.upcoming')}>{d.upcoming.length ? <AssignmentList items={d.upcoming} /> : <EmptyState>{t('common.none')}</EmptyState>}</Card>
          <Card title={t('acad.announcements')}>
            {d.announcements.length === 0 ? (
              <p className="text-sm text-slate-500">{t('common.none')}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {d.announcements.slice(0, 10).map((a) => (
                  <li key={a.id} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Megaphone className="h-4 w-4 text-brand-600" aria-hidden />
                      <span className="font-medium">{a.title}</span>
                      <Badge>{a.courseName}</Badge>
                      <span className="text-xs text-slate-500">
                        <When date={a.posted_at} />
                      </span>
                      {a.html_url && (
                        <a href={a.html_url} target="_blank" rel="noopener noreferrer" aria-label={t('common.open')}>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                    {a.message && <p className="mt-1 line-clamp-3 text-slate-600 dark:text-slate-400">{stripHtml(a.message)}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="flex flex-col gap-4">
          <Card
            title={t('acad.courses')}
            actions={
              !editing && (
                <Button
                  size="sm"
                  onClick={() => {
                    setCourseSel(d.selectedCourseIds.length ? d.selectedCourseIds : d.allCourses.map((c) => c.id));
                    setEditing(true);
                  }}
                >
                  {t('acad.selectCourses')}
                </Button>
              )
            }
          >
            {editing ? (
              <div className="flex flex-col gap-2">
                {d.allCourses.map((c) => (
                  <label key={c.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={courseSel.includes(c.id)}
                      onChange={(e) => setCourseSel(e.target.checked ? [...courseSel, c.id] : courseSel.filter((x) => x !== c.id))}
                    />
                    {c.name}
                  </label>
                ))}
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" loading={saveCourses.isPending} onClick={() => saveCourses.mutate()}>
                    {t('common.save')}
                  </Button>
                  <Button size="sm" onClick={() => setEditing(false)}>
                    {t('common.cancel')}
                  </Button>
                </div>
              </div>
            ) : (
              <ul className="flex flex-col gap-1">
                {d.courses.map((c) => (
                  <CourseRow key={c.id} connectorId={connector.id} course={c} />
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('acad.events')}>
            {d.events.length === 0 ? (
              <p className="text-sm text-slate-500">{t('common.none')}</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {d.events.slice(0, 10).map((e) => (
                  <li key={e.id}>
                    <div className="font-medium">{e.title}</div>
                    <div className="text-xs text-slate-500">
                      <When date={e.start_at} relative={false} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function CourseRow({ connectorId, course }: { connectorId: string; course: Course }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const modules = useQuery({
    queryKey: ['canvas-modules', connectorId, course.id],
    queryFn: () => api<{ id: number; name: string; items_count?: number }[]>(`/api/canvas/${connectorId}/courses/${course.id}/modules`),
    enabled: open,
  });
  return (
    <li className="text-sm">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-slate-100 dark:hover:bg-slate-800" aria-expanded={open}>
        <GraduationCap className="h-4 w-4 text-brand-600" aria-hidden />
        <span className="flex-1">{course.name}</span>
      </button>
      {open && (
        <div className="ml-6 py-1">
          {modules.isLoading && <Spinner />}
          {modules.isError && <p className="text-xs text-red-600">{errMsg(modules.error)}</p>}
          {modules.data && (
            <ul className="flex flex-col gap-0.5 text-xs text-slate-600 dark:text-slate-400">
              <li className="font-semibold">{t('acad.modules')}</li>
              {modules.data.map((m) => (
                <li key={m.id} className="flex items-center gap-1">
                  <BookOpen className="h-3 w-3" /> {m.name} {m.items_count != null && `(${m.items_count})`}
                </li>
              ))}
              {modules.data.length === 0 && <li>{t('common.none')}</li>}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

function AssignmentList({ items }: { items: Assignment[] }) {
  const { t } = useI18n();
  return (
    <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((a) => {
        const hours = a.due_at ? (new Date(a.due_at).getTime() - Date.now()) / 3600_000 : null;
        return (
          <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{a.name}</span>
              <span className="block text-xs text-slate-500">{a.courseName}</span>
            </span>
            {hours !== null && hours < 72 && <Badge tone={hours < 0 ? 'red' : 'amber'}>{t('acad.due')}</Badge>}
            <span className="text-xs text-slate-500">
              <When date={a.due_at} />
            </span>
            {a.html_url && (
              <a href={a.html_url} target="_blank" rel="noopener noreferrer" aria-label={t('common.open')} className="text-brand-600">
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function stripHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}
