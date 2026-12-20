import { PROVENANCE_REGEX, provenanceKindFromLabel } from '@marla/shared';

export function fmtDate(d: string | Date | null | undefined, locale = 'es', opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }) {
  if (!d) return '—';
  const date = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', opts).format(date);
}

export function relTime(d: string | Date | null | undefined, locale = 'es') {
  if (!d) return '—';
  const date = typeof d === 'string' ? new Date(d) : d;
  const diff = (date.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(locale === 'en' ? 'en' : 'es', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export type ProvenanceKind = ReturnType<typeof provenanceKindFromLabel>;
export interface TextSegment {
  text: string;
  provenance?: ProvenanceKind;
}

/** Splits assistant text on provenance tags ([Verificado], [Dado por ti], [Suposición], [Sugerencia]). */
export function splitProvenance(text: string): TextSegment[] {
  const out: TextSegment[] = [];
  const re = new RegExp(PROVENANCE_REGEX.source, 'g');
  let last = 0;
  let current: ProvenanceKind | undefined;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), provenance: current });
    current = provenanceKindFromLabel(m[1]!);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), provenance: current });
  return out.filter((s) => s.text.length);
}

export function toLocalInput(d: string | null | undefined) {
  if (!d) return '';
  const date = new Date(d);
  const off = date.getTimezoneOffset();
  return new Date(date.getTime() - off * 60000).toISOString().slice(0, 16);
}
