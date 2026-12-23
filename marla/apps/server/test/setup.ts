/**
 * Test environment. Uses a dedicated Postgres database so local data is never touched.
 * Override with TEST_DATABASE_URL (CI uses a service container).
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://marla:marla_dev_pw@localhost:5432/marla_test';
// Fixed throwaway keys for tests only (not used anywhere else).
process.env.MARLA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.MARLA_ENCRYPTION_KEY_PREVIOUS = Buffer.alloc(32, 3).toString('base64');
process.env.AGENT_EXECUTION = 'inline';
process.env.LOG_LEVEL = 'silent';
process.env.PUBLIC_API_URL = 'http://localhost:8787';
process.env.PUBLIC_WEB_URL = 'http://localhost:5173';
process.env.ALLOW_REGISTRATION = 'false';
process.env.BROWSER_ALLOW_LOCALHOST = 'true';
