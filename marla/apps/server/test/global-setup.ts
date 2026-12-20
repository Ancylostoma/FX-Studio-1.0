import { execSync } from 'node:child_process';
import { Redis } from 'ioredis';

/** Applies migrations to the test database and clears the test Redis DB once per run. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://marla:marla_dev_pw@localhost:5432/marla_test';
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
  const redis = new Redis(process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1');
  await redis.flushdb();
  await redis.quit();
}
