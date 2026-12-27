import { useQuery } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { FacebookAuto } from '../lib/types.ts';
import { When } from './common.tsx';
import { AllowMessenger, useControl } from './mission.tsx';
import { Badge, Button, ErrorState, Fold, Spinner } from './ui.tsx';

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
