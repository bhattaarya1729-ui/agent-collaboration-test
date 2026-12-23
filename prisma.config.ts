import { defineConfig } from 'prisma/config';

// Migrations run as the migrator/owner role (DIRECT_URL).
// The application runtime connects as the restricted NOBYPASSRLS role (DATABASE_URL).
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '',
  },
});
