import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Circle, Pencil, RefreshCw, XCircle } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import { Badge, Button, Card, ErrorState, Field, Modal, Notice, PageHeader, Spinner, Toggle } from '../components/ui.tsx';
import { When } from '../components/common.tsx';

const STRATEGIES = ['balanced', 'economy', 'local_first', 'fixed'] as const;
type Strategy = (typeof STRATEGIES)[number];

interface Step {
  provider: string;
  model: string;
  paid: boolean;
}
interface AiStatus {
  month: string;
  budget: { monthly: number; warn: number; critical: number; stop: number; spent: number; reserved: number; available: number; blockedReason: string | null; blockedAt: string | null };
  estimate: { perConversation: number; remaining: number; basedOn: number } | null;
  strategy: Strategy;
  routes: { light: Step[]; standard: Step[] };
  byModel: { provider: string; model: string; requests: number; cost: number; inputTokens: number; cachedTokens: number; outputTokens: number }[];
  byPurpose: { purpose: string; requests: number; cost: number }[];
  history: { month: string; requests: number; cost: number }[];
  providers: { id: string; kind: string; label: string; model: string; lastTestAt: string | null; lastTestOk: boolean | null; lastTestError: string | null }[];
  ollama: { configured: boolean; online: boolean };
  prices: { version: string; source: string };
}
interface SystemStatus {
  latest: { at: string; cpuPercent: number; memoryUsedMb: number; memoryTotalMb: number; diskPercent: number; dbConnections: number } | null;
  worker: { expected: boolean; ok: boolean; at: string | null };
  backup: { ok: boolean; offsite?: boolean; error?: string; at: string } | null;
  restoreTest: { ok: boolean; error?: string; at: string } | null;
  jobs: { failed24h: number; waitingBudget: number };
}

function useUsd() {
  const { locale } = useI18n();
  // Haiku costs fractions of a cent: two decimals would show everything as zero.
  return (n: number) => `${n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.1 ? 4 : 2 })} USD`;
}

export default function AiPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const ai = useQuery({ queryKey: ['ai'], queryFn: () => api<AiStatus>('/api/ai'), refetchInterval: 60_000 });
  const refresh = () => void qc.invalidateQueries({ queryKey: ['ai'] });
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('nav.ai')} subtitle={t('ai.subtitle')} />
      {ai.isLoading && <Spinner />}
      {ai.isError && <ErrorState error={ai.error} onRetry={() => void ai.refetch()} />}
      {ai.data && (
        <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
          <Budget ai={ai.data} onChange={refresh} />
          <Routing ai={ai.data} onChange={refresh} />
          <Usage ai={ai.data} />
          <div className="flex flex-col gap-4">
            <Connections ai={ai.data} />
            <Server />
          </div>
        </div>
      )}
    </div>
  );
}

function Budget({ ai, onChange }: { ai: AiStatus; onChange: () => void }) {
  const { t, locale } = useI18n();
  const usd = useUsd();
  const [editing, setEditing] = useState(false);
  const { budget: b } = ai;
  const unblock = useMutation({ mutationFn: () => api('/api/ai/unblock', { method: 'POST' }), onSuccess: onChange });
  const level = b.available <= 0 ? 'stop' : b.spent >= b.critical ? 'critical' : b.spent >= b.warn ? 'warn' : 'ok';
  const month = new Date(`${ai.month}-15T12:00:00Z`).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  return (
    <Card
      title={t('ai.budget')}
      actions={
        <Button size="sm" onClick={() => setEditing(true)} icon={<Pencil className="h-3.5 w-3.5" />}>
          {t('ai.changeLimits')}
        </Button>
      }
    >
      <p className="text-sm text-slate-500">{t('ai.spentIn', { month })}</p>
      <p className="mt-1">
        <span className="text-3xl font-semibold">{usd(b.spent)}</span> <span className="text-slate-500">{t('ai.of', { total: usd(b.monthly) })}</span>
      </p>
      <Meter budget={b} level={level} />
      {level !== 'ok' && (
        <p className="mt-3 flex items-center gap-2 text-sm font-medium">
          <AlertTriangle className={`h-4 w-4 shrink-0 ${level === 'warn' ? 'text-amber-500' : 'text-red-600'}`} aria-hidden /> {t(`ai.level.${level}`)}
        </p>
      )}
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <Figure label={t('ai.available')}>{usd(b.available)}</Figure>
        <Figure label={t('ai.reserved')}>{usd(b.reserved)}</Figure>
        <Figure label={t('ai.remaining')}>{ai.estimate ? `≈ ${ai.estimate.remaining.toLocaleString(locale)}` : t('ai.noEstimate')}</Figure>
      </dl>
      {ai.estimate && <p className="mt-2 text-xs text-slate-500">{t('ai.estimateHint', { cost: usd(ai.estimate.perConversation), n: ai.estimate.basedOn })}</p>}
      {b.blockedReason && (
        <div className="mt-4">
          <Notice tone="red" icon={<AlertTriangle className="h-4 w-4" />}>
            <p>{b.blockedReason}</p>
            <Button size="sm" className="mt-2" loading={unblock.isPending} onClick={() => unblock.mutate()} icon={<RefreshCw className="h-3.5 w-3.5" />}>
              {t('ai.tryAgain')}
            </Button>
          </Notice>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-500">{t('ai.ownCount')}</p>
      {editing && (
        <LimitsModal
          budget={b}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            onChange();
          }}
        />
      )}
    </Card>
  );
}

const FILL = { ok: 'bg-brand-600 dark:bg-brand-500', warn: 'bg-amber-500', critical: 'bg-red-600', stop: 'bg-red-600' };
const TRACK = { ok: 'bg-brand-100 dark:bg-brand-600/25', warn: 'bg-amber-100 dark:bg-amber-500/20', critical: 'bg-red-100 dark:bg-red-600/20', stop: 'bg-red-100 dark:bg-red-600/20' };

/** Spent and reserved money against the month's budget, with a mark at each limit. */
function Meter({ budget: b, level }: { budget: AiStatus['budget']; level: keyof typeof FILL }) {
  const { t } = useI18n();
  const usd = useUsd();
  const pct = (n: number) => `${b.monthly ? Math.min(100, (n / b.monthly) * 100) : 0}%`;
  const marks = [
    { at: b.warn, label: t('ai.warn') },
    { at: b.critical, label: t('ai.critical') },
    { at: b.stop, label: t('ai.stop') },
  ];
  return (
    <div className="mt-3">
      <div
        role="meter"
        aria-label={t('ai.budget')}
        aria-valuemin={0}
        aria-valuemax={b.monthly}
        aria-valuenow={b.spent}
        aria-valuetext={`${usd(b.spent)} ${t('ai.of', { total: usd(b.monthly) })}`}
        className={`relative flex h-3 gap-0.5 overflow-hidden rounded ${TRACK[level]}`}
      >
        <div className={`rounded-r ${FILL[level]}`} style={{ width: pct(b.spent) }} title={`${t('ai.spent')}: ${usd(b.spent)}`} />
        {b.reserved > 0 && <div className={`rounded-r opacity-50 ${FILL[level]}`} style={{ width: pct(b.reserved) }} title={`${t('ai.reserved')}: ${usd(b.reserved)}`} />}
        {marks.map((m) => (
          <span key={m.label} className="absolute inset-y-0 w-0.5 bg-slate-500 dark:bg-slate-300" style={{ left: pct(m.at) }} title={`${m.label}: ${usd(m.at)}`} />
        ))}
      </div>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-slate-500">
        {marks.map((m) => (
          <li key={m.label}>
            {m.label}: {usd(m.at)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

function LimitsModal({ budget, onClose, onSaved }: { budget: AiStatus['budget']; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const usd = useUsd();
  const [v, setV] = useState({ monthly: String(budget.monthly), warn: String(budget.warn), critical: String(budget.critical), stop: String(budget.stop) });
  const [sure, setSure] = useState(false);
  const n = { monthly: Number(v.monthly), warn: Number(v.warn), critical: Number(v.critical), stop: Number(v.stop) };
  const ordered = n.warn <= n.critical && n.critical <= n.stop && n.stop <= n.monthly;
  const save = useMutation({ mutationFn: () => api('/api/ai/budget', { method: 'PUT', body: { ...n, confirm: true } }), onSuccess: onSaved });
  const fields = [
    ['monthly', 'ai.monthly'],
    ['warn', 'ai.warn'],
    ['critical', 'ai.critical'],
    ['stop', 'ai.stop'],
  ] as const;
  return (
    <Modal open onClose={onClose} title={t('ai.changeLimits')}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          {fields.map(([key, label]) => (
            <Field key={key} label={`${t(label)} (USD)`}>
              {(id) => (
                <input
                  id={id}
                  type="number"
                  min={0}
                  max={1000}
                  step="0.01"
                  required
                  value={v[key]}
                  onChange={(e) => {
                    setV({ ...v, [key]: e.target.value });
                    setSure(false);
                  }}
                />
              )}
            </Field>
          ))}
        </div>
        {!ordered && (
          <p role="alert" className="text-sm text-red-600">
            {t('ai.wrongOrder')}
          </p>
        )}
        <p className="text-xs text-slate-500">{t('ai.consoleToo')}</p>
        <Toggle checked={sure} onChange={setSure} disabled={!ordered} label={t('ai.confirmLimits', { stop: usd(n.stop || 0) })} />
        {save.isError && (
          <p role="alert" className="text-sm text-red-600">
            {errMsg(save.error)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={!sure || !ordered} loading={save.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Routing({ ai, onChange }: { ai: AiStatus; onChange: () => void }) {
  const { t } = useI18n();
  const save = useMutation({ mutationFn: (strategy: Strategy) => api('/api/ai/strategy', { method: 'PUT', body: { strategy } }), onSuccess: onChange });
  const chosen = save.isPending ? save.variables : ai.strategy;
  return (
    <Card title={t('ai.routing')}>
      <fieldset className="flex flex-col gap-3">
        <legend className="sr-only">{t('ai.routing')}</legend>
        {STRATEGIES.map((s) => (
          <label key={s} className="flex cursor-pointer items-start gap-2">
            <input type="radio" name="strategy" className="mt-0.5 shrink-0" checked={chosen === s} onChange={() => save.mutate(s)} />
            <span>
              <span className="font-medium">{t(`ai.strategy.${s}`)}</span>
              <span className="block text-xs text-slate-500">{t(`ai.strategy.${s}Hint`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {save.isError && <p className="mt-2 text-sm text-red-600">{errMsg(save.error)}</p>}
      <dl className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
        <RouteList label={t('ai.forChat')} steps={ai.routes.standard} />
        <RouteList label={t('ai.forLight')} steps={ai.routes.light} />
      </dl>
    </Card>
  );
}

function RouteList({ label, steps }: { label: string; steps: Step[] }) {
  const { t } = useI18n();
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd>
        {steps.length === 0 && t('ai.noModel')}
        <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {steps.map((s, i) => (
            <li key={`${s.provider}-${s.model}`} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-slate-500">{t('ai.orElse')}</span>}
              <code className="text-xs">{s.model}</code>
              {!s.paid && <Badge tone="green">{t('ai.free')}</Badge>}
            </li>
          ))}
        </ol>
      </dd>
    </div>
  );
}

function Usage({ ai }: { ai: AiStatus }) {
  const { t, locale } = useI18n();
  const usd = useUsd();
  const n = (x: number) => x.toLocaleString(locale);
  return (
    <Card title={t('ai.usage')}>
      {ai.byModel.length === 0 ? (
        <p className="text-sm text-slate-500">{t('ai.noUsage')}</p>
      ) : (
        <div className="flex flex-col gap-5">
          <Table head={[t('ai.model'), t('ai.requests'), t('ai.tokensIn'), t('ai.tokensCached'), t('ai.tokensOut'), t('ai.cost')]} rows={ai.byModel.map((m) => [m.model, n(m.requests), n(m.inputTokens), n(m.cachedTokens), n(m.outputTokens), usd(m.cost)])} />
          <Table head={[t('ai.purpose'), t('ai.requests'), t('ai.cost')]} rows={ai.byPurpose.map((p) => [p.purpose, n(p.requests), usd(p.cost)])} />
        </div>
      )}
      {ai.history.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm">{t('ai.history')}</summary>
          <div className="mt-2">
            <Table head={[t('ai.month'), t('ai.requests'), t('ai.cost')]} rows={ai.history.map((h) => [h.month, n(h.requests), usd(h.cost)])} />
          </div>
        </details>
      )}
      <p className="mt-4 text-xs text-slate-500">
        {t('ai.prices', { version: ai.prices.version })}{' '}
        <a href={ai.prices.source} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline">
          {t('ai.priceSource')}
        </a>
      </p>
    </Card>
  );
}

/** First column text, the rest numbers. */
function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-700">
            {head.map((h, i) => (
              <th key={h} scope="col" className={`py-1.5 font-medium ${i ? 'pl-3 text-right' : 'text-left'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-b border-slate-100 last:border-0 dark:border-slate-800">
              {r.map((c, i) => (
                <td key={head[i]} className={`py-1.5 ${i ? 'pl-3 text-right whitespace-nowrap tabular-nums' : 'text-left'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function State({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  const Icon = ok === null ? Circle : ok ? CheckCircle2 : XCircle;
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${ok === null ? 'text-slate-400' : ok ? 'text-emerald-600' : 'text-red-600'}`} aria-hidden />
      <div className="min-w-0">{children}</div>
    </li>
  );
}

function Connections({ ai }: { ai: AiStatus }) {
  const { t } = useI18n();
  return (
    <Card
      title={t('ai.connections')}
      actions={
        <Link to="/settings#providers" className="text-sm text-brand-600 hover:underline">
          {t('ai.manage')}
        </Link>
      }
    >
      <ul className="flex flex-col gap-3">
        {!ai.providers.some((p) => p.kind === 'anthropic') && <State ok={null}>{t('ai.noClaude')}</State>}
        {ai.providers.map((p) => {
          // Ollama is asked every time; paid services only when the person presses "Probar", because asking costs money.
          const ok = p.kind === 'ollama' ? ai.ollama.online : p.lastTestOk;
          return (
            <State key={p.id} ok={ok}>
              <span className="font-medium">{p.label}</span>{' '}
              <span className="text-slate-500">
                {p.kind === 'ollama' ? t(ok ? 'ai.localOn' : 'ai.localOff') : t(ok === null ? 'ai.notTested' : ok ? 'ai.testedOk' : 'ai.testedBad')} {p.kind !== 'ollama' && p.lastTestAt && <When date={p.lastTestAt} />}
              </span>
              {ok === false && p.kind !== 'ollama' && p.lastTestError && <p className="text-xs break-words text-red-600">{p.lastTestError}</p>}
            </State>
          );
        })}
      </ul>
    </Card>
  );
}

function Server() {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['system'], queryFn: () => api<SystemStatus>('/api/system'), refetchInterval: 60_000 });
  const s = q.data;
  const gb = (mb: number) => (mb / 1024).toLocaleString(locale, { maximumFractionDigits: 1 });
  return (
    <Card title={t('sys.title')}>
      {q.isLoading && <Spinner />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {s && (
        <>
          <ul className="flex flex-col gap-3">
            {s.worker.expected && <State ok={s.worker.ok}>{t(s.worker.ok ? 'sys.workerOk' : 'sys.workerBad')}</State>}
            <State ok={s.backup ? s.backup.ok : null}>
              {!s.backup && t('sys.noBackup')}
              {s.backup && (
                <>
                  {t(!s.backup.ok ? 'sys.backupBad' : s.backup.offsite ? 'sys.backupOk' : 'sys.backupLocal')} <When date={s.backup.at} />
                  {s.backup.error && <p className="text-xs text-red-600">{s.backup.error}</p>}
                </>
              )}
            </State>
            {s.restoreTest && (
              <State ok={s.restoreTest.ok}>
                {t(s.restoreTest.ok ? 'sys.restoreOk' : 'sys.restoreBad')} <When date={s.restoreTest.at} />
              </State>
            )}
            {s.jobs.failed24h > 0 && <State ok={false}>{t('sys.failedJobs', { n: s.jobs.failed24h })}</State>}
            {s.jobs.waitingBudget > 0 && <State ok={null}>{t('sys.waitingJobs', { n: s.jobs.waitingBudget })}</State>}
          </ul>
          {s.latest && (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Figure label={t('sys.cpu')}>{s.latest.cpuPercent} %</Figure>
              <Figure label={t('sys.memory')}>
                {gb(s.latest.memoryUsedMb)} / {gb(s.latest.memoryTotalMb)} GB
              </Figure>
              <Figure label={t('sys.disk')}>{s.latest.diskPercent} %</Figure>
              <Figure label={t('sys.db')}>{s.latest.dbConnections}</Figure>
            </dl>
          )}
        </>
      )}
    </Card>
  );
}

