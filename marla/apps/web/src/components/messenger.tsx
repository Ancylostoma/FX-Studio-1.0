import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle, Phone } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { FacebookAuto, WhatsappAccess } from '../lib/types.ts';
import { When } from './common.tsx';
import { AllowMessenger, AllowWhatsapp, useControl } from './mission.tsx';
import { Badge, Button, ErrorState, Field, Fold, Spinner } from './ui.tsx';

/** Reading the chats: a permission apart from «Facebook automático», off until the person turns it on. */
export function MessengerCard() {
  const { t } = useI18n();
  const q = useQuery({ queryKey: ['control', 'facebook-auto'], queryFn: () => api<FacebookAuto>('/api/control/facebook-auto') });
  const act = useControl();
  const until = q.data?.messagesUntil;
  return (
    <Fold icon={<MessageCircle className="h-5 w-5" />} title={t('msg.title')} badge={q.data && <Badge tone={until ? 'green' : 'slate'}>{t(until ? 'auto.on' : 'auto.off')}</Badge>}>
      {q.isLoading && <Spinner />}
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.data && !until && <AllowMessenger act={act} />}
      {until && (
        <div className="flex flex-col gap-3 text-sm">
          <p>{t('msg.how')}</p>
          <p className="text-xs text-slate-500">
            {t('msg.seen')} {t('msg.until')} <When date={until} relative={false} />
          </p>
          <Button size="sm" className="self-start" loading={act.isPending} onClick={() => act.mutate({ path: 'messenger', method: 'DELETE' })}>
            {t('msg.stop')}
          </Button>
        </div>
      )}
      {act.isError && (
        <p role="alert" className="text-sm text-red-600">
          {errMsg(act.error)}
        </p>
      )}
    </Fold>
  );
}

/** Their WhatsApp Web: whether she may enter, whether she may write, and how much a day. */
export function WhatsappCard({ w }: { w: WhatsappAccess }) {
  const { t } = useI18n();
  const act = useControl();
  const [perDay, setPerDay] = useState(w.perDay);
  return (
    <Fold icon={<Phone className="h-5 w-5" />} title={t('wa.title')} hint={w.writes && t('wa.used', { used: w.usedToday, max: w.perDay })} badge={<Badge tone={w.until ? 'green' : 'slate'}>{t(w.writes ? 'auto.on' : w.until ? 'mis.readOnly' : 'auto.off')}</Badge>}>
      {!w.until ? (
        <AllowWhatsapp act={act} />
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <p>{t(w.writes ? 'wa.howWrite' : 'wa.howRead')}</p>
          {w.statuses && <p>{t('wa.howStatus', { used: w.statusesToday, max: w.maxStatuses })}</p>}
          {!w.inChrome && <p className="text-amber-800 dark:text-amber-300">{t('wa.chrome')}</p>}
          <p className="text-xs text-slate-500">
            {t('wa.risk')} {t('msg.until')} <When date={w.until} relative={false} />
          </p>
          {w.writes ? (
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                act.mutate({ path: 'whatsapp', method: 'PUT', body: { write: true, statuses: w.statuses, perDay, days: 30 } });
              }}
            >
              <Field label={t('wa.perDay', { max: w.maxPerDay })}>{(id) => <input id={id} type="number" required min={1} max={w.maxPerDay} className="w-24" value={perDay} onChange={(e) => setPerDay(Number(e.target.value))} />}</Field>
              <Button type="submit" size="sm" disabled={act.isPending || perDay === w.perDay}>
                {t('wa.save')}
              </Button>
            </form>
          ) : (
            <AllowWhatsapp act={act} reads />
          )}
          {w.writes && !w.statuses && w.maxStatuses > 0 && (
            <div className="flex flex-col items-start gap-2">
              <p>{t('wa.noStatus')}</p>
              <Button variant="primary" size="sm" disabled={act.isPending} onClick={() => act.mutate({ path: 'whatsapp', method: 'PUT', body: { write: true, statuses: true, perDay: w.perDay, days: 30 } })}>
                {t('wa.allowStatus')}
              </Button>
            </div>
          )}
          <Button size="sm" className="self-start" disabled={act.isPending} onClick={() => act.mutate({ path: 'whatsapp', method: 'DELETE' })}>
            {t('msg.stop')}
          </Button>
        </div>
      )}
      {act.isError && (
        <p role="alert" className="text-sm text-red-600">
          {errMsg(act.error)}
        </p>
      )}
    </Fold>
  );
}
