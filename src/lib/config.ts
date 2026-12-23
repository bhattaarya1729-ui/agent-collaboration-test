import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  // Runtime connection: restricted NOBYPASSRLS role in production.
  DATABASE_URL: z.string().min(1),
  // Migration/owner connection (used by Prisma CLI via prisma.config.ts).
  DIRECT_URL: z.string().min(1).optional(),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:5173'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  // Frontend base URL used to build links in transactional email.
  APP_BASE_URL: z.url().default('http://localhost:3000'),
  // Mail transport. Only the dev console transport exists today; a real
  // provider (SMTP/Resend/etc.) MUST be implemented + configured before
  // production launch — see src/lib/mailer.ts. Production refuses to boot
  // on the console transport unless ALLOW_CONSOLE_MAILER=true is set
  // explicitly (e.g. a staging box with no real users).
  MAIL_TRANSPORT: z.enum(['console']).default('console'),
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

export const config = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  isProduction: parsed.data.NODE_ENV === 'production',
};
