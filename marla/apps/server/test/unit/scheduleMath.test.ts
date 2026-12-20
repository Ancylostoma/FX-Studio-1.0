import { describe, expect, it } from 'vitest';
import { computeNextRun, describeSchedule, isValidTimezone, validateCron } from '../../src/services/scheduleMath.ts';

describe('schedule math', () => {
  it('evaluates cron in the user timezone, DST aware', () => {
    const tz = 'America/New_York';
    // January (EST, UTC-5): 07:30 local = 12:30Z
    expect(computeNextRun({ cron: '30 7 * * *', timezone: tz }, new Date('2026-01-10T00:00:00Z'))!.toISOString()).toBe('2026-01-10T12:30:00.000Z');
    // July (EDT, UTC-4): 07:30 local = 11:30Z
    expect(computeNextRun({ cron: '30 7 * * *', timezone: tz }, new Date('2026-07-10T00:00:00Z'))!.toISOString()).toBe('2026-07-10T11:30:00.000Z');
    // Madrid in winter (UTC+1)
    expect(computeNextRun({ cron: '0 9 * * 1-5', timezone: 'Europe/Madrid' }, new Date('2026-01-09T09:00:00Z'))!.toISOString()).toBe('2026-01-12T08:00:00.000Z');
  });

  it('returns a strictly later time and handles intervals', () => {
    const from = new Date('2026-03-01T07:30:00Z');
    expect(computeNextRun({ cron: '30 7 * * *', timezone: 'UTC' }, from)!.toISOString()).toBe('2026-03-02T07:30:00.000Z');
    expect(computeNextRun({ intervalMinutes: 240, timezone: 'UTC' }, from)!.toISOString()).toBe('2026-03-01T11:30:00.000Z');
    expect(computeNextRun({ timezone: 'UTC' }, from)).toBeNull();
  });

  it('validates cron expressions and timezones', () => {
    expect(validateCron('0 8 * * *')).toBeNull();
    expect(validateCron('not a cron')).not.toBeNull();
    expect(validateCron('0 0 8 * * *')).toMatch(/5 campos/);
    expect(isValidTimezone('America/Bogota')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
  });

  it('describes schedules in Spanish', () => {
    expect(describeSchedule({ cron: '30 7 * * *' })).toBe('Cada día a las 07:30');
    expect(describeSchedule({ cron: '0 9 * * 1-5' })).toBe('Lunes a viernes a las 09:00');
    expect(describeSchedule({ intervalMinutes: 120 })).toBe('Cada 2 h');
  });
});
