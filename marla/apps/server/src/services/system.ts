import { readFile, statfs } from 'node:fs/promises';
import os from 'node:os';
import { prisma, Prisma } from '../db.ts';
import { config } from '../config.ts';
import { notify } from './notifications.ts';

/**
 * Health of the server Juanita runs on. The worker takes a sample every few minutes and warns the owner
 * (the first account) about a full disk, missing memory or backups that stopped working.
 */
const DISK_ALERT = 85;
const MEMORY_ALERT = 92;
const WORKER_SILENT_MS = 3 * 60_000;
const BACKUP_LATE_MS = 26 * 3600_000;
const KEEP_DAYS = 7;

type StatusKey = 'worker' | 'backup' | 'restore_test';
interface BackupStatus {
  ok: boolean;
  /** Whether a copy left this server. */
  offsite?: boolean;
  error?: string;
  file?: string;
}

export async function setStatus(key: StatusKey, value: Record<string, unknown>) {
  const data = value as Prisma.InputJsonValue;
  await prisma.systemStatus.upsert({ where: { key }, create: { key, value: data }, update: { value: data, updatedAt: new Date() } });
}

const percent = (used: number, total: number) => (total > 0 ? Math.round((used / total) * 100) : 0);

/** Memory in MB. Linux tells how much is really available; elsewhere free memory has to do. */
async function memory() {
  const info = await readFile('/proc/meminfo', 'utf8').catch(() => '');
  const kb = (name: string) => Number(info.match(new RegExp(`^${name}:\\s+(\\d+)`, 'm'))?.[1] ?? NaN);
  const total = Math.round(os.totalmem() / 1048576);
  const available = kb('MemAvailable') / 1024 || os.freemem() / 1048576;
  return { total, used: Math.max(0, Math.round(total - available)) };
}

export async function takeSample() {
  const [mem, disk, db] = await Promise.all([memory(), statfs('/'), prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()`]);
  return prisma.systemMetric.create({
    data: {
      cpuPercent: Math.min(100, percent(os.loadavg()[0]!, os.cpus().length)),
      memoryUsedMb: mem.used,
      memoryTotalMb: mem.total,
      // What an app can use: space kept for the system does not count as free.
      diskPercent: percent(disk.blocks - disk.bfree, disk.blocks - disk.bfree + disk.bavail),
      dbConnections: db[0]?.n ?? 0,
    },
  });
}

async function alertOwner(key: string, title: string, body: string, period = new Date().toISOString().slice(0, 10)) {
  const owner = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (owner) await notify({ userId: owner.id, kind: 'alert', title, body, link: '/ai', important: true, dedupeKey: `system:${key}:${period}` });
}

export async function checkSystem(now = new Date()) {
  const s = await takeSample();
  await prisma.systemMetric.deleteMany({ where: { at: { lt: new Date(now.getTime() - KEEP_DAYS * 86400_000) } } });
  if (s.diskPercent >= DISK_ALERT) await alertOwner('disk', 'El disco del servidor está casi lleno', `Ocupado al ${s.diskPercent} %. Si se llena, Juanita dejará de guardar datos y de hacer copias.`);
  const mem = percent(s.memoryUsedMb, s.memoryTotalMb);
  if (mem >= MEMORY_ALERT) await alertOwner('memory', 'Al servidor le queda poca memoria', `En uso: ${mem} %. Si pasa a menudo, conviene un servidor más grande.`);

  const [backup, restore] = await Promise.all([prisma.systemStatus.findUnique({ where: { key: 'backup' } }), prisma.systemStatus.findUnique({ where: { key: 'restore_test' } })]);
  if (backup) {
    const v = backup.value as unknown as BackupStatus;
    if (!v.ok) await alertOwner('backup', 'Falló la copia de seguridad', v.error ?? 'Sin detalles.');
    else if (now.getTime() - backup.updatedAt.getTime() > BACKUP_LATE_MS) await alertOwner('backup', 'No se hacen copias de seguridad', `La última es del ${backup.updatedAt.toLocaleString('es-ES')}.`);
    else if (!v.offsite) await alertOwner('offsite', 'Tus copias están solo en este servidor', 'Si el servidor se pierde, se pierden también. En docs/SERVIDOR.md se explica cómo guardarlas fuera.', now.toISOString().slice(0, 7));
  }
  if (restore && !(restore.value as unknown as BackupStatus).ok) {
    await alertOwner('restore', 'La copia de seguridad no se pudo restaurar', `${(restore.value as unknown as BackupStatus).error ?? ''} Una copia que no se restaura no sirve: revísala cuanto antes.`.trim());
  }
  return s;
}

/** The API watches the worker, because a stopped worker cannot warn about itself. */
export async function checkWorker(now = new Date()) {
  const w = await prisma.systemStatus.findUnique({ where: { key: 'worker' } });
  if (w && now.getTime() - w.updatedAt.getTime() > WORKER_SILENT_MS) {
    await alertOwner('worker', 'Las tareas en segundo plano están paradas', `El proceso que las hace no responde desde el ${w.updatedAt.toLocaleString('es-ES')}. No se pierde nada: seguirán cuando vuelva.`);
  }
}

export async function systemOverview(now = new Date()) {
  const day = new Date(now.getTime() - 86400_000);
  const [latest, statuses, failed, waitingBudget] = await Promise.all([
    prisma.systemMetric.findFirst({ orderBy: { at: 'desc' } }),
    prisma.systemStatus.findMany(),
    prisma.jobRun.count({ where: { status: 'failed', finishedAt: { gte: day } } }),
    prisma.jobRun.count({ where: { status: 'waiting_budget' } }),
  ]);
  const status = (key: StatusKey) => {
    const s = statuses.find((x) => x.key === key);
    return s ? { ...(s.value as unknown as BackupStatus), at: s.updatedAt } : null;
  };
  const worker = status('worker');
  return {
    latest,
    // One process does everything in "inline" mode, so there is no worker to miss.
    worker: { expected: config.AGENT_EXECUTION === 'queue', ok: Boolean(worker && now.getTime() - worker.at.getTime() <= WORKER_SILENT_MS), at: worker?.at ?? null },
    backup: status('backup'),
    restoreTest: status('restore_test'),
    jobs: { failed24h: failed, waitingBudget },
    uptimeSeconds: Math.round(process.uptime()),
  };
}
