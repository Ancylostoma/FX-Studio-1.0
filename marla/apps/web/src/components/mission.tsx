import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MISSION_OVER, type MissionStatus, type StepKind } from '@marla/shared';
import { AlertTriangle, Check, Circle, CircleDot, ExternalLink, Minus, X } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { wakeExtension } from '../lib/extension.ts';
import { useI18n, type MessageKey } from '../i18n/index.tsx';
import type { Approval, ControlOverview, FoundItem, Mission, MissionStep } from '../lib/types.ts';
import { ApprovalCard } from './approval.tsx';
import { Badge, Button, Card, Field, type Tone } from './ui.tsx';

const TONE: Partial<Record<MissionStatus, Tone>> = { completed: 'green', partially_completed: 'amber', failed: 'red', paused: 'violet', running: 'blue', verifying: 'blue', waiting_approval: 'amber', waiting_authorization: 'amber', waiting_browser: 'amber' };
export const isOver = (m: { status: MissionStatus }) => MISSION_OVER.includes(m.status);
const pending = (s: MissionStep) => !['completed', 'failed', 'skipped', 'cancelled'].includes(s.status);

export function MissionBadge({ status }: { status: MissionStatus }) {
  const { t } = useI18n();
  return <Badge tone={TONE[status] ?? 'slate'}>{t(`mis.${status}`)}</Badge>;
}

/** One thing done to a mission, with its error next to the buttons. */
export function useControl() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ path, body, method = 'POST' }: { path: string; body?: unknown; method?: string }) => api(`/api/control/${path}`, { method, body }),
    onSettled: () => {
      for (const key of ['control', 'approvals', 'schedules', 'automation', 'dashboard']) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
}

/** For how long, when the person lets Juanita read their chats. */
const MESSAGES_DAYS = 30;

/** Everything that the person should know before Juanita reads what other people wrote to them, and the button. */
export function AllowMessenger({ act }: { act: ReturnType<typeof useControl> }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p>{t('msg.what')}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-slate-600 dark:text-slate-300">
        <li className="text-amber-800 dark:text-amber-300">{t('msg.ai')}</li>
        <li>{t('msg.seen')}</li>
        <li>{t('msg.pin')}</li>
        <li>{t('msg.risk')}</li>
      </ul>
      <Button variant="primary" className="self-start" loading={act.isPending} onClick={() => act.mutate({ path: 'messenger', method: 'PUT', body: { days: MESSAGES_DAYS } }, { onSuccess: wakeExtension })}>
        {t('msg.allow', { days: MESSAGES_DAYS })}
      </Button>
    </div>
  );
}

/** The same for WhatsApp, where she may also write: what it can cost comes first. */
export function AllowWhatsapp({ act, reads }: { act: ReturnType<typeof useControl>; reads?: boolean }) {
  const { t } = useI18n();
  const allow = (write: boolean) => () => act.mutate({ path: 'whatsapp', method: 'PUT', body: { write, statuses: write, days: MESSAGES_DAYS } }, { onSuccess: wakeExtension });
  return (
    <div className="flex flex-col gap-2 text-sm">
      {!reads && (
        <>
          <p>{t('wa.what')}</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-xs text-slate-600 dark:text-slate-300">
            <li className="text-amber-800 dark:text-amber-300">{t('wa.risk')}</li>
            <li className="text-amber-800 dark:text-amber-300">{t('msg.ai')}</li>
            <li>{t('wa.seen')}</li>
            <li>{t('wa.never')}</li>
          </ul>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={act.isPending} onClick={allow(true)}>
          {t('wa.write', { days: MESSAGES_DAYS })}
        </Button>
        {!reads && (
          <Button disabled={act.isPending} onClick={allow(false)}>
            {t('mis.readOnly')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** In a mission that waits for it: the button for what is missing, and none when it is only Chrome's part. */
function WhatsappHere({ act }: { act: ReturnType<typeof useControl> }) {
  const q = useQuery({ queryKey: ['control'], queryFn: () => api<ControlOverview>('/api/control') });
  const w = q.data?.whatsapp;
  return w && !w.writes && (!w.until || w.inChrome) ? <AllowWhatsapp act={act} reads={Boolean(w.until)} /> : null;
}

function StepIcon({ s }: { s: MissionStep }) {
  const { t } = useI18n();
  const [Icon, tone] = s.status === 'completed' ? ([Check, 'text-emerald-600'] as const) : s.status === 'failed' ? ([X, 'text-red-600'] as const) : s.status === 'created' ? ([Circle, 'text-slate-400'] as const) : pending(s) ? ([CircleDot, 'text-brand-600'] as const) : ([Minus, 'text-slate-400'] as const);
  return <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${tone}`} aria-label={t(`mis.step.${s.status === 'completed' || s.status === 'failed' || s.status === 'created' ? s.status : pending(s) ? 'now' : 'skipped'}`)} />;
}

/** Through what the service offers for programs, without the browser. */
const OFFICIAL: StepKind[] = ['publish_page', 'publish_telegram'];

function Steps({ steps, skip, onSkip, full }: { steps: MissionStep[]; skip?: string[]; onSkip?: (ids: string[]) => void; full?: boolean }) {
  const { t } = useI18n();
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {steps.map((s) => {
        const text = (
          <span className="min-w-0 break-words">
            {s.title} <span className="text-xs text-slate-500">({s.input.site === 'web.whatsapp.com' ? t('mis.whatsapp') : OFFICIAL.includes(s.kind) ? t('mis.official') : s.kind === 'publish_facebook' ? t('mis.inFacebook') : !s.input.site && s.level !== 'manual' ? t('mis.inside') : `${s.input.site ? `${s.input.site}: ` : ''}${t(`mis.level.${s.level}` as MessageKey)}`})</span>
          </span>
        );
        return (
          <li key={s.id}>
            {onSkip ? (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={!skip!.includes(s.id)} onChange={(e) => onSkip(e.target.checked ? skip!.filter((x) => x !== s.id) : [...skip!, s.id])} />
                {text}
              </label>
            ) : (
              <div className="flex items-start gap-2">
                <StepIcon s={s} />
                {text}
              </div>
            )}
            {s.status === 'completed' && s.verified === false && <p className="ml-6 text-xs text-amber-800 dark:text-amber-300">{t('mis.unverified')}</p>}
            {s.error && <p className="ml-6 text-xs text-red-600">{s.error}</p>}
            {full && s.output?.text && (
              <details className="mt-1 ml-6 text-xs">
                <summary className="cursor-pointer text-slate-500">{t('mis.found')}</summary>
                <p className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap">{s.output.text}</p>
                <Items items={s.output.items} />
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Items({ items }: { items?: FoundItem[] | null }) {
  if (!items?.length) return null;
  return (
    <ul className="mt-2 flex max-h-80 flex-col gap-1 overflow-auto text-sm">
      {items.map((i, n) => (
        <li key={n} className="break-words">
          {i.url && /^https?:/i.test(i.url) ? (
            <a href={i.url} target="_blank" rel="noopener noreferrer" className="text-brand-600 underline">
              {i.title}
            </a>
          ) : (
            i.title
          )}{' '}
          {i.note && <span className="text-xs text-slate-500">{i.note}</span>}
        </li>
      ))}
    </ul>
  );
}

/** Something that only the person can do, usually on a site where Juanita keeps her hands off. */
function ByHand({ m, step, act }: { m: Mission; step: MissionStep; act: ReturnType<typeof useControl> }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const url = step.manual?.url ?? step.input.url;
  const wanted = step.manual ? step.manual.capture : step.input.capture;
  const tell = (done: boolean) => act.mutate({ path: `missions/${m.id}/steps/${step.id}`, body: { done, text: text.trim() || undefined } });
  return (
    <div className="flex flex-col gap-2 rounded-lg border-2 border-amber-400 p-3 dark:border-amber-600">
      <p className="text-sm">{m.waitDetail}</p>
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-sm break-all text-brand-600 underline">
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden /> {t('mis.openPage')}
        </a>
      )}
      {wanted && <Field label={t('mis.paste')} hint={t('mis.pasteHint')}>{(id) => <textarea id={id} rows={4} maxLength={20_000} value={text} onChange={(e) => setText(e.target.value)} />}</Field>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={act.isPending} onClick={() => tell(true)}>
          {t('mis.done')}
        </Button>
        <Button disabled={act.isPending} onClick={() => tell(false)}>
          {t('mis.skip')}
        </Button>
      </div>
    </div>
  );
}

/** "¿En cuál publico?": a button for each group. It can also be answered with words, in the chat. */
function Which({ m, step, act }: { m: Mission; step: MissionStep; act: ReturnType<typeof useControl> }) {
  const { t } = useI18n();
  const options = step.options!;
  const pick = (groups: string[]) => () => act.mutate({ path: `missions/${m.id}/steps/${step.id}/choose`, body: { groups } });
  return (
    <div className="flex flex-col gap-2 rounded-lg border-2 border-amber-400 p-3 dark:border-amber-600">
      <p className="text-sm">{m.waitDetail}:</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <Button key={o.id} disabled={act.isPending} onClick={pick([o.id])}>
            {o.name}
          </Button>
        ))}
        {/* A message goes to one chat: the one that they say. */}
        {step.kind === 'choose_group' && (
          <Button variant="primary" loading={act.isPending} onClick={pick(options.map((o) => o.id))}>
            {t('mis.inAll')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The plan, before anything is done: the person takes out what they do not want and says yes, or asks for another. */
function Plan({ m, act }: { m: Mission; act: ReturnType<typeof useControl> }) {
  const { t } = useI18n();
  const [skip, setSkip] = useState<string[]>([]);
  const [goal, setGoal] = useState(m.goal);
  return (
    <>
      {m.understanding && <p className="text-sm">{m.understanding}</p>}
      <Steps steps={m.steps} skip={skip} onSkip={setSkip} />
      <LeftOut m={m} />
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={act.isPending} disabled={skip.length === m.steps.length} onClick={() => act.mutate({ path: `missions/${m.id}/start`, body: { skip } })}>
          {t('mis.start')}
        </Button>
        <Button disabled={act.isPending} onClick={() => act.mutate({ path: `missions/${m.id}/cancel` })}>
          {t('common.cancel')}
        </Button>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer">{t('mis.change')}</summary>
        <div className="mt-2 flex flex-col gap-2">
          <Field label={t('mis.goal')}>{(id) => <textarea id={id} rows={3} maxLength={4000} value={goal} onChange={(e) => setGoal(e.target.value)} />}</Field>
          <Button disabled={act.isPending} onClick={() => act.mutate({ path: `missions/${m.id}/replan`, body: { goal } })}>
            {t('mis.replan')}
          </Button>
        </div>
      </details>
    </>
  );
}

/** What is not part of it, and why. Most missions start by themselves, so it is said while they work and at the end. */
const LeftOut = ({ m }: { m: Mission }) =>
  m.unsupported?.map((u) => (
    <p key={u.what} className="flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>
        <strong>{u.what}</strong> {u.why} {u.instead}
      </span>
    </p>
  ));

export function MissionCard({ m, approvals, full }: { m: Mission; approvals: Approval[]; full?: boolean }) {
  const { t } = useI18n();
  const act = useControl();
  const navigate = useNavigate();
  const go = (name: string, body?: unknown) => () => act.mutate({ path: `missions/${m.id}/${name}`, body });
  const step = m.steps.find(pending);
  const done = m.steps.filter((s) => s.status === 'completed').length;
  const over = isOver(m);
  const onMessenger = m.waitReason === 'site' && step?.input.messages === true;
  const onWhatsapp = m.waitReason === 'site' && step?.input.site === 'web.whatsapp.com';
  const onFacebook = m.waitReason === 'site' && !onMessenger && step?.input.site === 'facebook.com';
  const button = (label: MessageKey, name: string, opts: { body?: unknown; variant?: 'primary' } = {}): ReactNode => (
    <Button key={name} size="sm" variant={opts.variant} disabled={act.isPending} onClick={go(name, opts.body)}>
      {t(label)}
    </Button>
  );
  return (
    <section aria-label={m.title}>
      <Card title={full ? m.title : <Link to={`/control/${m.id}`} className="hover:underline">{m.title}</Link>} actions={<MissionBadge status={m.status} />}>
        <div className="flex flex-col gap-3">
          {m.waitReason === 'plan' ? (
            <Plan key={m.steps[0]?.id} m={m} act={act} />
          ) : (
            <>
              {m.approvedAt && !over && m.steps.length > 0 && <progress className="bar" max={m.steps.length} value={done} aria-label={t('mis.progress', { done, all: m.steps.length })} />}
              <Steps steps={m.steps} full={full} />
              {m.waitReason === 'manual' && step ? <ByHand key={step.id} m={m} step={step} act={act} /> : m.waitReason === 'choose' && step?.options ? <Which m={m} step={step} act={act} /> : m.waitDetail && !over && <p className="text-sm text-slate-600 dark:text-slate-300">{onFacebook ? t('mis.facebook') : m.waitDetail}</p>}
              {/* On Facebook there is one permission for everything, so that nobody is asked again at the next step. */}
              {onFacebook && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => void navigate('/publications')}>
                    {t('mis.auto')}
                  </Button>
                  <Button loading={act.isPending} onClick={() => act.mutate({ path: 'sites', body: { site: 'facebook.com', level: 'read' } })}>
                    {t('mis.readOnly')}
                  </Button>
                </div>
              )}
              {onMessenger && <AllowMessenger act={act} />}
              {onWhatsapp && <WhatsappHere act={act} />}
              {m.waitReason === 'site' && step?.input.site && !onFacebook && !onMessenger && !onWhatsapp && (
                <>
                  <Button variant="primary" className="self-start" loading={act.isPending} onClick={() => act.mutate({ path: 'sites', body: { site: step.input.site, level: step.level } })}>
                    {t('mis.allow', { site: step.input.site, level: t(`mis.level.${step.level}` as MessageKey) })}
                  </Button>
                  <p className="text-xs text-slate-500">{t('mis.allowChrome')}</p>
                </>
              )}
              {approvals.map((a) => (
                <ApprovalCard key={a.id} a={a} facts />
              ))}
              {m.error && <p className={`text-sm ${m.status === 'failed' ? 'text-red-600' : 'text-amber-800 dark:text-amber-300'}`}>{m.error}</p>}
              {m.result && <p className="text-sm whitespace-pre-wrap">{m.result}</p>}
              <Items items={m.items} />
              <LeftOut m={m} />
              <div className="flex flex-wrap gap-2">
                {m.status === 'paused' && m.waitReason !== 'stopped' && button('mis.resume', 'resume', { variant: 'primary' })}
                {!over && m.status !== 'paused' && button('mis.pause', 'pause')}
                {!over && button('common.cancel', 'cancel')}
                {(m.status === 'failed' || m.status === 'partially_completed') && button('mis.retry', 'retry')}
                {full && m.status === 'completed' && button('mis.daily', 'repeat', { body: { intervalMinutes: 1440 } })}
              </div>
            </>
          )}
          {act.isError && <p role="alert" className="text-sm text-red-600">{errMsg(act.error)}</p>}
          {m.cost.requests > 0 && <p className="text-xs text-slate-500">{t('mis.cost', { n: m.cost.requests, usd: m.cost.usd.toFixed(4) })}</p>}
        </div>
      </Card>
    </section>
  );
}
