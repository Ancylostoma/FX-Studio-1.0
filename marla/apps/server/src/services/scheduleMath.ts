import { CronExpressionParser } from 'cron-parser';

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function validateCron(expr: string, tz = 'UTC'): string | null {
  try {
    CronExpressionParser.parse(expr, { tz });
    if (expr.trim().split(/\s+/).length > 5) return 'Usa 5 campos (minuto hora día mes día-semana); no se admiten segundos.';
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/**
 * Next fire time strictly after `from`. Cron schedules are evaluated in the user's timezone
 * (DST-aware). Interval schedules are anchored on `from`.
 */
export function computeNextRun(
  s: { cron?: string | null; intervalMinutes?: number | null; timezone: string },
  from: Date = new Date(),
): Date | null {
  if (s.cron) {
    const it = CronExpressionParser.parse(s.cron, { tz: s.timezone, currentDate: from });
    return it.next().toDate();
  }
  if (s.intervalMinutes && s.intervalMinutes > 0) {
    return new Date(from.getTime() + s.intervalMinutes * 60_000);
  }
  return null;
}

/** Human-readable label used in the UI and briefings. */
export function describeSchedule(s: { cron?: string | null; intervalMinutes?: number | null }): string {
  if (s.intervalMinutes) {
    const h = s.intervalMinutes / 60;
    return Number.isInteger(h) ? `Cada ${h} h` : `Cada ${s.intervalMinutes} min`;
  }
  if (s.cron) {
    const m = s.cron.match(/^(\d+)\s+(\d+)\s+\*\s+\*\s+(\*|[\d,-]+)$/);
    if (m) {
      const time = `${m[2]!.padStart(2, '0')}:${m[1]!.padStart(2, '0')}`;
      if (m[3] === '*') return `Cada día a las ${time}`;
      if (m[3] === '1-5') return `Lunes a viernes a las ${time}`;
      const days = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
      const list = m[3]!.split(',').map((d) => days[Number(d) % 7]).join(', ');
      return `Los ${list} a las ${time}`;
    }
    return `Cron: ${s.cron}`;
  }
  return 'Una vez';
}
