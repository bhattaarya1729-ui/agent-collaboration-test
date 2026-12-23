import { beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';
import { createProduct, createStore, registerMerchant, resetDb } from './helpers.js';

/**
 * Database-layer isolation: connects as the restricted runtime role
 * (saas_app, NOBYPASSRLS) and proves RLS binds even if app filtering
 * were removed. This is the defence-in-depth layer.
 */
const appRole = new pg.Pool({
  connectionString: 'postgresql://saas_app:app_dev_pw@localhost:5432/saas_test',
});

beforeEach(resetDb);

describe('RLS enforcement as runtime role', () => {
  it('no tenant context: tenant-owned draft rows invisible, writes rejected', async () => {
    const a = await registerMerchant();
    await createStore(a.agent, { status: 'DRAFT' });
    await createProduct(a.agent, { status: 'DRAFT' });

    const client = await appRole.connect();
    try {
      expect((await client.query('SELECT * FROM stores')).rows).toHaveLength(0);
      expect((await client.query('SELECT * FROM products')).rows).toHaveLength(0);
      expect((await client.query('SELECT * FROM tenants')).rows).toHaveLength(0);
      expect((await client.query('SELECT * FROM tenant_memberships')).rows).toHaveLength(0);
      await expect(
        client.query(
          `INSERT INTO stores (id, tenant_id, name, slug, status, created_at, updated_at)
           VALUES (gen_random_uuid(), gen_random_uuid(), 'X', 'x-store', 'DRAFT', now(), now())`,
        ),
      ).rejects.toThrow(/row-level security/i);
    } finally {
      client.release();
    }
  });

  it("wrong tenant context cannot see or modify another tenant's rows; right context can", async () => {
    const a = await registerMerchant();
    await createStore(a.agent, { status: 'DRAFT' });
    const productA = await createProduct(a.agent, { status: 'DRAFT' });
    const b = await registerMerchant();

    const client = await appRole.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [b.body.tenant.id]);
      expect((await client.query('SELECT * FROM products')).rows).toHaveLength(0);
      const upd = await client.query('UPDATE products SET price_paise = 1 WHERE id = $1', [productA.id]);
      expect(upd.rowCount).toBe(0);
      const del = await client.query('DELETE FROM products WHERE id = $1', [productA.id]);
      expect(del.rowCount).toBe(0);
      await client.query('COMMIT');

      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [a.body.tenant.id]);
      expect((await client.query('SELECT * FROM products')).rows).toHaveLength(1);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  it('published storefront rows are readable without context; drafts are not', async () => {
    const a = await registerMerchant();
    await createStore(a.agent, { status: 'PUBLISHED' });
    await createProduct(a.agent, { status: 'PUBLISHED', name: 'Pub' });
    await createProduct(a.agent, { status: 'DRAFT', name: 'Draft' });
    const rows = (await appRole.query('SELECT name FROM products ORDER BY name')).rows;
    expect(rows.map((r: { name: string }) => r.name)).toEqual(['Pub']);
  });
});
