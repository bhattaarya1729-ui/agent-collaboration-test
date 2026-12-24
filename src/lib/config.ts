import { existsSync } from 'node:fs';
import { z } from 'zod';

// Load a local .env when present (Node built-in, no dependency) so
// `npm run dev` works without exporting vars first. Real environment
// variables (hosting platforms, CI, tests) take precedence: loadEnvFile
// does not overwrite variables that are already set.
if (existsSync('.env')) {
  process.loadEnvFile('.env');
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Runtime connection: restricted NOBYPASSRLS role in production.
  DATABASE_URL: z.string().min(1),
  // Migration/owner connection (used by Prisma CLI via prisma.config.ts).
  DIRECT_URL: z.string().min(1).optional(),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:5173'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  // Session cookie SameSite policy. 'lax' (default) is correct when the
  // frontend and API share a site (same domain, or a same-origin /api
  // proxy). 'none' is only for split-domain staging (e.g. frontend on
  // *.vercel.app calling an API on *.onrender.com), where browsers will
  // not send a Lax cookie on cross-site fetch calls; it forces Secure
  // and leans on the Origin check in src/app.ts for CSRF defence.
  SESSION_COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  // Frontend base URL used to build links in transactional email.
  APP_BASE_URL: z.url().default('http://localhost:3000'),
  // Mail transport. Only the dev console transport exists today; a real
  // provider (SMTP/Resend/etc.) MUST be implemented + configured before
  // production launch — see src/lib/mailer.ts. Production refuses to boot
  // on the console transport unless ALLOW_CONSOLE_MAILER=true is set
  // explicitly (e.g. a staging box with no real users).
  MAIL_TRANSPORT: z.enum(['console', 'smtp', 'resend']).default('console'),
  // Resend HTTPS API key (MAIL_TRANSPORT=resend). Falls back to SMTP_PASS
  // so an existing Resend SMTP setup can switch transport with one var.
  RESEND_API_KEY: z.string().min(1).optional(),
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  // AES-256-GCM master key (base64, exactly 32 bytes) encrypting merchant
  // payment-gateway secrets at rest. Required before any merchant can save
  // payment config; generate with: openssl rand -base64 32
  PAYMENT_ENCRYPTION_KEY: z.string().min(1).optional(),
  // Background jobs (reservation expiry sweep, token cleanup).
  JOBS_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  JOB_DRIVER: z.enum(['in-process', 'bullmq']).default('in-process'),
  JOB_INTERVAL_MS: z.coerce.number().int().positive().default(60_000),
  MAIL_FROM: z.string().min(1).default('no-reply@localhost'),
  ALLOW_CONSOLE_MAILER: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', z.treeifyError(parsed.error));
  process.exit(1);
}

if (
  parsed.data.MAIL_TRANSPORT === 'resend' &&
  !parsed.data.RESEND_API_KEY &&
  !parsed.data.SMTP_PASS
) {
  console.error('Refusing to start: MAIL_TRANSPORT=resend requires RESEND_API_KEY (or SMTP_PASS).');
  process.exit(1);
}

if (parsed.data.MAIL_TRANSPORT === 'smtp' && !parsed.data.SMTP_HOST) {
  console.error('Refusing to start: MAIL_TRANSPORT=smtp requires SMTP_HOST.');
  process.exit(1);
}

if (parsed.data.PAYMENT_ENCRYPTION_KEY) {
  const keyBytes = Buffer.from(parsed.data.PAYMENT_ENCRYPTION_KEY, 'base64');
  if (keyBytes.length !== 32) {
    console.error('Refusing to start: PAYMENT_ENCRYPTION_KEY must be base64 of exactly 32 bytes.');
    process.exit(1);
  }
}

if (parsed.data.JOB_DRIVER === 'bullmq') {
  // Honest stub: the BullMQ/Redis driver is designed (src/jobs) but not
  // implemented in this environment (no Redis). Refuse rather than fake it.
  console.error('Refusing to start: JOB_DRIVER=bullmq is not implemented yet; use in-process.');
  process.exit(1);
}

if (
  parsed.data.NODE_ENV === 'production' &&
  parsed.data.MAIL_TRANSPORT === 'console' &&
  !parsed.data.ALLOW_CONSOLE_MAILER
) {
  console.error(
    'Refusing to start: MAIL_TRANSPORT=console does not deliver email. ' +
      'Configure a real mail provider, or set ALLOW_CONSOLE_MAILER=true to override explicitly.',
  );
  process.exit(1);
}

if (
  parsed.data.SESSION_COOKIE_SAMESITE === 'none' &&
  parsed.data.NODE_ENV !== 'production'
) {
  // SameSite=None cookies must be Secure, and Secure is production-only
  // here; outside production browsers would silently drop the cookie.
  console.error(
    'Refusing to start: SESSION_COOKIE_SAMESITE=none requires NODE_ENV=production (Secure cookie).',
  );
  process.exit(1);
}

export const config = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
};
