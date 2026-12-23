import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import pg from 'pg';

/** Recreates the test schema from scratch and applies real migrations. */
export default async function globalSetup(): Promise<void> {
  const directUrl =
    process.env.DIRECT_URL ?? 'postgresql://saas_migrator:migrator_dev_pw@localhost:5432/saas_test';
  const client = new pg.Client({ connectionString: directUrl });
  await client.connect();
  await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.end();

  const engine = `${process.cwd()}/node_modules/@prisma/engines/schema-engine`;
  execSync('./node_modules/.bin/prisma migrate deploy', {
    stdio: 'inherit',
    env: {
      ...process.env,
      DIRECT_URL: directUrl,
      ...(existsSync(engine) ? { PRISMA_SCHEMA_ENGINE_BINARY: engine } : {}),
    },
  });
}
