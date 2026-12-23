import pg from 'pg';
import request from 'supertest';
import { createApp } from '../src/app.js';

export const app = createApp();
export const api = () => request(app);

const migrator = new pg.Pool({
  connectionString:
    process.env.DIRECT_URL ?? 'postgresql://saas_migrator:migrator_dev_pw@localhost:5432/saas_test',
});

export async function resetDb(): Promise<void> {
  await migrator.query(
    'TRUNCATE product_variants, products, stores, tenant_memberships, sessions, tenants, users CASCADE',
  );
}

export async function migratorQuery<T extends pg.QueryResultRow = pg.QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await migrator.query<T>(sql, params as never[]);
  return res.rows;
}

let counter = 0;
/** Registers a fresh merchant and returns an authenticated supertest agent. */
export async function registerMerchant(overrides: Record<string, unknown> = {}) {
  counter += 1;
  const agent = request.agent(app);
  const payload = {
    name: `Merchant ${counter}`,
    email: `merchant${counter}@example.com`,
    password: 'correct-horse-battery',
    tenantName: `Tenant ${counter}`,
    ...overrides,
  };
  const res = await agent.post('/api/v1/auth/register').send(payload);
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { agent, payload, body: res.body as { user: { id: string }; tenant: { id: string } } };
}

export async function createStore(
  agent: ReturnType<typeof request.agent>,
  overrides: Record<string, unknown> = {},
) {
  counter += 1;
  const res = await agent
    .post('/api/v1/stores')
    .send({ name: `Store ${counter}`, slug: `store-${counter}`, status: 'PUBLISHED', ...overrides });
  if (res.status !== 201) throw new Error(`store failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.store as { id: string; slug: string; tenantId: string };
}

export async function createProduct(
  agent: ReturnType<typeof request.agent>,
  overrides: Record<string, unknown> = {},
) {
  counter += 1;
  const res = await agent
    .post('/api/v1/products')
    .send({ name: `Product ${counter}`, sku: `SKU-${counter}`, pricePaise: 10000, status: 'PUBLISHED', ...overrides });
  if (res.status !== 201) throw new Error(`product failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.product as { id: string; sku: string; status: string };
}
