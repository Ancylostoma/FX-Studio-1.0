import { prisma } from '../db.ts';
import { initialNextRun } from './scheduler.ts';

/** Default schedules for a new account: morning briefing, weekly report and deadline monitor. */
export async function seedDefaultsForUser(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const tz = user.timezone;
  const defs = [
    { name: 'Resumen de la mañana', kind: 'daily_briefing', cron: '30 7 * * *' },
    { name: 'Informe semanal', kind: 'weekly_report', cron: '0 18 * * 5' },
    { name: 'Vigilar fechas límite', kind: 'deadline_monitor', intervalMinutes: 240, config: { hours: 48 } },
  ];
  for (const d of defs) {
    await prisma.schedule.create({
      data: {
        userId,
        name: d.name,
        kind: d.kind,
        cron: d.cron ?? null,
        intervalMinutes: d.intervalMinutes ?? null,
        timezone: tz,
        config: d.config ?? {},
        nextRunAt: initialNextRun({ cron: d.cron, intervalMinutes: d.intervalMinutes, timezone: tz }),
      },
    });
  }
}
