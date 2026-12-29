import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Search, Send, Trash2, X } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { Connector, TelegramAccess, TelegramChat } from '../lib/types.ts';
import { When } from './common.tsx';
import { useControl } from './mission.tsx';
import { Badge, Button, Field, Fold } from './ui.tsx';

/** For how long, when the person lets Juanita publish without asking. */
const DAYS = 30;

/** How to get a bot, one thing after another. The last two are done when it is already connected. */
export function BotSteps({ connected }: { connected?: boolean }) {
  const { t } = useI18n();
  const steps = connected ? (['tg.step4', 'tg.step5'] as const) : (['tg.step1', 'tg.step2', 'tg.step3'] as const);
  return (
    <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
      {steps.map((s) => (
        <li key={s}>{t(s)}</li>
      ))}
    </ol>
  );
}

/** Where the bot was put: whether it may write there, looking for more, and taking one out of Juanita. */
export function TelegramChats({ c }: { c: Connector }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { bot, chats = [] } = c.config as { bot?: { username?: string }; chats?: TelegramChat[] };
  const [name, setName] = useState('');
  const act = useMutation({
    mutationFn: ({ path, method = 'POST', body }: { path: string; method?: string; body?: object }) => api<Connector>(`/api/connectors/${c.id}/telegram/${path}`, { method, body }),
    onSuccess: (_d, { body }) => {
      if (body) setName('');
      for (const key of ['connectors', 'destinations', 'control']) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  const looked = act.isSuccess && act.variables.path === 'find';
  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-slate-200 pt-3 text-sm dark:border-slate-800">
      <h4 className="font-medium">
        {t('tg.chats')} {bot?.username && <span className="font-normal text-slate-500">@{bot.username}</span>}
      </h4>
      {chats.length > 0 && (
        <ul className="flex flex-col gap-1">
          {chats.map((x) => (
            <li key={x.id} className="flex items-center gap-2">
              {x.can ? <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <X className="h-4 w-4 shrink-0 text-red-600" aria-hidden />}
              <span className="min-w-0 flex-1 break-words">
                {x.title} <span className="text-xs text-slate-500">{x.username ? `@${x.username}` : t(x.kind === 'channel' ? 'tg.private' : 'tg.group')}</span>
                {!x.can && <span className="block text-xs text-red-600">{t('tg.cannot')}</span>}
              </span>
              <Button size="sm" variant="ghost" aria-label={t('tg.forget', { name: x.title })} title={t('tg.forget', { name: x.title })} disabled={act.isPending} onClick={() => act.mutate({ path: `chats/${x.id}`, method: 'DELETE' })} icon={<Trash2 className="h-3.5 w-3.5" />} />
            </li>
          ))}
        </ul>
      )}
      {!chats.some((x) => x.can) && <BotSteps connected />}
      <Button variant={chats.length ? 'secondary' : 'primary'} size="sm" className="self-start" loading={act.isPending && act.variables.path === 'find'} disabled={act.isPending} onClick={() => act.mutate({ path: 'find' })} icon={<Search className="h-3.5 w-3.5" />}>
        {t('tg.find')}
      </Button>
      {looked && !chats.length && <p className="text-amber-800 dark:text-amber-300">{t('tg.none')}</p>}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ path: 'chats', body: { name } });
        }}
      >
        <Field label={t('tg.byName')}>{(id) => <input id={id} required maxLength={120} placeholder="@micanal" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Button type="submit" size="sm" disabled={act.isPending || !name.trim()}>
          {t('tg.add')}
        </Button>
      </form>
      {act.isError && (
        <p role="alert" className="text-red-600">
          {errMsg(act.error)}
        </p>
      )}
    </div>
  );
}

/** Whether what they order goes out by itself, or waits each time. */
export function TelegramRule({ a }: { a: TelegramAccess }) {
  const { t } = useI18n();
  const act = useControl();
  const [perDay, setPerDay] = useState(a.perDay);
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>{t(a.on ? 'tg.how' : 'tg.what')}</p>
      {!a.chats && (
        <p className="text-amber-800 dark:text-amber-300">
          {t('tg.noBot')}{' '}
          <Link to="/connectors" className="underline">
            {t('pub.fixPage')}
          </Link>
        </p>
      )}
      {a.on && (
        <p className="text-xs text-slate-500">
          {t('auto.used', { used: a.usedToday, max: a.perDay })} · {t('msg.until')} <When date={a.expiresAt} relative={false} />
        </p>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ path: 'telegram', method: 'PUT', body: { perDay, days: DAYS } });
        }}
      >
        <Field label={t('auto.perDay')}>{(id) => <input id={id} type="number" required min={1} max={a.maxPerDay} className="w-24" value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} />}</Field>
        <Button type="submit" size="sm" variant={a.on ? 'secondary' : 'primary'} disabled={act.isPending || (a.on && perDay === a.perDay)}>
          {a.on ? t('wa.save') : t('tg.allow', { days: DAYS })}
        </Button>
        {a.on && (
          <Button size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: 'telegram', method: 'DELETE' })}>
            {t('msg.stop')}
          </Button>
        )}
      </form>
      {act.isError && (
        <p role="alert" className="text-red-600">
          {errMsg(act.error)}
        </p>
      )}
    </div>
  );
}

/** The same, with the rest of the permissions. */
export function TelegramCard({ a }: { a: TelegramAccess }) {
  const { t } = useI18n();
  return (
    <Fold icon={<Send className="h-5 w-5" />} title="Telegram" hint={a.on && t('auto.used', { used: a.usedToday, max: a.perDay })} badge={<Badge tone={a.on ? 'green' : 'slate'}>{t(a.on ? 'auto.on' : 'auto.off')}</Badge>}>
      <TelegramRule key={a.perDay} a={a} />
    </Fold>
  );
}
