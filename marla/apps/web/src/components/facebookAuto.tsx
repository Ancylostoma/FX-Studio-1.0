import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Zap } from 'lucide-react';
import { AUTO_PLACES, type AutoPlace } from '@marla/shared';
import { api, errMsg } from '../lib/api.ts';
import { wakeExtension } from '../lib/extension.ts';
import { useI18n } from '../i18n/index.tsx';
import type { FacebookAuto } from '../lib/types.ts';
import { When } from './common.tsx';
import { useControl } from './mission.tsx';
import { Badge, Button, ErrorState, Field, Fold, Spinner } from './ui.tsx';

const PATH = 'facebook-auto';

/** The permission that is given once: with it, an order is enough for Juanita to open Facebook, read and publish. */
export function FacebookAutoCard() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['control', PATH], queryFn: () => api<FacebookAuto>(`/api/control/${PATH}`) });
  const act = useControl();
  const [changing, setChanging] = useState(false);
  const a = q.data;
  const send = (method: string, body?: object, path = PATH) =>
    act.mutate(
      { path, method, body },
      {
        onSuccess: () => {
          setChanging(false);
          wakeExtension();
        },
      },
    );
  return (
    // Once it is on there is nothing to do here: it folds, and says how much of the day it has used.
    <Fold
      open={Boolean(a && !a.on)}
      icon={<Zap className="h-5 w-5" />}
      title={t('auto.title')}
      hint={a?.on && t('auto.used', { used: a.usedToday, max: a.perDay })}
      badge={a && <Badge tone={a.on ? 'green' : 'slate'}>{t(a.on ? 'auto.on' : 'auto.off')}</Badge>}
    >
      {q.isLoading && <Spinner />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {a && (
        <div className="flex flex-col gap-3 text-sm">
          {a.on && !changing ? (
            <>
              <p>{t('auto.how')}</p>
              <p className="text-xs text-slate-500">
                {t('auto.used', { used: a.usedToday, max: a.perDay })} · {a.places.map((p) => t(`auto.place.${p}`)).join(', ')} · {t('auto.until')} <When date={a.expiresAt} relative={false} />
              </p>
              {a.places.includes('groups') && (
                <p className="text-xs text-slate-500">
                  {t('auto.groups', { n: a.groups })}{' '}
                  <button type="button" className="text-brand-600 underline" disabled={act.isPending} onClick={() => send('POST', {}, `${PATH}/groups`)}>
                    {t('auto.readGroups')}
                  </button>
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={act.isPending} onClick={() => setChanging(true)}>
                  {t('auto.change')}
                </Button>
                <Button size="sm" loading={act.isPending} onClick={() => send('DELETE')}>
                  {t('auto.turnOff')}
                </Button>
              </div>
            </>
          ) : (
            <AutoForm key={String(a.on)} a={a} pending={act.isPending} onSubmit={(body) => send('PUT', body)} onCancel={changing ? () => setChanging(false) : undefined} />
          )}
          {act.isError && (
            <p role="alert" className="text-red-600">
              {errMsg(act.error)}
            </p>
          )}
        </div>
      )}
    </Fold>
  );
}

function AutoForm({ a, pending, onSubmit, onCancel }: { a: FacebookAuto; pending: boolean; onSubmit: (body: { perDay: number; days: number; places: AutoPlace[] }) => void; onCancel?: () => void }) {
  const { t } = useI18n();
  const [perDay, setPerDay] = useState(a.perDay);
  const [days, setDays] = useState(30);
  const [places, setPlaces] = useState<AutoPlace[]>(a.places);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit({ perDay, days, places });
      }}
    >
      <p>{t('auto.what')}</p>
      <details open={a.on}>
        <summary className="cursor-pointer font-medium">
          {t('auto.limits')} <span className="font-normal text-slate-500">{t('auto.limitsNow', { n: perDay, days })}</span>
        </summary>
        <div className="mt-3 flex flex-col gap-3">
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
            <legend className="mb-1 font-medium">{t('auto.where')}</legend>
            {AUTO_PLACES.map((p) => (
              <label key={p} className="flex items-center gap-1.5">
                <input type="checkbox" checked={places.includes(p)} onChange={(e) => setPlaces(AUTO_PLACES.filter((x) => (x === p ? e.target.checked : places.includes(x))))} />
                {t(`auto.place.${p}`)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <Field label={t('auto.perDay')}>{(id) => <input id={id} type="number" required min={1} max={a.maxPerDay} className="w-24" value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} />}</Field>
            <Field label={t('auto.days')}>{(id) => <input id={id} type="number" required min={1} max={90} className="w-24" value={days} onChange={(e) => setDays(Number(e.target.value))} />}</Field>
          </div>
          <p className="text-xs text-slate-500">{t('auto.asks')}</p>
        </div>
      </details>
      <p className="text-xs text-amber-800 dark:text-amber-300">{t('auto.risk')}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" loading={pending} disabled={!places.length}>
          {t(a.on ? 'common.save' : 'auto.turnOn')}
        </Button>
        {onCancel && <Button onClick={onCancel}>{t('common.cancel')}</Button>}
      </div>
    </form>
  );
}
