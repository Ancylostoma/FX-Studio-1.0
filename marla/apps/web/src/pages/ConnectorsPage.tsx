import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, KeyRound, Plug, PlugZap, RefreshCw, ShieldCheck, Trash2, Unplug, Wrench } from 'lucide-react';
import { MCP_TOOL_PERMISSIONS } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import type { CatalogEntry, Connector, ControlOverview } from '../lib/types.ts';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, Notice, PageHeader, Spinner, Toggle, type Tone } from '../components/ui.tsx';
import { When } from '../components/common.tsx';
import { BotSteps, TelegramChats, TelegramRule } from '../components/telegram.tsx';

const maturityTone: Record<string, Tone> = { implemented: 'slate', tested_mock: 'blue', connected_real: 'green', operational: 'green', blocked: 'red', planned: 'slate' };
const statusTone: Record<string, Tone> = { connected: 'green', demo: 'violet', error: 'red', disconnected: 'slate', not_configured: 'amber' };

interface McpTool {
  id: string;
  name: string;
  description: string | null;
  inputSchema: unknown;
  permission: string;
}

export function MaturityBadge({ maturity }: { maturity: string }) {
  const { t } = useI18n();
  return <Badge tone={maturityTone[maturity] ?? 'slate'}>{t(`conn.maturity.${maturity}` as MessageKey)}</Badge>;
}

async function startOAuth(provider: string, connectorId: string) {
  const { url } = await api<{ url: string }>(`/api/oauth/${provider}/start`, { body: { connectorId } });
  window.location.assign(url);
}

export default function ConnectorsPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const catalog = useQuery({ queryKey: ['connector-catalog'], queryFn: () => api<CatalogEntry[]>('/api/connectors/catalog') });
  const accounts = useQuery({ queryKey: ['connectors'], queryFn: () => api<Connector[]>('/api/connectors') });
  const [adding, setAdding] = useState<CatalogEntry | null>(null);
  const oauth = params.get('oauth');
  const oauthMsg = params.get('message');

  useEffect(() => {
    if (!oauth) return;
    const tm = setTimeout(() => setParams({}, { replace: true }), 15_000);
    return () => clearTimeout(tm);
  }, [oauth, setParams]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('nav.connectors')} />
      {oauth === 'ok' && (
        <div className="mb-4">
          <Notice tone="green">{t('conn.oauthOk')}</Notice>
        </div>
      )}
      {oauth === 'error' && (
        <div className="mb-4">
          <Notice tone="red">{t('conn.oauthError', { msg: oauthMsg ?? '' })}</Notice>
        </div>
      )}

      <h2 className="mb-2 text-lg font-semibold">{t('conn.accounts')}</h2>
      {accounts.isLoading && <Spinner />}
      {accounts.isError && <ErrorState error={accounts.error} onRetry={() => void accounts.refetch()} />}
      {accounts.data?.length === 0 && <EmptyState icon={<Plug className="h-6 w-6" />}>{t('common.none')}</EmptyState>}
      <div className="grid gap-3 md:grid-cols-2">
        {accounts.data?.map((c) => (
          <AccountCard key={c.id} c={c} entry={catalog.data?.find((e) => e.type === c.type)} />
        ))}
      </div>

      <h2 className="mt-8 mb-2 text-lg font-semibold">{t('conn.catalog')}</h2>
      {catalog.isLoading && <Spinner />}
      {catalog.isError && <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {catalog.data?.map((e) => (
          <Card key={e.type} className="flex flex-col">
            <div className="mb-1 flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
              <h3 className="font-semibold">{e.name}</h3>
              <MaturityBadge maturity={e.maturity} />
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">{e.description}</p>
            <details className="mt-2 text-xs text-slate-500">
              <summary className="cursor-pointer">{t('conn.requirements')}</summary>
              <ul className="mt-1 list-disc pl-4">
                {e.requirements.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              {e.limitations.length > 0 && (
                <>
                  <div className="mt-2 font-medium">{t('conn.limitations')}</div>
                  <ul className="list-disc pl-4">
                    {e.limitations.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </>
              )}
              {e.docsUrl && (
                <a href={e.docsUrl} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-brand-600">
                  Docs <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </details>
            <div className="mt-auto pt-3">
              {e.authModes.length > 0 ? (
                <Button size="sm" variant="primary" onClick={() => setAdding(e)} icon={<PlugZap className="h-3.5 w-3.5" />}>
                  {t('conn.add')}
                </Button>
              ) : (
                <span className="text-xs text-slate-500">{t('conn.maturity.planned')}</span>
              )}
            </div>
          </Card>
        ))}
      </div>
      {adding && <AddConnectorModal entry={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function AccountCard({ c, entry }: { c: Connector; entry?: CatalogEntry }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['connectors'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const patch = useMutation({ mutationFn: (permissions: Partial<Connector['permissions']>) => api(`/api/connectors/${c.id}`, { method: 'PATCH', body: { permissions } }), onSuccess: invalidate });
  const test = useMutation({ mutationFn: () => api<{ ok: boolean; error?: string; result?: { summary: string } }>(`/api/connectors/${c.id}/test`, { method: 'POST' }), onSuccess: invalidate });
  const disconnect = useMutation({ mutationFn: () => api(`/api/connectors/${c.id}/disconnect`, { method: 'POST' }), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: () => api(`/api/connectors/${c.id}`, { method: 'DELETE' }), onSuccess: invalidate });
  const reauth = useMutation({ mutationFn: () => startOAuth(entry?.oauthProvider ?? '', c.id) });
  const recommend = useMutation({
    mutationFn: () => api<{ read: number; action: number; blocked: number }>(`/api/connectors/${c.id}/mcp-tools/recommended`, { method: 'POST' }),
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ['mcp-tools', c.id] });
    },
  });
  const tools = useQuery({ queryKey: ['mcp-tools', c.id], queryFn: () => api<McpTool[]>(`/api/connectors/${c.id}/mcp-tools`), enabled: Boolean(c.preset) && c.status === 'connected' });
  const allBlocked = Boolean(c.preset) && Boolean(tools.data?.length) && tools.data!.every((x) => x.permission === 'blocked');
  const [showTools, setShowTools] = useState(false);
  const needsAuth = c.mode === 'oauth' && (c.status === 'not_configured' || c.status === 'disconnected' || c.status === 'error');

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{c.label}</h3>
          <p className="text-xs text-slate-500">{c.name}</p>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge tone={statusTone[c.status] ?? 'slate'}>{t(`conn.status.${c.status}` as MessageKey)}</Badge>
          <MaturityBadge maturity={c.maturity} />
          {c.mode === 'demo' && <Badge tone="violet">{t('common.demo')}</Badge>}
        </div>
      </div>
      {c.lastError && <p className="mt-2 text-sm text-red-600">{c.lastError}</p>}
      <p className="mt-1 text-xs text-slate-500">
        {t('conn.lastCheck')}: <When date={c.lastCheckedAt} />
      </p>
      <fieldset className="mt-3 grid grid-cols-2 gap-2">
        <legend className="mb-1 text-sm font-medium">{t('conn.permissions')}</legend>
        {/* A bot does not read their Telegram: it only writes. */}
        {c.type !== 'telegram' && (
          <>
            <Toggle checked={c.permissions.read} onChange={(v) => patch.mutate({ read: v })} label={t('conn.perm.read')} />
            <Toggle checked={c.permissions.draft} onChange={(v) => patch.mutate({ draft: v })} label={t('conn.perm.draft')} />
          </>
        )}
        <Toggle checked={c.permissions.action} onChange={(v) => patch.mutate({ action: v })} label={t(c.type === 'telegram' ? 'tg.publish' : 'conn.perm.action')} />
        <Toggle checked={c.permissions.ai} onChange={(v) => patch.mutate({ ai: v })} label={t('conn.perm.ai')} hint={t('conn.perm.aiHint')} />
      </fieldset>
      {patch.isError && <p className="mt-1 text-xs text-red-600">{errMsg(patch.error)}</p>}
      {test.data && <p className={`mt-2 text-sm ${test.data.ok ? 'text-emerald-700' : 'text-red-600'}`}>{test.data.ok ? `✓ ${test.data.result?.summary ?? ''}` : test.data.error ?? test.data.result?.summary}</p>}
      {allBlocked && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{t('conn.toolsBlocked')}</p>}
      {recommend.data && <p className="mt-2 text-sm text-emerald-700">{t('conn.recommendedDone', recommend.data)}</p>}
      {recommend.isError && <p className="mt-2 text-sm text-red-600">{errMsg(recommend.error)}</p>}
      {Boolean(c.preset) && c.status === 'connected' && !allBlocked && !c.permissions.ai && Boolean(tools.data?.length) && (
        <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{t('conn.recommendedAi')}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {Boolean(c.preset) && c.status === 'connected' && (
          <Button size="sm" variant={allBlocked ? 'primary' : undefined} loading={recommend.isPending} onClick={() => window.confirm(t('conn.recommendedConfirm')) && recommend.mutate()} icon={<ShieldCheck className="h-3.5 w-3.5" />}>
            {t('conn.recommended')}
          </Button>
        )}
        {needsAuth && entry?.oauthProvider && (
          <Button size="sm" variant="primary" disabled={!entry.oauthReady} loading={reauth.isPending} onClick={() => reauth.mutate()} icon={<KeyRound className="h-3.5 w-3.5" />}>
            {t('conn.oauth')}
          </Button>
        )}
        <Button size="sm" loading={test.isPending} onClick={() => test.mutate()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
          {t('common.test')}
        </Button>
        {c.type === 'mcp' && (
          <Button size="sm" onClick={() => setShowTools(!showTools)} icon={<Wrench className="h-3.5 w-3.5" />} aria-expanded={showTools}>
            {t('conn.mcpTools')}
          </Button>
        )}
        {c.hasCredentials && (
          <Button size="sm" loading={disconnect.isPending} onClick={() => window.confirm(t('common.confirm')) && disconnect.mutate()} icon={<Unplug className="h-3.5 w-3.5" />}>
            {t('conn.disconnect')}
          </Button>
        )}
        <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && remove.mutate()} icon={<Trash2 className="h-3.5 w-3.5" />} />
      </div>
      {reauth.isError && <p className="mt-1 text-xs text-red-600">{errMsg(reauth.error)}</p>}
      {showTools && <McpTools connectorId={c.id} />}
      {c.type === 'telegram' && c.hasCredentials && (
        <>
          <TelegramChats c={c} />
          <Freely />
        </>
      )}
    </Card>
  );
}

/** Whether what they order for Telegram waits for their yes. The same permission as in Encargos. */
function Freely() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['control'], queryFn: () => api<ControlOverview>('/api/control') });
  const a = q.data?.telegram;
  return a?.chats ? (
    <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
      <h4 className="flex items-center gap-2 text-sm font-medium">
        {t('tg.alone')} <Badge tone={a.on ? 'green' : 'slate'}>{t(a.on ? 'auto.on' : 'auto.off')}</Badge>
      </h4>
      <TelegramRule key={a.perDay} a={a} />
    </div>
  ) : null;
}

function McpTools({ connectorId }: { connectorId: string }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const tools = useQuery({ queryKey: ['mcp-tools', connectorId], queryFn: () => api<McpTool[]>(`/api/connectors/${connectorId}/mcp-tools`) });
  const refresh = useMutation({ mutationFn: () => api(`/api/connectors/${connectorId}/mcp-tools/refresh`, { method: 'POST' }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['mcp-tools', connectorId] }) });
  const setPerm = useMutation({
    mutationFn: ({ id, permission }: { id: string; permission: string }) => api(`/api/connectors/${connectorId}/mcp-tools/${id}`, { method: 'PATCH', body: { permission } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mcp-tools', connectorId] }),
  });
  return (
    <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{t('conn.mcpHint')}</p>
        <Button size="sm" loading={refresh.isPending} onClick={() => refresh.mutate()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
          {t('conn.mcpRefresh')}
        </Button>
      </div>
      {refresh.isError && <ErrorState error={refresh.error} />}
      {tools.isLoading && <Spinner />}
      {tools.data?.length === 0 && <p className="text-sm text-slate-500">{t('common.none')}</p>}
      <ul className="flex flex-col gap-2">
        {tools.data?.map((tool) => (
          <li key={tool.id} className="flex flex-wrap items-center gap-2 text-sm">
            <div className="min-w-0 flex-1">
              <code className="text-xs">{tool.name}</code>
              {tool.description && <p className="truncate text-xs text-slate-500">{tool.description}</p>}
            </div>
            <select aria-label={tool.name} value={tool.permission} onChange={(e) => setPerm.mutate({ id: tool.id, permission: e.target.value })} className="py-1 text-xs">
              {MCP_TOOL_PERMISSIONS.map((p) => (
                <option key={p} value={p}>
                  {t(`conn.toolPerm.${p}` as MessageKey)}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  );
}

function parseHeaders(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const idx = line.indexOf(':');
    if (idx > 0) out[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return out;
}

function AddConnectorModal({ entry, onClose }: { entry: CatalogEntry; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [mode, setMode] = useState(entry.authModes[0]!);
  const [label, setLabel] = useState(entry.name);
  const [baseUrl, setBaseUrl] = useState('');
  const [token, setToken] = useState('');
  const [headers, setHeaders] = useState('');
  const [healthPath, setHealthPath] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');

  const create = useMutation({
    mutationFn: async () => {
      const config: Record<string, unknown> = {};
      if (entry.type === 'canvas' && mode !== 'demo') config.baseUrl = baseUrl;
      if (entry.type === 'mcp') config.url = baseUrl;
      if (entry.type === 'custom_rest') {
        config.baseUrl = baseUrl;
        if (healthPath) config.healthPath = healthPath;
      }
      const body: Record<string, unknown> = { type: entry.type, label, mode, config };
      if (mode === 'token') body.credentials = { token };
      if (mode === 'header') body.credentials = { headers: parseHeaders(headers) };
      if (entry.type === 'mcp' && mode === 'oauth' && clientId) {
        config.oauthClientId = clientId.trim();
        if (clientSecret) body.credentials = { clientSecret };
      }
      const c = await api<Connector>('/api/connectors', { body });
      if (mode === 'oauth' && entry.oauthProvider) {
        await startOAuth(entry.oauthProvider, c.id);
      }
      return c;
    },
    onSuccess: (c) => {
      void qc.invalidateQueries({ queryKey: ['connectors'] });
      if (c.status !== 'error') onClose();
    },
    // The account may exist even when starting OAuth failed: show it so it can be retried or removed.
    onError: () => void qc.invalidateQueries({ queryKey: ['connectors'] }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  const needsUrl = (entry.type === 'canvas' && mode !== 'demo') || entry.type === 'mcp' || entry.type === 'custom_rest';

  return (
    <Modal open onClose={onClose} title={`${t('conn.add')}: ${entry.name}`}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label={t('conn.label')}>{(id) => <input id={id} required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />}</Field>
        {entry.authModes.length > 1 && (
          <Field label={t('conn.mode')}>
            {(id) => (
              <select id={id} value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
                {entry.authModes.map((m) => (
                  <option key={m} value={m} disabled={m === 'oauth' && !entry.oauthReady}>
                    {m === 'oauth' ? `OAuth${entry.oauthReady ? '' : ` (${t('conn.oauthNotReady')})`}` : m === 'demo' ? t('common.demo') : m === 'token' ? t('conn.token') : 'Header'}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {mode === 'oauth' && !entry.oauthReady && <Notice tone="amber">{t('conn.oauthNotReady')}</Notice>}
        {needsUrl && (
          <Field label={entry.type === 'mcp' ? 'URL MCP' : t('conn.baseUrl')}>
            {(id) => <input id={id} type="url" required value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://" />}
          </Field>
        )}
        {entry.type === 'custom_rest' && (
          <Field label="Health path" hint={t('common.optional')}>
            {(id) => <input id={id} value={healthPath} onChange={(e) => setHealthPath(e.target.value)} placeholder="/health" />}
          </Field>
        )}
        {entry.type === 'telegram' && <BotSteps />}
        {mode === 'token' && (
          <Field label={t(entry.type === 'telegram' ? 'tg.key' : 'conn.token')} hint={entry.type === 'telegram' ? t('tg.keyHint') : undefined}>
            {(id) => (
              <input
                id={id}
                type="password"
                autoComplete="off"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                onPaste={(e) => {
                  // The whole message of @BotFather, in one line, would glue other words to the key.
                  const key = entry.type === 'telegram' && /\d{6,}:[\w-]{30,}/.exec(e.clipboardData.getData('text'))?.[0];
                  if (!key) return;
                  e.preventDefault();
                  setToken(key);
                }}
              />
            )}
          </Field>
        )}
        {mode === 'header' && (
          <Field label={t('conn.headers')}>{(id) => <textarea id={id} rows={3} value={headers} onChange={(e) => setHeaders(e.target.value)} placeholder="Authorization: Bearer …" autoComplete="off" spellCheck={false} />}</Field>
        )}
        {entry.type === 'mcp' && mode === 'oauth' && (
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-500">{t('conn.manualClient')}</summary>
            <div className="mt-2 flex flex-col gap-3">
              <Field label="Client ID" hint={t('common.optional')}>{(id) => <input id={id} autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />}</Field>
              <Field label="Client secret" hint={t('common.optional')}>{(id) => <input id={id} type="password" autoComplete="off" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />}</Field>
            </div>
          </details>
        )}
        {entry.type !== 'telegram' && (
          <ul className="list-disc pl-5 text-xs text-slate-500">
            {entry.requirements.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        )}
        {create.isError && <p role="alert" className="text-sm text-red-600">{errMsg(create.error)}</p>}
        {create.data?.status === 'error' && <p role="alert" className="text-sm text-red-600">{create.data.lastError}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={mode === 'oauth' && !entry.oauthReady}>
            {t('conn.add')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
