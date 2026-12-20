import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderPlus, ListChecks, Plus, Trash2 } from 'lucide-react';
import { TASK_STATUSES, type TaskStatus } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import { toLocalInput } from '../lib/format.ts';
import type { Project, Task } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, PageHeader, Spinner, Toggle } from '../components/ui.tsx';
import { When } from '../components/common.tsx';

const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

export default function TasksPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [status, setStatus] = useState<TaskStatus | ''>('');
  const [projectId, setProjectId] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [editing, setEditing] = useState<Task | 'new' | null>(null);

  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (projectId) params.set('projectId', projectId);
  if (showCompleted) params.set('includeCompleted', 'true');
  const tasks = useQuery({ queryKey: ['tasks', status, projectId, showCompleted], queryFn: () => api<Task[]>(`/api/tasks?${params}`) });
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => api<Project[]>('/api/projects') });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['tasks'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const update = useMutation({ mutationFn: ({ id, data }: { id: string; data: Partial<Task> }) => api(`/api/tasks/${id}`, { method: 'PATCH', body: data }), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: (id: string) => api(`/api/tasks/${id}`, { method: 'DELETE' }), onSuccess: invalidate });
  const addProject = useMutation({ mutationFn: (name: string) => api('/api/projects', { body: { name } }), onSuccess: invalidate });
  const delProject = useMutation({
    mutationFn: (id: string) => api(`/api/projects/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setProjectId('');
      invalidate();
    },
  });

  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('nav.tasks')} actions={<Button variant="primary" onClick={() => setEditing('new')} icon={<Plus className="h-4 w-4" />}>{t('tasks.new')}</Button>} />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <Card
          title={t('tasks.projects')}
          actions={
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('tasks.newProject')}
              onClick={() => {
                const name = window.prompt(t('tasks.newProject'));
                if (name?.trim()) addProject.mutate(name.trim());
              }}
              icon={<FolderPlus className="h-4 w-4" />}
            />
          }
        >
          <ul className="flex flex-col gap-0.5 text-sm">
            <li>
              <button type="button" onClick={() => setProjectId('')} className={`w-full rounded px-2 py-1.5 text-left ${!projectId ? 'bg-brand-50 font-medium dark:bg-brand-600/20' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
                {t('common.all')}
              </button>
            </li>
            {projects.data?.map((p) => (
              <li key={p.id} className="group flex items-center">
                <button
                  type="button"
                  onClick={() => setProjectId(p.id)}
                  className={`flex-1 truncate rounded px-2 py-1.5 text-left ${projectId === p.id ? 'bg-brand-50 font-medium dark:bg-brand-600/20' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                >
                  {p.name} <span className="text-xs text-slate-400">({p.completedCount}/{p.taskCount})</span>
                </button>
                <button type="button" aria-label={t('common.delete')} className="p-1 text-slate-400 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-red-600" onClick={() => window.confirm(t('common.confirm')) && delProject.mutate(p.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value as TaskStatus | '')}>
              <option value="">{t('common.all')}</option>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </select>
            <Toggle checked={showCompleted} onChange={setShowCompleted} label={t('tasks.showCompleted')} />
          </div>
          {tasks.isLoading && <Spinner />}
          {tasks.isError && <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />}
          {tasks.data && tasks.data.length === 0 && <EmptyState icon={<ListChecks className="h-6 w-6" />}>{t('common.none')}</EmptyState>}
          {tasks.data && tasks.data.length > 0 && (
            <ul className="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {tasks.data.map((task) => (
                <li key={task.id} className="flex flex-wrap items-center gap-2 p-3 pl-3 sm:flex-nowrap">
                  <input
                    type="checkbox"
                    aria-label={task.title}
                    checked={task.status === 'completed'}
                    onChange={(e) => update.mutate({ id: task.id, data: { status: e.target.checked ? 'completed' : 'pending' } })}
                  />
                  <button type="button" onClick={() => setEditing(task)} className="min-w-0 flex-1 basis-[calc(100%-2rem)] text-left sm:basis-0">
                    <div className={`text-sm font-medium ${task.status === 'completed' ? 'text-slate-400 line-through' : ''}`}>{task.title}</div>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                      {task.dueAt && (
                        <span>
                          {t('tasks.due')}: <When date={task.dueAt} />
                        </span>
                      )}
                      {projectName(task.projectId) && <span>· {projectName(task.projectId)}</span>}
                      {task.source !== 'user' && <span>· {t('tasks.source')}: {task.source}</span>}
                    </div>
                  </button>
                  {task.priority !== 'normal' && <Badge tone={task.priority === 'urgent' ? 'red' : task.priority === 'high' ? 'amber' : 'slate'}>{t(`priority.${task.priority}`)}</Badge>}
                  <select aria-label={t('common.status')} value={task.status} onChange={(e) => update.mutate({ id: task.id, data: { status: e.target.value as TaskStatus } })} className="py-1 text-xs">
                    {TASK_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`status.${s}`)}
                      </option>
                    ))}
                  </select>
                  <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && remove.mutate(task.id)} icon={<Trash2 className="h-4 w-4" />} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {editing && <TaskModal task={editing === 'new' ? null : editing} projects={projects.data ?? []} defaultProjectId={projectId} onClose={() => setEditing(null)} onSaved={invalidate} />}
    </div>
  );
}

function TaskModal({ task, projects, defaultProjectId, onClose, onSaved }: { task: Task | null; projects: Project[]; defaultProjectId: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [priority, setPriority] = useState<Task['priority']>(task?.priority ?? 'normal');
  const [due, setDue] = useState(toLocalInput(task?.dueAt));
  const [projectId, setProjectId] = useState(task?.projectId ?? defaultProjectId);
  const save = useMutation({
    mutationFn: () => {
      const body = { title, description: description || null, priority, dueAt: due ? new Date(due).toISOString() : null, projectId: projectId || null };
      return task ? api(`/api/tasks/${task.id}`, { method: 'PATCH', body }) : api('/api/tasks', { body });
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <Modal open onClose={onClose} title={task ? t('common.edit') : t('tasks.new')}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label={t('tasks.title')}>{(id) => <input id={id} required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
        <Field label={t('tasks.description')}>{(id) => <textarea id={id} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('tasks.priority')}>
            {(id) => (
              <select id={id} value={priority} onChange={(e) => setPriority(e.target.value as Task['priority'])}>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`priority.${p}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('tasks.due')}>{(id) => <input id={id} type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        </div>
        <Field label={t('tasks.project')}>
          {(id) => (
            <select id={id} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">—</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        {save.isError && <p role="alert" className="text-sm text-red-600">{errMsg(save.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
