import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { api, errMsg } from '../lib/api.ts';
import { useI18n } from '../i18n/index.tsx';
import type { DocumentItem, Draft } from '../lib/types.ts';
import { Button, Card, EmptyState, ErrorState, Field, Markdown, Notice, PageHeader, Spinner, Tabs } from '../components/ui.tsx';
import { When } from '../components/common.tsx';
import { DraftEditor } from './FacebookPage.tsx';

export default function DocumentsPage() {
  const { t } = useI18n();
  const [tab, setTab] = useState<'documents' | 'drafts'>('documents');
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={t('nav.documents')} />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'documents', label: t('docs.documents') },
          { value: 'drafts', label: t('docs.drafts') },
        ]}
      />
      {tab === 'documents' ? <Documents /> : <Drafts />}
    </div>
  );
}

function Documents() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const docs = useQuery({ queryKey: ['documents'], queryFn: () => api<DocumentItem[]>('/api/documents') });
  const [file, setFile] = useState<File | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('file', file!);
      return api<{ id: string; chars: number }>('/api/documents', { form });
    },
    onSuccess: (r) => {
      setFile(null);
      setOpen(r.id);
      void qc.invalidateQueries({ queryKey: ['documents'] });
    },
  });
  const summarize = useMutation({
    mutationFn: (id: string) => api<{ summary: string }>(`/api/documents/${id}/summarize`, { body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['documents'] }),
  });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/documents/${id}`, { method: 'DELETE' }), onSuccess: () => void qc.invalidateQueries({ queryKey: ['documents'] }) });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <Field label={t('docs.upload')} hint={t('docs.uploadHint')}>
              {(id) => <input id={id} type="file" accept=".pdf,.txt,.md,.csv,.json,.html,.htm,.xml" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full" />}
            </Field>
          </div>
          <Button variant="primary" disabled={!file} loading={upload.isPending} onClick={() => upload.mutate()} icon={<Upload className="h-4 w-4" />}>
            {t('docs.upload')}
          </Button>
        </div>
        {upload.isError && <p className="mt-2 text-sm text-red-600">{errMsg(upload.error)}</p>}
        {upload.isSuccess && <p className="mt-2 text-sm text-emerald-700">✓ {t('docs.chars', { n: upload.data.chars })}</p>}
      </Card>
      {docs.isLoading && <Spinner />}
      {docs.isError && <ErrorState error={docs.error} onRetry={() => void docs.refetch()} />}
      {docs.data?.length === 0 && <EmptyState icon={<FileText className="h-6 w-6" />}>{t('common.none')}</EmptyState>}
      <ul className="flex flex-col gap-2">
        {docs.data?.map((d) => (
          <li key={d.id}>
            <Card>
              <div className="flex flex-wrap items-center gap-2">
                <FileText className="h-4 w-4 text-brand-600" aria-hidden />
                <button type="button" className="min-w-0 flex-1 truncate text-left font-medium hover:underline" onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id}>
                  {d.name}
                </button>
                <span className="text-xs text-slate-500">
                  {(d.size / 1024).toFixed(0)} KB · <When date={d.createdAt} />
                </span>
                <Button size="sm" loading={summarize.isPending && summarize.variables === d.id} onClick={() => summarize.mutate(d.id)} icon={<Sparkles className="h-3.5 w-3.5" />}>
                  {t('docs.summarize')}
                </Button>
                <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && del.mutate(d.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
              </div>
              {summarize.isError && summarize.variables === d.id && <p className="mt-2 text-sm text-red-600">{errMsg(summarize.error)}</p>}
              {(open === d.id || d.summary) && (
                <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  {d.summary ? (
                    <>
                      <h4 className="mb-1 text-sm font-semibold">{t('docs.summary')}</h4>
                      <Markdown text={d.summary} />
                    </>
                  ) : (
                    <DocPreview id={d.id} />
                  )}
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DocPreview({ id }: { id: string }) {
  const doc = useQuery({ queryKey: ['document', id], queryFn: () => api<DocumentItem>(`/api/documents/${id}`) });
  if (doc.isLoading) return <Spinner />;
  if (doc.isError) return <ErrorState error={doc.error} />;
  return <pre className="max-h-64 overflow-auto text-xs whitespace-pre-wrap text-slate-600 dark:text-slate-400">{doc.data?.text?.slice(0, 5000)}</pre>;
}

const IMPROVE = ['grammar', 'clarity', 'shorter', 'friendlier', 'formal'] as const;
const IMPROVE_LABEL: Record<(typeof IMPROVE)[number], [string, string]> = {
  grammar: ['Ortografía', 'Grammar'],
  clarity: ['Claridad', 'Clarity'],
  shorter: ['Más breve', 'Shorter'],
  friendlier: ['Más cercano', 'Friendlier'],
  formal: ['Más formal', 'More formal'],
};

function Drafts() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const drafts = useQuery({ queryKey: ['drafts'], queryFn: () => api<Draft[]>('/api/drafts') });
  const [suggestion, setSuggestion] = useState<{ id: string; text: string } | null>(null);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['drafts'] });
  const create = useMutation({ mutationFn: () => api('/api/drafts', { body: { kind: 'note', title: t('docs.drafts'), content: '…' } }), onSuccess: invalidate });
  const save = useMutation({ mutationFn: ({ id, content }: { id: string; content: string }) => api(`/api/drafts/${id}`, { method: 'PATCH', body: { content } }), onSuccess: invalidate });
  const del = useMutation({ mutationFn: (id: string) => api(`/api/drafts/${id}`, { method: 'DELETE' }), onSuccess: invalidate });
  const improve = useMutation({
    mutationFn: ({ id, instruction }: { id: string; instruction: string }) => api<{ suggestion: string }>(`/api/drafts/${id}/improve`, { body: { instruction } }),
    onSuccess: (r, v) => setSuggestion({ id: v.id, text: r.suggestion }),
  });

  return (
    <div className="flex flex-col gap-3">
      <div>
        <Button onClick={() => create.mutate()} loading={create.isPending} icon={<Plus className="h-4 w-4" />}>
          {t('common.create')}
        </Button>
      </div>
      {drafts.isLoading && <Spinner />}
      {drafts.isError && <ErrorState error={drafts.error} onRetry={() => void drafts.refetch()} />}
      {drafts.data?.length === 0 && <EmptyState>{t('common.none')}</EmptyState>}
      {improve.isError && <ErrorState error={improve.error} />}
      {drafts.data?.map((d) => (
        <div key={`${d.id}-${d.updatedAt}`}>
          <DraftEditor
            draft={d}
            saving={save.isPending && save.variables?.id === d.id}
            onSave={(content) => save.mutate({ id: d.id, content })}
            extra={
              <>
                <select
                  aria-label={t('docs.improve')}
                  className="py-1 text-xs"
                  value=""
                  disabled={d.status === 'pending_approval' || improve.isPending}
                  onChange={(e) => e.target.value && improve.mutate({ id: d.id, instruction: e.target.value })}
                >
                  <option value="">{t('docs.improve')}…</option>
                  {IMPROVE.map((k) => (
                    <option key={k} value={k}>
                      {IMPROVE_LABEL[k][locale === 'en' ? 1 : 0]}
                    </option>
                  ))}
                </select>
                {improve.isPending && improve.variables?.id === d.id && <Spinner />}
                <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={() => window.confirm(t('common.confirm')) && del.mutate(d.id)} icon={<Trash2 className="h-3.5 w-3.5" />} />
              </>
            }
          />
          {suggestion?.id === d.id && (
            <div className="mt-2">
              <Notice tone="blue" icon={<Sparkles className="h-4 w-4" />}>
                <div className="font-medium">{t('docs.suggestion')}</div>
                <p className="mt-1 whitespace-pre-wrap">{suggestion.text}</p>
                <div className="mt-2 flex gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      save.mutate({ id: d.id, content: suggestion.text });
                      setSuggestion(null);
                    }}
                  >
                    {t('docs.useSuggestion')}
                  </Button>
                  <Button size="sm" onClick={() => setSuggestion(null)}>
                    {t('common.cancel')}
                  </Button>
                </div>
              </Notice>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
