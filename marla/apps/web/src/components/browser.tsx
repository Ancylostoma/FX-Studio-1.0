import { useMutation } from '@tanstack/react-query';
import { KeyRound, Plug } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { connectExtension, extensionIsOld, hasExtension } from '../lib/extension.ts';
import { useI18n } from '../i18n/index.tsx';
import { Button } from './ui.tsx';

const newCode = async () => (await api<{ code: string }>('/api/extension/code', { method: 'POST' })).code;

/** Connects the browser that is open here, or shows a code to type in another one. */
export function ConnectBrowser() {
  const { t } = useI18n();
  const connect = useMutation({
    mutationFn: async () => {
      const r = await connectExtension(await newCode());
      if (!r.ok) throw new Error(r.error ?? t('fb.extOld'));
    },
  });
  const code = useMutation({ mutationFn: newCode });
  return (
    <div className="flex flex-col gap-3 text-sm">
      {!hasExtension() ? (
        <details>
          <summary className="cursor-pointer font-medium">{t('fb.extInstall')}</summary>
          <p className="mt-1 text-slate-600 dark:text-slate-400">{t('ads.extensionHow')}</p>
        </details>
      ) : extensionIsOld() ? (
        <p className="text-amber-800 dark:text-amber-300">{t('fb.extUpdate')}</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" loading={connect.isPending} onClick={() => connect.mutate()} icon={<Plug className="h-4 w-4" />}>
            {t('fb.extConnect')}
          </Button>
          <p role="status" className={connect.isError ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}>
            {connect.isError ? errMsg(connect.error) : connect.isSuccess ? t('fb.extDone') : ''}
          </p>
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-slate-500">{t('ctl.code')}</summary>
        <p className="my-2 text-slate-600 dark:text-slate-400">{t('ctl.codeHow')}</p>
        <Button size="sm" loading={code.isPending} onClick={() => code.mutate()} icon={<KeyRound className="h-4 w-4" />}>
          {t('ctl.codeGet')}
        </Button>
        <p role="status" className="mt-2">
          {code.isError && <span className="text-red-600">{errMsg(code.error)}</span>}
          {code.data && (
            <>
              <code className="text-lg font-bold tracking-widest">{code.data}</code> <span className="text-xs text-slate-500">{t('ctl.codeLasts')}</span>
            </>
          )}
        </p>
      </details>
    </div>
  );
}
