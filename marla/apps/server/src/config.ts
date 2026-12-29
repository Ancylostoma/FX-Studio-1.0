import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(8787),
  HOST: z.string().default('0.0.0.0'),
  /** Public URL of the API, used to build OAuth redirect URIs. */
  PUBLIC_API_URL: z.string().url().default('http://localhost:8787'),
  /** Public URL of the web app (redirect target after OAuth). */
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:5173'),
  /** Comma separated list of allowed browser origins (web, Capacitor). */
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:4173,https://localhost,capacitor://localhost'),
  DATABASE_URL: z.string().min(1),
  /** 32-byte key, base64. Encrypts integration credentials at rest. */
  MARLA_ENCRYPTION_KEY: z.string().min(1),
  /** Previous key, kept only during rotation so old secrets can still be decrypted. */
  MARLA_ENCRYPTION_KEY_PREVIOUS: z.string().optional(),
  /** Allow new account registration after the first (owner) account exists. */
  ALLOW_REGISTRATION: bool,
  /** On a public server: needed to create the first (owner) account, so nobody else can take it. */
  SETUP_CODE: z.string().optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().default(30),
  /** inline: agent runs execute inside the API process. queue: they run in the worker. */
  AGENT_EXECUTION: z.enum(['inline', 'queue']).default('queue'),
  AGENT_MAX_ITERATIONS: z.coerce.number().int().default(8),
  SCHEDULER_TICK_SECONDS: z.coerce.number().int().default(30),
  SERVE_WEB_DIST: z.string().optional(),
  /** Context window requested from Ollama models (tokens). Lower it on machines with little memory. */
  OLLAMA_NUM_CTX: z.coerce.number().int().min(2048).default(16384),
  /** JSON file that replaces the built-in price list of paid models (see src/ai/pricing.ts). */
  AI_PRICES_FILE: z.string().optional(),
  UPLOAD_MAX_MB: z.coerce.number().default(15),
  /** Photos: the biggest file, the room of each person and how long an unused one is kept. */
  MEDIA_MAX_MB: z.coerce.number().positive().default(25),
  MEDIA_QUOTA_MB: z.coerce.number().positive().default(500),
  MEDIA_KEEP_DAYS: z.coerce.number().int().positive().default(180),
  /** Optional antivirus (clamd) that looks at every photo before it is kept. */
  CLAMAV_HOST: z.string().optional(),
  CLAMAV_PORT: z.coerce.number().int().default(3310),
  /** Posts a day that Juanita will press "Publish" for in the person's browser. Facebook limits accounts that post a lot. */
  BROWSER_POSTS_PER_DAY: z.coerce.number().int().min(0).default(20),
  /** Pages of Facebook that missions may open to read, for each person and day. */
  FACEBOOK_PAGES_PER_DAY: z.coerce.number().int().min(0).default(200),
  /** WhatsApp messages a day that Juanita may send from the person's browser, whatever they allow. WhatsApp blocks numbers that send in bulk. */
  WHATSAPP_MESSAGES_PER_DAY: z.coerce.number().int().min(0).default(30),
  /** WhatsApp statuses a day, for each person. Each photo is one. */
  WHATSAPP_STATUSES_PER_DAY: z.coerce.number().int().min(0).default(3),
  /** Posts a day that the person's Telegram bot may publish, whatever they allow. */
  TELEGRAM_POSTS_PER_DAY: z.coerce.number().int().min(0).default(20),
  /** Telegram's Bot API, or a Bot API server of one's own: https://core.telegram.org/bots/api#using-a-local-bot-api-server */
  TELEGRAM_API_URL: z.string().url().default('https://api.telegram.org'),
  LOG_LEVEL: z.string().default('info'),

  // Email notifications (optional)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().optional(),

  // Android push via Firebase Cloud Messaging HTTP v1 (optional)
  FCM_PROJECT_ID: z.string().optional(),
  FCM_CLIENT_EMAIL: z.string().optional(),
  FCM_PRIVATE_KEY: z.string().optional(),

  // OAuth apps (optional — each integration stays disabled until configured)
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_GRAPH_VERSION: z.string().default('v26.0'),
  CANVAS_OAUTH_CLIENT_ID: z.string().optional(),
  CANVAS_OAUTH_CLIENT_SECRET: z.string().optional(),
  CANVAS_OAUTH_BASE_URL: z.string().optional(),
  /** Official Canva MCP server. Change it only if Canva publishes a new address. */
  CANVA_MCP_URL: z.string().url().default('https://mcp.canva.com/mcp'),
  /** Only for tests: lets the browser agent work on http://localhost, where the practice site runs. */
  BROWSER_ALLOW_LOCALHOST: bool,
});

export type AppConfig = z.infer<typeof schema>;

function load(): AppConfig {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration. Check your .env file:\n${issues}`);
  }
  const cfg = parsed.data;
  const key = Buffer.from(cfg.MARLA_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) {
    throw new Error(
      'MARLA_ENCRYPTION_KEY must be 32 bytes encoded in base64. Generate one with: openssl rand -base64 32',
    );
  }
  return cfg;
}

export const config = load();
export const isProd = config.NODE_ENV === 'production';
export const corsOrigins = config.CORS_ORIGINS.split(',')
  .map((s) => s.trim())
  .filter(Boolean);
