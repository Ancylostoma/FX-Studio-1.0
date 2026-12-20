import { describe, expect, it } from 'vitest';
import { es } from '../i18n/es.ts';
import { en } from '../i18n/en.ts';
import { splitProvenance } from '../lib/format.ts';
import { parsePasted } from '../pages/FacebookPage.tsx';
import { buildTiming } from '../pages/SchedulesPage.tsx';

describe('i18n dictionaries', () => {
  it('English defines exactly the same keys as Spanish, with the same placeholders', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
    for (const k of Object.keys(es) as (keyof typeof es)[]) {
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      expect(ph(en[k]), k).toEqual(ph(es[k]));
      expect(en[k].trim(), k).not.toBe('');
    }
  });
});

describe('provenance parsing', () => {
  it('splits text on Spanish and English provenance tags', () => {
    const segs = splitProvenance('Hola. [Verificado] Tienes 2 tareas. [Suposición] Quizá llueva. [Suggestion] Study first.');
    expect(segs.map((s) => s.provenance ?? null)).toEqual([null, 'verified', 'assumption', 'suggestion']);
    expect(segs[1]!.text.trim()).toBe('Tienes 2 tareas.');
  });
  it('returns the whole text untagged when there are no labels', () => {
    expect(splitProvenance('Sin etiquetas')).toEqual([{ text: 'Sin etiquetas', provenance: undefined }]);
  });
});

describe('Facebook paste parsing', () => {
  it('splits on blank lines and extracts "Author: text"', () => {
    const items = parsePasted('Ana: ¿A qué hora abre?\n\nPublicación sin autor\ncon dos líneas\n\n\nhttps://example.com: no es autor');
    expect(items).toEqual([
      { author: 'Ana', content: '¿A qué hora abre?' },
      { content: 'Publicación sin autor\ncon dos líneas' },
      { content: 'https://example.com: no es autor' },
    ]);
  });
  it('caps at 200 items', () => {
    expect(parsePasted(Array.from({ length: 250 }, (_, i) => `post ${i}`).join('\n\n'))).toHaveLength(200);
  });
});

describe('schedule timing builder', () => {
  const base = { hours: 4, time: '07:30', weekday: 3, cron: ' 0 7,19 * * * ' };
  it('maps friendly frequencies to cron or interval', () => {
    expect(buildTiming('interval', base)).toEqual({ intervalMinutes: 240, cron: null });
    expect(buildTiming('daily', base)).toEqual({ cron: '30 7 * * *', intervalMinutes: null });
    expect(buildTiming('weekdays', base)).toEqual({ cron: '30 7 * * 1-5', intervalMinutes: null });
    expect(buildTiming('weekly', base)).toEqual({ cron: '30 7 * * 3', intervalMinutes: null });
    expect(buildTiming('custom', base)).toEqual({ cron: '0 7,19 * * *', intervalMinutes: null });
  });
});
