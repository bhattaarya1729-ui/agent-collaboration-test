import { beforeEach, describe, expect, it } from 'vitest';
import { api, createProduct, createStore, registerMerchant, resetDb } from './helpers.js';

beforeEach(resetDb);

describe('cross-tenant isolation (API layer)', () => {
  it("tenant B cannot read, update or delete tenant A's product; sees only its own", async () => {
    const a = await registerMerchant();
    await createStore(a.agent);
    const productA = await createProduct(a.agent, { name: 'A secret product' });

    const b = await registerMerchant();
    await createStore(b.agent);
    await createProduct(b.agent, { name: 'B product' });

    expect((await b.agent.get(`/api/v1/products/${productA.id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/v1/products/${productA.id}`).send({ pricePaise: 1 })).status).toBe(404);
    expect((await b.agent.delete(`/api/v1/products/${productA.id}`)).status).toBe(404);

    const listB = await b.agent.get('/api/v1/products');
    expect(listB.body.products.map((p: { name: string }) => p.name)).toEqual(['B product']);

    // A's product untouched.
    const stillA = await a.agent.get(`/api/v1/products/${productA.id}`);
    expect(stillA.status).toBe(200);
    expect(stillA.body.product.pricePaise).toBe(10000);
  });

  it("tenant B's /stores/me is its own store, never A's", async () => {
    const a = await registerMerchant();
    const storeA = await createStore(a.agent, { name: 'A Store', slug: 'a-store' });
    const b = await registerMerchant();
    expect((await b.agent.get('/api/v1/stores/me')).status).toBe(404);
    const storeB = await createStore(b.agent, { name: 'B Store', slug: 'b-store' });
    expect(storeB.id).not.toBe(storeA.id);
    const patched = await b.agent.patch('/api/v1/stores/me').send({ name: 'B Renamed' });
    expect(patched.body.store.id).toBe(storeB.id);
    expect((await a.agent.get('/api/v1/stores/me')).body.store.name).toBe('A Store');
  });

  it('same SKU in different tenants is allowed (tenant-scoped uniqueness)', async () => {
    const a = await registerMerchant();
    await createStore(a.agent);
    await createProduct(a.agent, { sku: 'SHARED-SKU' });
    const b = await registerMerchant();
    await createStore(b.agent);
    const res = await b.agent.post('/api/v1/products').send({ name: 'B', sku: 'SHARED-SKU', pricePaise: 500 });
    expect(res.status).toBe(201);
  });
});

describe('public storefront visibility', () => {
  it('published store + published products visible; drafts hidden everywhere', async () => {
    const { agent } = await registerMerchant();
    const store = await createStore(agent, { slug: 'public-shop', status: 'PUBLISHED' });
    const published = await createProduct(agent, { name: 'Visible', status: 'PUBLISHED' });
    const draft = await createProduct(agent, { name: 'Hidden draft', status: 'DRAFT' });

    const storeRes = await api().get(`/api/v1/public/stores/${store.slug}`);
    expect(storeRes.status).toBe(200);
    expect(storeRes.body.store.tenantId).toBeUndefined();

    const list = await api().get(`/api/v1/public/stores/${store.slug}/products`);
    expect(list.body.products.map((p: { name: string }) => p.name)).toEqual(['Visible']);

    expect((await api().get(`/api/v1/public/stores/${store.slug}/products/${published.id}`)).status).toBe(200);
    expect((await api().get(`/api/v1/public/stores/${store.slug}/products/${draft.id}`)).status).toBe(404);
  });

  it('draft store is not exposed at all, even with published products', async () => {
    const { agent } = await registerMerchant();
    const store = await createStore(agent, { slug: 'draft-shop', status: 'DRAFT' });
    const product = await createProduct(agent, { status: 'PUBLISHED' });
    expect((await api().get(`/api/v1/public/stores/${store.slug}`)).status).toBe(404);
    expect((await api().get(`/api/v1/public/stores/${store.slug}/products`)).status).toBe(404);
    expect((await api().get(`/api/v1/public/stores/${store.slug}/products/${product.id}`)).status).toBe(404);
    expect((await api().get('/api/v1/public/stores/no-such-store')).status).toBe(404);
  });
});

describe('health', () => {
  it('reports ok with database check', async () => {
    const res = await api().get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'ok' });
  });
});
