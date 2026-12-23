import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  api, app, clearMail, createProduct, createStore, registerMerchant, resetDb, tokenFromMail,
} from './helpers.js';

beforeEach(async () => {
  await resetDb();
  clearMail();
});

type Agent = ReturnType<typeof request.agent>;

async function inviteStaff(owner: Agent, email: string) {
  const created = await owner.post('/api/v1/invitations').send({ email, role: 'STAFF' });
  expect(created.status).toBe(201);
  const token = tokenFromMail(email);
  const agent = request.agent(app);
  const accepted = await agent
    .post('/api/v1/invitations/accept')
    .send({ token, name: 'Staff User', password: 'staff-password-1' });
  expect(accepted.status).toBe(201);
  return agent;
}

describe('categories', () => {
  it('CRUD with slug auto-derive, duplicate slug 409, delete unassigns products', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);

    const created = await agent.post('/api/v1/categories').send({ name: 'Pooja Essentials' });
    expect(created.status).toBe(201);
    expect(created.body.category.slug).toBe('pooja-essentials');
    expect(created.body.category.status).toBe('PUBLISHED');
    const catId = created.body.category.id;

    const dup = await agent.post('/api/v1/categories').send({ name: 'Other', slug: 'pooja-essentials' });
    expect(dup.status).toBe(409);

    const product = await createProduct(agent, { categoryId: catId });
    expect((product as { categoryId?: string }).categoryId).toBe(catId);

    const list = await agent.get('/api/v1/categories');
    expect(list.body.categories).toHaveLength(1);

    const patched = await agent.patch(`/api/v1/categories/${catId}`).send({ sortOrder: 5, status: 'DRAFT' });
    expect(patched.status).toBe(200);
    expect(patched.body.category.sortOrder).toBe(5);

    const del = await agent.delete(`/api/v1/categories/${catId}`);
    expect(del.status).toBe(200);
    const after = await agent.get(`/api/v1/products/${product.id}`);
    expect(after.body.product.categoryId).toBeNull();
    expect(after.body.product.category).toBeNull();
  });

  it('rejects parent cycles and depth beyond 5', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);
    const a = (await agent.post('/api/v1/categories').send({ name: 'A' })).body.category;
    const b = (await agent.post('/api/v1/categories').send({ name: 'B', parentId: a.id })).body.category;

    const cycle = await agent.patch(`/api/v1/categories/${a.id}`).send({ parentId: b.id });
    expect(cycle.status).toBe(400);
    const self = await agent.patch(`/api/v1/categories/${a.id}`).send({ parentId: a.id });
    expect(self.status).toBe(400);

    // Chain to depth 5 is allowed, depth 6 rejected.
    let parentId = b.id;
    for (const name of ['C', 'D', 'E']) {
      const res = await agent.post('/api/v1/categories').send({ name, parentId });
      expect(res.status).toBe(201);
      parentId = res.body.category.id;
    }
    const tooDeep = await agent.post('/api/v1/categories').send({ name: 'F', parentId });
    expect(tooDeep.status).toBe(400);
  });

  it('cross-tenant category access is 404 and assignment is rejected', async () => {
    const one = await registerMerchant();
    await createStore(one.agent);
    const cat = (await one.agent.post('/api/v1/categories').send({ name: 'Secret Cat' })).body.category;

    const two = await registerMerchant();
    await createStore(two.agent);
    expect((await two.agent.get(`/api/v1/categories/${cat.id}`)).status).toBe(404);
    expect((await two.agent.patch(`/api/v1/categories/${cat.id}`).send({ name: 'X' })).status).toBe(404);
    expect((await two.agent.delete(`/api/v1/categories/${cat.id}`)).status).toBe(404);
    expect((await two.agent.get('/api/v1/categories')).body.categories).toEqual([]);

    const assign = await two.agent
      .post('/api/v1/products')
      .send({ name: 'P', sku: 'P-1', pricePaise: 100, categoryId: cat.id });
    expect(assign.status).toBe(404);

    const parent = await two.agent.post('/api/v1/categories').send({ name: 'Kid', parentId: cat.id });
    expect(parent.status).toBe(404);
  });

  it('STAFF can read but not write categories', async () => {
    const { agent: owner } = await registerMerchant();
    await createStore(owner);
    const staff = await inviteStaff(owner, 'cat-staff@example.com');
    expect((await staff.get('/api/v1/categories')).status).toBe(200);
    expect((await staff.post('/api/v1/categories').send({ name: 'Nope' })).status).toBe(403);
  });
});

describe('variants full CRUD + inventory movements', () => {
  it('create/patch/delete variant; stock changes write movement ledger', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);
    const product = await createProduct(agent, {
      variants: [{ name: 'Small', sku: 'V-S', pricePaise: 5000, stock: 10 }],
    });
    const variantId = (product as { variants: { id: string }[] }).variants[0]!.id;

    let movements = await agent.get(`/api/v1/products/${product.id}/variants/${variantId}/movements`);
    expect(movements.status).toBe(200);
    expect(movements.body.movements).toHaveLength(1);
    expect(movements.body.movements[0]).toMatchObject({ delta: 10, reason: 'INITIAL' });

    const added = await agent
      .post(`/api/v1/products/${product.id}/variants`)
      .send({ name: 'Large', sku: 'V-L', pricePaise: 9000, stock: 3 });
    expect(added.status).toBe(201);

    const patched = await agent
      .patch(`/api/v1/products/${product.id}/variants/${variantId}`)
      .send({ stock: 25, stockReason: 'RESTOCK' });
    expect(patched.status).toBe(200);
    expect(patched.body.variant.stock).toBe(25);

    movements = await agent.get(`/api/v1/products/${product.id}/variants/${variantId}/movements`);
    expect(movements.body.movements).toHaveLength(2);
    expect(movements.body.movements[0]).toMatchObject({ delta: 15, reason: 'RESTOCK' });

    // No-op stock patch writes no movement.
    await agent.patch(`/api/v1/products/${product.id}/variants/${variantId}`).send({ stock: 25 });
    movements = await agent.get(`/api/v1/products/${product.id}/variants/${variantId}/movements`);
    expect(movements.body.movements).toHaveLength(2);

    // Negative stock rejected.
    const neg = await agent
      .patch(`/api/v1/products/${product.id}/variants/${variantId}`)
      .send({ stock: -1 });
    expect(neg.status).toBe(400);

    const del = await agent.delete(`/api/v1/products/${product.id}/variants/${added.body.variant.id}`);
    expect(del.status).toBe(200);
  });

  it('SKU uniqueness spans products and variants on create and patch', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);
    const product = await createProduct(agent, { sku: 'MAIN-1' });

    const clashProduct = await agent
      .post(`/api/v1/products/${product.id}/variants`)
      .send({ name: 'V', sku: 'MAIN-1', pricePaise: 100 });
    expect(clashProduct.status).toBe(409);

    const ok = await agent
      .post(`/api/v1/products/${product.id}/variants`)
      .send({ name: 'V', sku: 'V-1', pricePaise: 100 });
    expect(ok.status).toBe(201);
    const other = await createProduct(agent, { sku: 'MAIN-2' });
    const clashPatch = await agent
      .patch(`/api/v1/products/${product.id}/variants/${ok.body.variant.id}`)
      .send({ sku: 'MAIN-2' });
    expect(clashPatch.status).toBe(409);
    expect(other.sku).toBe('MAIN-2');
  });

  it('cross-tenant variant access 404; STAFF cannot delete variant', async () => {
    const one = await registerMerchant();
    await createStore(one.agent);
    const product = await createProduct(one.agent, {
      variants: [{ name: 'S', sku: 'X-1', pricePaise: 100, stock: 1 }],
    });
    const variantId = (product as { variants: { id: string }[] }).variants[0]!.id;

    const two = await registerMerchant();
    await createStore(two.agent);
    expect(
      (await two.agent.patch(`/api/v1/products/${product.id}/variants/${variantId}`).send({ stock: 9 })).status,
    ).toBe(404);
    expect(
      (await two.agent.get(`/api/v1/products/${product.id}/variants/${variantId}/movements`)).status,
    ).toBe(404);

    const staff = await inviteStaff(one.agent, 'var-staff@example.com');
    expect((await staff.delete(`/api/v1/products/${product.id}/variants/${variantId}`)).status).toBe(403);
    expect(
      (await staff.patch(`/api/v1/products/${product.id}/variants/${variantId}`).send({ stock: 2 })).status,
    ).toBe(200);
  });
});

describe('retail/wholesale pricing', () => {
  it('defaults, wholesale<=retail rule on product and variant, merged-state patch check', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);

    const plain = await createProduct(agent);
    expect((plain as { purchaseType?: string }).purchaseType).toBe('BOTH');
    expect((plain as { minOrderQty?: number }).minOrderQty).toBe(1);
    expect((plain as { wholesalePricePaise?: unknown }).wholesalePricePaise).toBeNull();

    const bad = await agent.post('/api/v1/products').send({
      name: 'Bad', sku: 'BAD-1', pricePaise: 1000, wholesalePricePaise: 2000,
    });
    expect(bad.status).toBe(400);

    const good = await agent.post('/api/v1/products').send({
      name: 'Bulk Rice', sku: 'RICE-1', pricePaise: 10000, wholesalePricePaise: 8000,
      purchaseType: 'WHOLESALE', minOrderQty: 25,
      variants: [{ name: '25kg', sku: 'RICE-25', pricePaise: 9000, wholesalePricePaise: 9500 }],
    });
    expect(good.status).toBe(400); // variant wholesale > variant retail

    const ok = await agent.post('/api/v1/products').send({
      name: 'Bulk Rice', sku: 'RICE-1', pricePaise: 10000, wholesalePricePaise: 8000,
      purchaseType: 'WHOLESALE', minOrderQty: 25,
    });
    expect(ok.status).toBe(201);
    expect(ok.body.product.wholesalePricePaise).toBe(8000);
    expect(ok.body.product.minOrderQty).toBe(25);

    // Lowering retail below existing wholesale is rejected (merged state).
    const badPatch = await agent.patch(`/api/v1/products/${ok.body.product.id}`).send({ pricePaise: 7000 });
    expect(badPatch.status).toBe(400);
    const goodPatch = await agent
      .patch(`/api/v1/products/${ok.body.product.id}`)
      .send({ pricePaise: 7000, wholesalePricePaise: 6000, purchaseType: 'ENQUIRY_ONLY' });
    expect(goodPatch.status).toBe(200);
    expect(goodPatch.body.product.purchaseType).toBe('ENQUIRY_ONLY');
  });
});

describe('search and filters', () => {
  it('merchant search by name/SKU substring, status + category filters', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);
    const cat = (await agent.post('/api/v1/categories').send({ name: 'Lighting' })).body.category;
    await createProduct(agent, { name: 'Brass Diya', sku: 'DIYA-1', categoryId: cat.id });
    await createProduct(agent, { name: 'Steel Lamp', sku: 'LAMP-1', status: 'DRAFT' });

    const byName = await agent.get('/api/v1/products?search=diya');
    expect(byName.body.products.map((p: { sku: string }) => p.sku)).toEqual(['DIYA-1']);
    const bySku = await agent.get('/api/v1/products?search=lamp-');
    expect(bySku.body.products.map((p: { sku: string }) => p.sku)).toEqual(['LAMP-1']);
    const byCategory = await agent.get('/api/v1/products?category=lighting');
    expect(byCategory.body.products).toHaveLength(1);
    const byCategoryId = await agent.get(`/api/v1/products?categoryId=${cat.id}`);
    expect(byCategoryId.body.products).toHaveLength(1);
    const draftOnly = await agent.get('/api/v1/products?status=DRAFT');
    expect(draftOnly.body.products.map((p: { sku: string }) => p.sku)).toEqual(['LAMP-1']);
    // LIKE wildcards in search text match literally, not as patterns.
    const wildcard = await agent.get('/api/v1/products?search=%25');
    expect(wildcard.body.products).toEqual([]);
  });
});

describe('product image metadata', () => {
  it('CRUD, https-only validation, ordering, cross-tenant 404', async () => {
    const { agent } = await registerMerchant();
    await createStore(agent);
    const product = await createProduct(agent);

    const http = await agent
      .post(`/api/v1/products/${product.id}/images`)
      .send({ url: 'http://example.com/a.jpg' });
    expect(http.status).toBe(400);

    const second = await agent
      .post(`/api/v1/products/${product.id}/images`)
      .send({ url: 'https://cdn.example.com/b.jpg', altText: 'B', sortOrder: 2 });
    expect(second.status).toBe(201);
    const first = await agent
      .post(`/api/v1/products/${product.id}/images`)
      .send({ url: 'https://cdn.example.com/a.jpg', sortOrder: 1 });
    expect(first.status).toBe(201);

    const detail = await agent.get(`/api/v1/products/${product.id}`);
    expect(detail.body.product.images.map((i: { altText: string | null }) => i.altText)).toEqual([null, 'B']);

    const patched = await agent
      .patch(`/api/v1/products/${product.id}/images/${first.body.image.id}`)
      .send({ altText: 'A' });
    expect(patched.status).toBe(200);
    expect(patched.body.image.altText).toBe('A');

    const two = await registerMerchant();
    await createStore(two.agent);
    expect(
      (await two.agent.delete(`/api/v1/products/${product.id}/images/${first.body.image.id}`)).status,
    ).toBe(404);

    const del = await agent.delete(`/api/v1/products/${product.id}/images/${first.body.image.id}`);
    expect(del.status).toBe(200);
  });
});

describe('public catalogue', () => {
  it('published categories listed, category filter + search, drafts hidden', async () => {
    const { agent } = await registerMerchant();
    const store = await createStore(agent);
    const cat = (await agent.post('/api/v1/categories').send({ name: 'Lighting' })).body.category;
    await agent.post('/api/v1/categories').send({ name: 'Hidden', status: 'DRAFT' });
    await createProduct(agent, {
      name: 'Brass Diya', sku: 'DIYA-1', categoryId: cat.id,
      purchaseType: 'ENQUIRY_ONLY', wholesalePricePaise: 8000, pricePaise: 10000,
      variants: [{ name: 'Pack', sku: 'DIYA-2', pricePaise: 9000, stock: 5 }],
    });
    await createProduct(agent, { name: 'Draft Lamp', sku: 'LAMP-1', status: 'DRAFT', categoryId: cat.id });

    const cats = await api().get(`/api/v1/public/stores/${store.slug}/categories`);
    expect(cats.status).toBe(200);
    expect(cats.body.categories.map((c: { slug: string }) => c.slug)).toEqual(['lighting']);
    expect(cats.body.categories[0].tenantId).toBeUndefined();

    const filtered = await api().get(`/api/v1/public/stores/${store.slug}/products?category=lighting`);
    expect(filtered.body.products.map((p: { sku: string }) => p.sku)).toEqual(['DIYA-1']);
    expect(filtered.body.products[0].purchaseType).toBe('ENQUIRY_ONLY');
    expect(filtered.body.products[0].wholesalePricePaise).toBe(8000);
    expect(filtered.body.products[0].category).toMatchObject({ slug: 'lighting' });
    expect(filtered.body.products[0].tenantId).toBeUndefined();
    expect(filtered.body.products[0].categoryId).toBeUndefined();

    const draftCat = await api().get(`/api/v1/public/stores/${store.slug}/products?category=hidden`);
    expect(draftCat.body.products).toEqual([]);
    const search = await api().get(`/api/v1/public/stores/${store.slug}/products?search=lamp`);
    expect(search.body.products).toEqual([]); // draft product never leaks via search
    const searchHit = await api().get(`/api/v1/public/stores/${store.slug}/products?search=brass`);
    expect(searchHit.body.products).toHaveLength(1);
  });
});
