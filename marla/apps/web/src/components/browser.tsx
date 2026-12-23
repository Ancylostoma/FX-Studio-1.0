import { useMutation } from '@tanstack/react-query';
import { KeyRound, Plug } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { connectExtension, EXTENSION_HOME, extensionIsOld, hasExtension } from '../lib/extension.ts';
import { useI18n } from '../i18n/index.tsx';
import { Button } from './ui.tsx';

const newCode = async () => (await api<{ code: string }>('/api/extension/code', { method: 'POST' })).code;

/** Why there is no button to connect, and what to do about it. */
function NotSeen() {
  const { t } = useI18n();
  const elsewhere = window.location.origin !== EXTENSION_HOME;
  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium text-amber-800 dark:text-amber-300">{t(elsewhere ? 'fb.extElsewhere' : 'fb.extNotSeen', { here: window.location.host })}</p>
      {elsewhere && (
        <a className="font-medium text-indigo-700 underline dark:text-indigo-300" href={`${EXTENSION_HOME}/#/control`}>
          {t('fb.extGoHome')}
        </a>
      )}
      <p className="font-medium">{t('fb.extInstall')}</p>
      <ol className="list-decimal space-y-1 pl-5 text-slate-600 dark:text-slate-400">
        {(['fb.extStep1', 'fb.extStep2', 'fb.extStep3', 'fb.extStep4'] as const).map((k) => (
          <li key={k}>{t(k)}</li>
        ))}
      </ol>
      <Button size="sm" className="self-start" onClick={() => window.location.reload()}>
        {t('fb.extReload')}
      </Button>
    </div>
  );
}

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
        <NotSeen />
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
