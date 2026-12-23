import { useState } from 'react';
import { CONTENT_CATEGORIES, MAX_PHOTOS, type ContentCategory } from '@marla/shared';
import { useI18n } from '../i18n/index.tsx';
import { Button, Field } from './ui.tsx';

export interface Limits {
  maxCount: number;
  perDay: number;
  days: number;
  conditions: { contains?: string; category?: ContentCategory; maxPhotos?: number; fromHour?: number; toHour?: number };
}

/** Approval given in advance: how many, until when, and of what. For publications, also which kind, how many photos and at what hours. */
export function LimitsForm({ publication, disabled, onSubmit }: { publication?: { category: ContentCategory | null; photos: number }; disabled?: boolean; onSubmit: (l: Limits) => void }) {
  const { t } = useI18n();
  const [n, setN] = useState({ maxCount: 5, perDay: 1, days: 7, maxPhotos: publication?.photos ?? 0, fromHour: 0, toHour: 24 });
  const [contains, setContains] = useState('');
  const [category, setCategory] = useState<ContentCategory | ''>(publication?.category ?? '');
  const number = (key: keyof typeof n, min: number, max: number, label: string) => (
    <Field label={label}>{(id) => <input id={id} type="number" required min={min} max={max} className="w-24" value={n[key]} onChange={(e) => setN({ ...n, [key]: Number(e.target.value) })} />}</Field>
  );
  return (
    <details className="text-sm">
      <summary className="cursor-pointer">{t('appr.limits')}</summary>
      <form
        className="mt-2 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const { maxCount, perDay, days, maxPhotos, fromHour, toHour } = n;
          onSubmit({
            maxCount,
            perDay,
            days,
            conditions: {
              ...(contains.trim() ? { contains: contains.trim() } : {}),
              ...(publication ? { maxPhotos, ...(category ? { category } : {}), ...(fromHour > 0 || toHour < 24 ? { fromHour, toHour } : {}) } : {}),
            },
          });
        }}
      >
        <p className="text-xs text-slate-600 dark:text-slate-300">{t('appr.limitsWhat')}</p>
        <div className="flex flex-wrap gap-3">
          {number('maxCount', 1, 200, t('appr.maxCount'))}
          {number('perDay', 1, 200, t('appr.perDay'))}
          {number('days', 1, 90, t('appr.days'))}
          {publication && number('maxPhotos', 0, MAX_PHOTOS, t('appr.maxPhotos'))}
          {publication && number('fromHour', 0, 23, t('appr.fromHour'))}
          {publication && number('toHour', 1, 24, t('appr.toHour'))}
        </div>
        {publication && (
          <Field label={t('appr.category')}>
            {(id) => (
              <select id={id} value={category} onChange={(e) => setCategory(e.target.value as ContentCategory | '')}>
                <option value="">{t('appr.anyCategory')}</option>
                {CONTENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`pub.category.${c}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t('appr.contains')}>{(id) => <input id={id} maxLength={200} value={contains} onChange={(e) => setContains(e.target.value)} />}</Field>
        <Button type="submit" disabled={disabled}>
          {t('appr.authorize')}
        </Button>
      </form>
    </details>
  );
}
