import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['./tests/global-setup.ts'],
    pool: 'forks',
    fileParallelism: false, // shared test database: files must not truncate under each other
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://saas_app:app_dev_pw@localhost:5432/saas_test',
      DIRECT_URL: 'postgresql://saas_migrator:migrator_dev_pw@localhost:5432/saas_test',
      CORS_ORIGINS: 'http://localhost:3000',
      AUTH_RATE_LIMIT_MAX: '1000',
    },
  },
});
