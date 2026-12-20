/**
 * Test environment. Uses a dedicated Postgres database and Redis DB 1 so local data is never touched.
 * Override with TEST_DATABASE_URL / TEST_REDIS_URL (CI uses service containers).
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://marla:marla_dev_pw@localhost:5432/marla_test';
process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';
// Fixed throwaway keys for tests only (not used anywhere else).
process.env.MARLA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.MARLA_ENCRYPTION_KEY_PREVIOUS = Buffer.alloc(32, 3).toString('base64');
process.env.AGENT_EXECUTION = 'inline';
process.env.LOG_LEVEL = 'silent';
process.env.PUBLIC_API_URL = 'http://localhost:8787';
process.env.PUBLIC_WEB_URL = 'http://localhost:5173';
process.env.ALLOW_REGISTRATION = 'false';
