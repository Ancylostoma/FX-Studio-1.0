import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Bot, Brain, Download, Globe, HardDrive, KeyRound, OctagonX, Pin, PinOff, Plus, ShieldAlert, ShieldCheck, Trash2, UserRound, type LucideIcon } from 'lucide-react';
import { api, apiBase, errMsg, setBaseUrl } from '../lib/api.ts';
import { isNative, serverStore } from '../lib/platform.ts';
import { useI18n } from '../i18n/index.tsx';
import { useSession } from '../lib/session.tsx';
import type { Memory, Provider, User } from '../lib/types.ts';
import { Badge, Button, ErrorState, Field, Fold, Modal, Notice, PageHeader, Spinner, Toggle } from '../components/ui.tsx';
import { ThemeSelect } from '../components/account.tsx';
import { StopButton } from '../components/StopButton.tsx';
import { When } from '../components/common.tsx';

interface SettingsResponse {
  user: User;
  capabilities: { email: boolean; push: boolean };
}

export default function SettingsPage() {
  const { t } = useI18n();
  const loc = useLocation();
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<SettingsResponse>('/api/settings') });

  useEffect(() => {
    if (!loc.hash || settings.isLoading) return;
    document.getElementById(loc.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [loc.hash, settings.isLoading]);

  if (settings.isLoading) return <Spinner />;
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />;
  const { user, capabilities } = settings.data!;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3">
      <PageHeader title={t('nav.settings')} />
      <Profile user={user} />
      <Providers />
      <Privacy user={user} />
      <MemorySection />
      <Notifications user={user} capabilities={capabilities} />
      <Automation />
      <Security />
      <DataSection user={user} />
      {isNative && <ServerSection />}
    </div>
  );
}

/** One subject of the settings. Closed, unless the person came by a link that names it (/settings#privacy). */
function Part({ id, icon: Icon, title, hint, actions, children }: { id: string; icon: LucideIcon; title: ReactNode; hint?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const { hash } = useLocation();
  return (
    <Fold id={id} title={title} hint={hint} icon={<Icon className="h-5 w-5" />} open={hash === `#${id}`}>
      {actions && <div className="mb-3 flex flex-wrap gap-2">{actions}</div>}
      {children}
    </Fold>
  );
}

function useSaveSettings() {
  const qc = useQueryClient();
  const { setUser } = useSession();
  return useMutation({
    mutationFn: (data: Partial<User>) => api<{ user: User }>('/api/settings', { method: 'PUT', body: data }),
    onSuccess: (r) => {
      setUser(r.user);
      void qc.invalidateQueries({ queryKey: ['settings'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

function Profile({ user }: { user: User }) {
  const { t } = useI18n();
  const save = useSaveSettings();
  const [name, setName] = useState(user.name);
  const [timezone, setTimezone] = useState(user.timezone);
  const [locale, setLocale] = useState(user.locale);
  const zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [timezone];
  return (
    <Part id="profile" icon={UserRound} title={t('set.profile')} hint={t('set.profileHint')}>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate({ name, timezone, locale });
        }}
      >
        <Field label={t('common.name')}>{(id) => <input id={id} required value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label={t('set.language')}>
          {(id) => (
            <select id={id} value={locale} onChange={(e) => setLocale(e.target.value as 'es' | 'en')}>
              <option value="es">Español</option>
              <option value="en">English</option>
            </select>
          )}
        </Field>
        <Field label={t('set.timezone')}>
          {(id) => (
            <select id={id} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {zones.map((z) => (
                <option key={z}>{z}</option>
              ))}
            </select>
          )}
        </Field>
        <ThemeSelect />
        <div className="flex items-center gap-2 sm:col-span-2">
          <Button type="submit" variant="primary" loading={save.isPending}>
            {t('common.save')}
          </Button>
          {save.isSuccess && <span className="text-sm text-emerald-700">{t('common.saved')}</span>}
          {save.isError && <span className="text-sm text-red-600">{errMsg(save.error)}</span>}
        </div>
      </form>
      <p className="mt-2 text-xs text-slate-500">{user.email}</p>
    </Part>
  );
}

interface ProviderCatalog {
  anthropic: { defaultModel: string; models: string[] };
  openai_compatible: { defaultModel: string; models: string[]; note?: string };
  ollama: { defaultModel: string; models: string[]; defaultBaseUrl: string };
}

function Providers() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['providers'], queryFn: () => api<Provider[]>('/api/providers') });
  const [editing, setEditing] = useState<Provider | 'new' | null>(null);
  const [testResult, setTestResult] = useState<Record<string, string>>({});
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['providers'] });
  const test = useMutation({
    mutationFn: (id: string) => api<{ ok: boolean; model?: string; reply?: string; error?: string }>(`/api/providers/${id}/test`, { method: 'POST' }),
    onSuccess: (r, id) => {
      setTestResult((s) => ({ ...s, [id]: r.ok ? `✓ ${t('set.testOk')} (${r.model}): ${r.reply}` : `✗ ${r.error}` }));
      invalidate();
    },
  });
  const makeDefault = useMutation({ mutationFn: (id: string) => api(`/api/providers/${id}`, { method: 'PUT', body: { isDefault: true } }), onSuccess: invalidate });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/providers/${id}`, { method: 'DELETE' }), onSuccess: invalidate });

  return (
    <>
      <Part id="providers" icon={Bot} title={t('set.providers')} hint={t('set.providersHint')} actions={<Button size="sm" variant="primary" onClick={() => setEditing('new')} icon={<Plus className="h-3.5 w-3.5" />}>{t('set.addProvider')}</Button>}>
        <p className="mb-3 text-xs text-slate-500">{t('set.apiKeyHint')}</p>
        {list.isLoading && <Spinner />}
        {list.isError && <ErrorState error={list.error} />}
        {list.data?.length === 0 && <p className="text-sm text-slate-500">{t('common.none')}</p>}
        <ul className="flex flex-col gap-3">
          {list.data?.map((p) => (
            <li key={p.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{p.label}</span>
                <Badge>{p.kind}</Badge>
                <code className="text-xs">{p.model}</code>
                {p.isDefault && <Badge tone="green">{t('set.default')}</Badge>}
                <Badge tone={p.external ? 'amber' : 'blue'}>{p.external ? t('set.external') : t('set.local')}</Badge>
                {p.lastTestOk === false && <Badge tone="red">✗</Badge>}
              </div>
              {p.baseUrl && <p className="mt-1 text-xs text-slate-500">{p.baseUrl}</p>}
              {testResult[p.id] && <p className={`mt-1 text-sm ${testResult[p.id]!.startsWith('✓') ? 'text-emerald-700' : 'text-red-600'}`}>{testResult[p.id]}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" loading={test.isPending && test.variables === p.id} onClick={() => test.mutate(p.id)}>
                  {t('common.test')}
                </Button>
                {!p.isDefault && (
                  <Button size="sm" onClick={() => makeDefault.mutate(p.id)}>
                    {t('set.makeDefault')}
                  </Button>
                )}
                <Button size="sm" onClick={() => setEditing(p)}>
                  {t('common.edit')}
                </Button>
                <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && del.mutate(p.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
              </div>
            </li>
          ))}
        </ul>
      </Part>
      {editing && <ProviderModal provider={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={invalidate} />}
    </>
  );
}

function ProviderModal({ provider, onClose, onSaved }: { provider: Provider | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const catalog = useQuery({ queryKey: ['provider-catalog'], queryFn: () => api<ProviderCatalog>('/api/providers/catalog') });
  const [kind, setKind] = useState<Provider['kind']>(provider?.kind ?? 'anthropic');
  const [label, setLabel] = useState(provider?.label ?? 'Anthropic');
  const [model, setModel] = useState(provider?.model ?? '');
  const [baseUrl, setBaseUrlState] = useState(provider?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [effort, setEffort] = useState(provider?.settings.effort ?? '');
  const [price, setPrice] = useState({ input: String(provider?.settings.price?.input ?? ''), output: String(provider?.settings.price?.output ?? '') });
  const models = useQuery({ queryKey: ['provider-models', provider?.id], queryFn: () => api<{ models: string[]; error?: string }>(`/api/providers/${provider!.id}/models`), enabled: Boolean(provider) });

  useEffect(() => {
    if (provider || !catalog.data) return;
    const c = catalog.data[kind];
    setModel(c.defaultModel);
    setLabel(kind === 'anthropic' ? 'Anthropic' : kind === 'ollama' ? 'Ollama (local)' : 'OpenAI-compatible');
    setBaseUrlState(kind === 'ollama' ? catalog.data.ollama.defaultBaseUrl : '');
  }, [kind, catalog.data, provider]);

  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = {
        kind,
        label,
        model,
        baseUrl: baseUrl || '',
        settings:
          kind === 'anthropic' && effort
            ? { effort }
            : kind === 'openai_compatible' && price.input !== '' && price.output !== ''
              ? { price: { input: Number(price.input), output: Number(price.output) } }
              : {},
      };
      if (apiKey) body.apiKey = apiKey;
      return provider ? api(`/api/providers/${provider.id}`, { method: 'PUT', body }) : api('/api/providers', { body });
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
  });
  const suggestions = [...new Set([...(catalog.data?.[kind].models ?? []), ...(models.data?.models ?? [])])];

  return (
    <Modal open onClose={onClose} title={provider ? t('common.edit') : t('set.addProvider')}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label={t('set.kind')}>
          {(id) => (
            <select id={id} value={kind} disabled={Boolean(provider)} onChange={(e) => setKind(e.target.value as Provider['kind'])}>
              <option value="anthropic">Anthropic (Claude API)</option>
              <option value="openai_compatible">OpenAI-compatible (/chat/completions)</option>
              <option value="ollama">Ollama (local)</option>
            </select>
          )}
        </Field>
        <Field label={t('conn.label')}>{(id) => <input id={id} required value={label} onChange={(e) => setLabel(e.target.value)} />}</Field>
        <Field label={t('set.model')} hint={kind === 'anthropic' ? t('set.modelHint') : undefined}>
          {(id) => (
            <>
              <input id={id} required list={`${id}-models`} value={model} onChange={(e) => setModel(e.target.value)} spellCheck={false} />
              <datalist id={`${id}-models`}>
                {suggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        {kind !== 'anthropic' && (
          <Field label={t('set.baseUrl')} hint={kind === 'openai_compatible' ? catalog.data?.openai_compatible.note : undefined}>
            {(id) => <input id={id} type="url" required={kind === 'openai_compatible'} value={baseUrl} onChange={(e) => setBaseUrlState(e.target.value)} placeholder={kind === 'ollama' ? (catalog.data?.ollama.defaultBaseUrl ?? 'http://localhost:11434') : 'https://…/v1'} />}
          </Field>
        )}
        <Field label={t('set.apiKey')} hint={provider?.hasApiKey ? '••••••• (guardada — escribe una nueva para reemplazarla)' : t('set.apiKeyHint')}>
          {(id) => <input id={id} type="password" autoComplete="off" required={kind === 'anthropic' && !provider?.hasApiKey} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />}
        </Field>
        {kind === 'anthropic' && (
          <Field label={t('set.effort')}>
            {(id) => (
              <select id={id} value={effort} onChange={(e) => setEffort(e.target.value)}>
                <option value="">— (default)</option>
                {['low', 'medium', 'high', 'xhigh', 'max'].map((e) => (
                  <option key={e} value={e}>
                    {e}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {kind === 'openai_compatible' && (
          <div className="grid grid-cols-2 gap-3">
            {(['input', 'output'] as const).map((k) => (
              <Field key={k} label={t(k === 'input' ? 'set.priceIn' : 'set.priceOut')} hint={k === 'input' ? t('set.priceHint') : undefined}>
                {(id) => <input id={id} type="number" min={0} max={1000} step="any" value={price[k]} onChange={(e) => setPrice({ ...price, [k]: e.target.value })} />}
              </Field>
            ))}
          </div>
        )}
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

function Privacy({ user }: { user: User }) {
  const { t } = useI18n();
  const save = useSaveSettings();
  return (
    <Part id="privacy" icon={ShieldCheck} title={t('set.privacy')}>
      <div className="flex flex-col gap-3">
        <Toggle checked={user.aiConsent} onChange={(v) => save.mutate({ aiConsent: v })} label={t('set.aiConsent')} hint={t('set.aiConsentHint')} />
        {user.aiConsentAt && (
          <p className="text-xs text-slate-500">
            ✓ <When date={user.aiConsentAt} relative={false} />
          </p>
        )}
        <Toggle checked={user.agentMemoryWrites} onChange={(v) => save.mutate({ agentMemoryWrites: v })} label={t('set.memoryWrites')} />
        {save.isError && <p className="text-sm text-red-600">{errMsg(save.error)}</p>}
      </div>
    </Part>
  );
}

function MemorySection() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['memory'], queryFn: () => api<Memory[]>('/api/memory') });
  const [content, setContent] = useState('');
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['memory'] });
  const add = useMutation({
    mutationFn: () => api('/api/memory', { body: { content } }),
    onSuccess: () => {
      setContent('');
      invalidate();
    },
  });
  const patch = useMutation({ mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => api(`/api/memory/${id}`, { method: 'PATCH', body: { pinned } }), onSuccess: invalidate });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/memory/${id}`, { method: 'DELETE' }), onSuccess: invalidate });
  const clear = useMutation({ mutationFn: () => api('/api/memory', { method: 'DELETE' }), onSuccess: invalidate });
  return (
    <Part
      id="memory"
      icon={Brain}
      title={t('set.memory')}
      actions={
        <Button size="sm" variant="ghost" disabled={!list.data?.length} onClick={() => window.confirm(t('common.confirm')) && clear.mutate()}>
          {t('set.memoryClear')}
        </Button>
      }
    >
      <form
        className="mb-3 flex gap-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (content.trim()) add.mutate();
        }}
      >
        <label htmlFor="memory-new" className="sr-only">
          {t('set.memoryAdd')}
        </label>
        <input id="memory-new" className="flex-1" maxLength={1000} value={content} onChange={(e) => setContent(e.target.value)} placeholder={t('set.memoryAdd')} />
        <Button type="submit" loading={add.isPending} icon={<Plus className="h-4 w-4" />}>
          {t('common.add')}
        </Button>
      </form>
      {list.isLoading && <Spinner />}
      <ul className="flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
        {list.data?.map((m) => (
          <li key={m.id} className="flex items-center gap-2 py-2 text-sm">
            <span className="flex-1">{m.content}</span>
            <Badge tone={m.source === 'agent' ? 'violet' : 'slate'}>{m.source}</Badge>
            <Button size="sm" variant="ghost" aria-label={t('set.pinned')} aria-pressed={m.pinned} onClick={() => patch.mutate({ id: m.id, pinned: !m.pinned })} icon={m.pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />} />
            <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => del.mutate(m.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
          </li>
        ))}
      </ul>
    </Part>
  );
}

function Notifications({ user, capabilities }: { user: User; capabilities: SettingsResponse['capabilities'] }) {
  const { t } = useI18n();
  const save = useSaveSettings();
  return (
    <Part id="notifications" icon={Bell} title={t('set.notifications')}>
      <div className="flex flex-col gap-3">
        <Toggle checked={user.notifyEmail} disabled={!capabilities.email} onChange={(v) => save.mutate({ notifyEmail: v })} label={t('set.notifyEmail')} hint={capabilities.email ? undefined : t('set.notConfigured')} />
        <Toggle checked={user.notifyPush} disabled={!capabilities.push} onChange={(v) => save.mutate({ notifyPush: v })} label={t('set.notifyPush')} hint={capabilities.push ? undefined : t('set.notConfigured')} />
      </div>
    </Part>
  );
}

function Automation() {
  const { t } = useI18n();
  return (
    <Part id="automation" icon={OctagonX} title={t('set.automation')}>
      <p className="mb-3 text-sm text-slate-500">{t('stop.confirm')}</p>
      <StopButton />
    </Part>
  );
}

function Security() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<{ id: string; kind: string; userAgent: string | null; lastUsedAt: string; current: boolean }[]>('/api/auth/sessions') });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/api/auth/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['sessions'] }) });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const change = useMutation({
    mutationFn: () => api('/api/auth/password', { body: { current, next } }),
    onSuccess: () => {
      setCurrent('');
      setNext('');
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
  return (
    <Part
      id="security"
      icon={KeyRound}
      title={t('set.security')}
    >
      <h3 className="mb-2 text-sm font-semibold">{t('set.sessions')}</h3>
      {sessions.isLoading && <Spinner />}
      <ul className="mb-4 flex flex-col divide-y divide-slate-100 dark:divide-slate-800">
        {sessions.data?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <Badge>{s.kind === 'bearer' ? 'Android' : 'Web'}</Badge>
            <span className="min-w-0 flex-1 truncate text-xs text-slate-500" title={s.userAgent ?? ''}>
              {s.userAgent ?? '—'}
            </span>
            <span className="text-xs text-slate-500">
              <When date={s.lastUsedAt} />
            </span>
            {s.current ? (
              <Badge tone="green">{t('set.current')}</Badge>
            ) : (
              <Button size="sm" onClick={() => revoke.mutate(s.id)}>
                {t('set.revoke')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <h3 className="mb-2 text-sm font-semibold">{t('set.changePassword')}</h3>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          change.mutate();
        }}
      >
        <Field label={t('set.currentPassword')}>{(id) => <input id={id} type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
        <Field label={t('set.newPassword')} hint={t('auth.passwordHint')}>
          {(id) => <input id={id} type="password" autoComplete="new-password" minLength={10} required value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <div className="flex items-center gap-2 sm:col-span-2">
          <Button type="submit" loading={change.isPending}>
            {t('set.changePassword')}
          </Button>
          {change.isSuccess && <span className="text-sm text-emerald-700">{t('common.saved')}</span>}
          {change.isError && <span className="text-sm text-red-600">{errMsg(change.error)}</span>}
        </div>
      </form>
    </Part>
  );
}

function DataSection({ user }: { user: User }) {
  const { t } = useI18n();
  const save = useSaveSettings();
  const { signOut } = useSession();
  const [retention, setRetention] = useState(user.retentionDays);
  const [delOpen, setDelOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const exportData = useMutation({
    mutationFn: async () => {
      const data = await api<unknown>('/api/account/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `juanita-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  });
  const del = useMutation({
    mutationFn: () => api('/api/account/delete', { body: { password, confirm } }),
    onSuccess: () => void signOut(),
  });
  return (
    <Part id="data" icon={HardDrive} title={t('set.data')}>
      <div className="flex flex-col gap-4">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            save.mutate({ retentionDays: retention });
          }}
        >
          <Field label={t('set.retention')}>{(id) => <input id={id} type="number" min={7} max={3650} value={retention} onChange={(e) => setRetention(Number(e.target.value))} className="w-32" />}</Field>
          <Button type="submit" loading={save.isPending}>
            {t('common.save')}
          </Button>
        </form>
        <div>
          <Button onClick={() => exportData.mutate()} loading={exportData.isPending} icon={<Download className="h-4 w-4" />}>
            {t('set.export')}
          </Button>
          {exportData.isError && <p className="mt-1 text-sm text-red-600">{errMsg(exportData.error)}</p>}
        </div>
        <div>
          <Button variant="danger" onClick={() => setDelOpen(true)} icon={<ShieldAlert className="h-4 w-4" />}>
            {t('set.deleteAccount')}
          </Button>
        </div>
      </div>
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title={t('set.deleteAccount')}>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            del.mutate();
          }}
        >
          <Notice tone="red">{t('set.deleteConfirm')}</Notice>
          <Field label="ELIMINAR">{(id) => <input id={id} required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />}</Field>
          <Field label={t('auth.password')}>{(id) => <input id={id} type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />}</Field>
          {del.isError && <p role="alert" className="text-sm text-red-600">{errMsg(del.error)}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDelOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" variant="danger" disabled={confirm !== 'ELIMINAR'} loading={del.isPending}>
              {t('common.delete')}
            </Button>
          </div>
        </form>
      </Modal>
    </Part>
  );
}

function ServerSection() {
  const { t } = useI18n();
  const { signOut } = useSession();
  const [url, setUrl] = useState(apiBase());
  return (
    <Part id="server" icon={Globe} title={t('set.server')}>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e: FormEvent) => {
          e.preventDefault();
          if (!window.confirm(t('common.confirm'))) return;
          await serverStore.set(url);
          await signOut();
          setBaseUrl(url);
        }}
      >
        <Field label={t('auth.server')}>{(id) => <input id={id} type="url" required value={url} onChange={(e) => setUrl(e.target.value)} className="w-72" />}</Field>
        <Button type="submit">{t('common.save')}</Button>
      </form>
    </Part>
  );
}
