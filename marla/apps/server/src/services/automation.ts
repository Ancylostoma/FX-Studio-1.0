import { asObject, prisma } from '../db.ts';
import { audit, recordActivity } from './audit.ts';
import { publishEvent } from './events.ts';
import { expireMedia } from './media.ts';
import { resumeStoppedMissions, stopMissions } from './missions/index.ts';
import { stopPublications } from './publications.ts';

/** Emergency STOP: pauses schedules, missions, agent runs, browser jobs and approval execution for the user. */
export async function emergencyStop(userId: string, ip?: string) {
  await prisma.user.update({ where: { id: userId }, data: { automationStopped: true, automationStoppedAt: new Date() } });
  const runs = await prisma.agentRun.updateMany({
    where: { userId, status: { in: ['pending', 'running'] } },
    data: { status: 'paused', error: 'Parada de emergencia', finishedAt: new Date() },
  });
  const jobs = await prisma.jobRun.updateMany({
    where: { userId, status: { in: ['queued', 'waiting_budget'] } },
    data: { status: 'skipped', error: 'Parada de emergencia', finishedAt: new Date() },
  });
  const missions = await stopMissions(userId);
  const publicationsStopped = await stopPublications(userId);
  const details = { runsPaused: runs.count, jobsSkipped: jobs.count, publicationsStopped, ...missions };
  await audit({ userId, actor: 'user', action: 'automation.emergency_stop', result: 'success', details, ip });
  await recordActivity({ userId, type: 'automation.stop', summary: `🛑 Parada de emergencia: ${runs.count + missions.missionsPaused} ejecuciones pausadas, ${jobs.count + missions.browserJobsCancelled + publicationsStopped} trabajos cancelados` });
  await publishEvent(userId, { type: 'automation', stopped: true });
  return details;
}

export async function resumeAutomation(userId: string, ip?: string) {
  await prisma.user.update({ where: { id: userId }, data: { automationStopped: false, automationStoppedAt: null } });
  await audit({ userId, actor: 'user', action: 'automation.resume', result: 'success', ip });
  await recordActivity({ userId, type: 'automation.resume', summary: '▶️ Automatizaciones reanudadas' });
  await publishEvent(userId, { type: 'automation', stopped: false });
  await resumeStoppedMissions(userId);
}

/** Deletes old data according to each user's retention setting. Audit logs are kept twice as long. */
export async function applyRetention(now = new Date()) {
  const users = await prisma.user.findMany({ select: { id: true, retentionDays: true } });
  let deleted = 0;
  for (const u of users) {
    const cutoff = new Date(now.getTime() - u.retentionDays * 86400_000);
    const auditCutoff = new Date(now.getTime() - u.retentionDays * 2 * 86400_000);
    const repeated = (await prisma.schedule.findMany({ where: { userId: u.id, kind: 'mission' } })).map((s) => String(asObject(s.config).missionId));
    const r = await prisma.$transaction([
      prisma.activityEvent.deleteMany({ where: { userId: u.id, createdAt: { lt: cutoff } } }),
      prisma.notification.deleteMany({ where: { userId: u.id, createdAt: { lt: cutoff } } }),
      prisma.jobRun.deleteMany({ where: { userId: u.id, createdAt: { lt: cutoff } } }),
      prisma.agentRun.deleteMany({ where: { userId: u.id, createdAt: { lt: cutoff } } }),
      prisma.briefing.deleteMany({ where: { userId: u.id, createdAt: { lt: cutoff } } }),
      prisma.conversation.deleteMany({ where: { userId: u.id, updatedAt: { lt: cutoff } } }),
      // The ones that repeat keep their plan as long as they repeat.
      prisma.mission.deleteMany({ where: { userId: u.id, finishedAt: { lt: cutoff }, id: { notIn: repeated } } }),
      // What is not finished waits for the person, however old it is.
      prisma.publication.deleteMany({ where: { userId: u.id, status: { in: ['published', 'failed'] }, updatedAt: { lt: cutoff } } }),
      prisma.suggestion.deleteMany({ where: { userId: u.id, status: { notIn: ['new', 'postponed'] }, createdAt: { lt: cutoff } } }),
      prisma.auditLog.deleteMany({ where: { userId: u.id, createdAt: { lt: auditCutoff } } }),
    ]);
    deleted += r.reduce((n, x) => n + x.count, 0);
  }
  deleted += await expireMedia(now);
  await prisma.oAuthState.deleteMany({ where: { expiresAt: { lt: now } } });
  await prisma.session.deleteMany({ where: { expiresAt: { lt: now } } });
  await prisma.pairingCode.deleteMany({ where: { expiresAt: { lt: now } } });
  await prisma.requestNonce.deleteMany({ where: { expiresAt: { lt: now } } });
  // The spending history outlives the rest: a year of months to compare.
  await prisma.aiUsage.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 400 * 86400_000) } } });
  return deleted;
}
