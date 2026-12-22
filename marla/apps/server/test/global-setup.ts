import { execSync } from 'node:child_process';

/** Applies migrations to the test database once per run. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://marla:marla_dev_pw@localhost:5432/marla_test';
  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
}
