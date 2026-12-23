import { beforeEach, describe, expect, it } from 'vitest';
import { api, createProduct, createStore, registerMerchant, resetDb } from './helpers.js';

beforeEach(resetDb);

describe('stores', () => {
  it('creates, reads and updates own store; slug derived from name', async () => {
    const { agent } = await registerMerchant();
    expect((await agent.get('/api/v1/stores/me')).status).toBe(404);
    const created = await agent.post('/api/v1/stores').send({ name: 'Raj Divine Store' });
    expect(created.status).toBe(201);
    expect(created.body.store.slug).toBe('raj-divine-store');
    expect(created.body.store.status).toBe('DRAFT');

    const updated = await agent.patch('/api/v1/stores/me').send({ status: 'PUBLISHED', description: 'Devotional goods' });
    expect(updated.status).toBe(200);
    expect(updated.body.store.status).toBe('PUBLISHED');
    expect((await agent.get('/api/v1/stores/me')).body.store.slug).toBe('raj-divine-store');
  });

  it('enforces one store per tenant and global slug uniqueness', async () => {
    const a = await registerMerchant();
    await createStore(a.agent, { slug: 'taken-slug' });
    expect((await a.agent.post('/api/v1/stores').send({ name: 'Second' })).status).toBe(409);
    const b = await registerMerchant();
    expect((await b.agent.post('/api/v1/stores').send({ name: 'Copy', slug: 'taken-slug' })).status).toBe(409);
  });

  it('validates input and requires auth', async () => {
    const { agent } = await registerMerchant();
    expect((await agent.post('/api/v1/stores').send({ name: 'X', slug: 'Bad Slug!' })).status).toBe(400);
    expect((await api().post('/api/v1/stores').send({ name: 'X' })).status).toBe(401);
    expect((await api().get('/api/v1/stores/me')).status).toBe(401);
  });
});

describe('products', () => {
  it('full CRUD with variants and integer paise', async () => {
    const { agent } = await registerMerchant();
    // Product before store -> 404 with guidance.
    expect((await agent.post('/api/v1/products').send({ name: 'P', sku: 'S1', pricePaise: 100 })).status).toBe(404);
    await createStore(agent);

    const created = await agent.post('/api/v1/products').send({
      name: 'Brass Diya', sku: 'DIYA-1', pricePaise: 49900, compareAtPricePaise: 69900,
      status: 'PUBLISHED',
      variants: [{ name: 'Pack of 2', sku: 'DIYA-2', pricePaise: 89900, stock: 10 }],
    });
    expect(created.status).toBe(201);
    expect(created.body.product.pricePaise).toBe(49900);
    expect(created.body.product.variants[0].stock).toBe(10);
    const id = created.body.product.id as string;

    const list = await agent.get('/api/v1/products');
    expect(list.body.products).toHaveLength(1);
    expect(list.body.pagination.total).toBe(1);

    const patched = await agent.patch(`/api/v1/products/${id}`).send({ pricePaise: 44900, status: 'DRAFT' });
    expect(patched.body.product.pricePaise).toBe(44900);
    expect(patched.body.product.status).toBe('DRAFT');

    expect((await agent.get('/api/v1/products?status=DRAFT')).body.products).toHaveLength(1);
    expect((await agent.get('/api/v1/products?status=PUBLISHED')).body.products).toHaveLength(0);

    expect((await agent.delete(`/api/v1/products/${id}`)).status).toBe(200);
    expect((await agent.get(`/api/v1/products/${id}`)).status).toBe(404);
  });

  it('rejects float/negative paise, duplicate SKU, bad ids; paginates', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);
    expect((await agent.post('/api/v1/products').send({ name: 'P', sku: 'A', pricePaise: 10.5 })).status).toBe(400);
    expect((await agent.post('/api/v1/products').send({ name: 'P', sku: 'A', pricePaise: -5 })).status).toBe(400);
    await createProduct(agent, { sku: 'DUP' });
    expect((await agent.post('/api/v1/products').send({ name: 'P2', sku: 'DUP', pricePaise: 100 })).status).toBe(409);
    expect((await agent.get('/api/v1/products/not-a-uuid')).status).toBe(400);

    for (let i = 0; i < 3; i++) await createProduct(agent);
    const page = await agent.get('/api/v1/products?page=2&pageSize=2');
    expect(page.body.products).toHaveLength(2);
    expect(page.body.pagination).toMatchObject({ page: 2, pageSize: 2, total: 4, totalPages: 2 });
  });

  it('requires auth for product endpoints', async () => {
    expect((await api().get('/api/v1/products')).status).toBe(401);
    expect((await api().post('/api/v1/products').send({})).status).toBe(401);
  });
});
