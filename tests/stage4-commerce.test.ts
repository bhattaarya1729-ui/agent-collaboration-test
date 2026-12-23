import { beforeEach, describe, expect, it } from 'vitest';
import { api, createProduct, createStore, migratorQuery, registerMerchant, resetDb } from './helpers.js';
import { releaseExpiredReservations } from '../src/modules/commerce/routes.js';

beforeEach(resetDb);

const address = {
  line1: '12 MG Road', city: 'Ayodhya', state: 'Uttar Pradesh', pincode: '224001',
};

async function merchantWithVariant(productOverrides: Record<string, unknown> = {}, variantOverrides: Record<string, unknown> = {}) {
  const { agent, body } = await registerMerchant();
  const store = await createStore(agent);
  const product = await createProduct(agent, {
    purchaseType: 'BOTH', wholesalePricePaise: 8000, minOrderQty: 5, taxRateBps: 1800,
    variants: [{ name: 'Standard', sku: `VAR-${Math.random().toString(36).slice(2, 8)}`, pricePaise: 10000, wholesalePricePaise: 7500, stock: 20, ...variantOverrides }],
    ...productOverrides,
  }) as { id: string; variants: Array<{ id: string; sku: string }> };
  return { agent, tenantId: body.tenant.id, store, product, variant: product.variants[0]! };
}

async function makeCart(slug: string, body: Record<string, unknown> = {}) {
  const res = await api().post(`/api/v1/public/stores/${slug}/carts`).send(body);
  expect(res.status).toBe(201);
  return { cart: res.body.cart, token: res.body.cartToken as string };
}

const addItem = (token: string, variantId: string, quantity: number) =>
  api().post('/api/v1/public/carts/items').set('x-cart-token', token).send({ variantId, quantity });

const checkout = (token: string, overrides: Record<string, unknown> = {}, key?: string) => {
  let req = api().post('/api/v1/checkout').set('x-cart-token', token);
  if (key) req = req.set('idempotency-key', key);
  return req.send({
    customer: { name: 'Guest Buyer', email: 'guest@example.com', phone: '9876543210' },
    shippingAddress: address,
    paymentMethod: 'COD',
    ...overrides,
  });
};

describe('customers', () => {
  it('CRUD, GSTIN validation/normalization, duplicate email 409, cross-tenant 404', async () => {
    const { agent } = await registerMerchant();
    const created = await agent.post('/api/v1/customers').send({
      name: 'Sharma Traders', email: 'Sharma@Example.com', gstin: '09abcde1234f1z5',
      customerType: 'WHOLESALE',
    });
    expect(created.status).toBe(201);
    expect(created.body.customer.email).toBe('sharma@example.com');
    expect(created.body.customer.gstin).toBe('09ABCDE1234F1Z5');

    const dup = await agent.post('/api/v1/customers').send({ name: 'Copy', email: 'sharma@example.com' });
    expect(dup.status).toBe(409);
    const badGstin = await agent.post('/api/v1/customers').send({ name: 'Bad', gstin: 'NOT-A-GSTIN' });
    expect(badGstin.status).toBe(400);
    // Multiple customers without email are allowed.
    expect((await agent.post('/api/v1/customers').send({ name: 'No Email 1' })).status).toBe(201);
    expect((await agent.post('/api/v1/customers').send({ name: 'No Email 2' })).status).toBe(201);

    const list = await agent.get('/api/v1/customers?customerType=WHOLESALE');
    expect(list.body.customers).toHaveLength(1);

    const other = await registerMerchant();
    const cross = await other.agent.get(`/api/v1/customers/${created.body.customer.id}`);
    expect(cross.status).toBe(404);
    const crossPatch = await other.agent.patch(`/api/v1/customers/${created.body.customer.id}`).send({ name: 'Hijack' });
    expect(crossPatch.status).toBe(404);
  });

  it('STAFF can create/update but not delete customers', async () => {
    const { agent } = await registerMerchant();
    const invite = await agent.post('/api/v1/invitations').send({ email: 'staff@example.com', role: 'STAFF' });
    expect(invite.status).toBe(201);
    const { tokenFromMail } = await import('./helpers.js');
    const staff = (await import('supertest')).default.agent((await import('./helpers.js')).app);
    const accept = await staff.post('/api/v1/invitations/accept').send({
      token: tokenFromMail('staff@example.com'), name: 'Staff One', password: 'correct-horse-battery',
    });
    expect(accept.status).toBe(201);
    const created = await staff.post('/api/v1/customers').send({ name: 'By Staff' });
    expect(created.status).toBe(201);
    const del = await staff.delete(`/api/v1/customers/${created.body.customer.id}`);
    expect(del.status).toBe(403);
  });
});

describe('cart pricing rules', () => {
  it('retail vs wholesale by customer type and min qty; totals + tax server-side', async () => {
    const { store, variant } = await merchantWithVariant();
    // Retail cart: retail price even above min qty.
    const retail = await makeCart(store.slug);
    let res = await addItem(retail.token, variant.id, 10);
    expect(res.status).toBe(201);
    expect(res.body.cart.items[0].unitPricePaise).toBe(10000);
    expect(res.body.cart.items[0].purchaseTypeApplied).toBe('RETAIL');
    expect(res.body.cart.subtotalPaise).toBe(100000);
    expect(res.body.cart.taxPaise).toBe(18000);
    expect(res.body.cart.totalPaise).toBe(118000);

    // Wholesale cart below min qty on BOTH product: retail price.
    const wholesale = await makeCart(store.slug, { customerType: 'WHOLESALE' });
    res = await addItem(wholesale.token, variant.id, 3);
    expect(res.body.cart.items[0].purchaseTypeApplied).toBe('RETAIL');
    // Reach min qty: variant wholesale override applies to whole line.
    const itemId = res.body.cart.items[0].itemId;
    res = await api().patch(`/api/v1/public/carts/items/${itemId}`)
      .set('x-cart-token', wholesale.token).send({ quantity: 5 });
    expect(res.body.cart.items[0].unitPricePaise).toBe(7500);
    expect(res.body.cart.items[0].purchaseTypeApplied).toBe('WHOLESALE');
    expect(res.body.cart.subtotalPaise).toBe(37500);
    expect(res.body.cart.taxPaise).toBe(6750);
  });

  it('ENQUIRY_ONLY and WHOLESALE-only rules; min-qty enforcement', async () => {
    const { agent, store } = await merchantWithVariant();
    const enquiry = await createProduct(agent, {
      purchaseType: 'ENQUIRY_ONLY',
      variants: [{ name: 'V', sku: 'ENQ-1', pricePaise: 5000, stock: 5 }],
    }) as { variants: Array<{ id: string }> };
    const wholesaleOnly = await createProduct(agent, {
      purchaseType: 'WHOLESALE', wholesalePricePaise: 4000, minOrderQty: 10,
      variants: [{ name: 'V', sku: 'WHO-1', pricePaise: 5000, stock: 50 }],
    }) as { variants: Array<{ id: string }> };

    const retail = await makeCart(store.slug);
    expect((await addItem(retail.token, enquiry.variants[0]!.id, 1)).status).toBe(400);
    expect((await addItem(retail.token, wholesaleOnly.variants[0]!.id, 20)).status).toBe(400);

    const wholesale = await makeCart(store.slug, { customerType: 'WHOLESALE' });
    expect((await addItem(wholesale.token, wholesaleOnly.variants[0]!.id, 5)).status).toBe(400);
    const ok = await addItem(wholesale.token, wholesaleOnly.variants[0]!.id, 10);
    expect(ok.status).toBe(201);
    // No variant wholesale: product wholesale fallback.
    expect(ok.body.cart.items[0].unitPricePaise).toBe(4000);
  });

  it('client-sent prices rejected; unknown/expired cart token 404; remove item', async () => {
    const { store, variant } = await merchantWithVariant();
    const { token } = await makeCart(store.slug);
    const forged = await api().post('/api/v1/public/carts/items')
      .set('x-cart-token', token)
      .send({ variantId: variant.id, quantity: 1, unitPricePaise: 1 });
    expect(forged.status).toBe(400);
    expect((await api().get('/api/v1/public/carts').set('x-cart-token', 'bogus')).status).toBe(404);

    const added = await addItem(token, variant.id, 2);
    const itemId = added.body.cart.items[0].itemId;
    const removed = await api().delete(`/api/v1/public/carts/items/${itemId}`).set('x-cart-token', token);
    expect(removed.body.cart.items).toHaveLength(0);
    expect(removed.body.cart.totalPaise).toBe(0);

    await migratorQuery("UPDATE carts SET expires_at = now() - interval '1 day'");
    expect((await api().get('/api/v1/public/carts').set('x-cart-token', token)).status).toBe(404);
  });
});

describe('checkout and orders', () => {
  it('checkout snapshots, tax totals, order number, stock reservation, tracking', async () => {
    const { agent, store, product, variant } = await merchantWithVariant();
    const { token } = await makeCart(store.slug, { customerType: 'WHOLESALE' });
    await addItem(token, variant.id, 5);
    const res = await checkout(token, {
      customer: { name: 'Sharma Traders', email: 'sharma@example.com', gstin: '09ABCDE1234F1Z5', customerType: 'WHOLESALE' },
    });
    expect(res.status).toBe(201);
    const order = res.body.order;
    expect(order.orderNumber).toBe('ORD-000001');
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(order.subtotalPaise).toBe(37500);
    expect(order.taxPaise).toBe(6750);
    expect(order.totalPaise).toBe(44250);
    expect(order.items[0].unitPricePaise).toBe(7500);
    expect(order.items[0].purchaseTypeApplied).toBe('WHOLESALE');
    expect(order.items[0].taxRateBps).toBe(1800);
    expect(res.body.trackingToken).toBeTruthy();

    // Stock reserved: available drops 20 -> 15, movement recorded.
    const movements = await agent.get(`/api/v1/products/${product.id}/variants/${variant.id}/movements`);
    expect(movements.body.movements[0].reason).toBe('RESERVATION');
    expect(movements.body.movements[0].delta).toBe(-5);
    const prod = await agent.get(`/api/v1/products/${product.id}`);
    expect(prod.body.product.variants[0].stock).toBe(15);

    // Snapshot survives product rename + price change.
    await agent.patch(`/api/v1/products/${product.id}`).send({ name: 'Renamed', pricePaise: 1, wholesalePricePaise: 1 });
    const fetched = await agent.get(`/api/v1/orders/${order.id}`);
    expect(fetched.body.order.items[0].productName).not.toBe('Renamed');
    expect(fetched.body.order.items[0].unitPricePaise).toBe(7500);

    // Public tracking: correct token works, wrong token / no token 404/400.
    const track = await api().get(
      `/api/v1/public/stores/${store.slug}/orders/ORD-000001?token=${encodeURIComponent(res.body.trackingToken)}`,
    );
    expect(track.status).toBe(200);
    expect(track.body.order.status).toBe('PENDING_PAYMENT');
    expect(track.body.order.totalPaise).toBe(44250);
    const wrong = await api().get(`/api/v1/public/stores/${store.slug}/orders/ORD-000001?token=${store.tenantId}.wrongsecretwrongsecret`);
    expect(wrong.status).toBe(404);
    // Cart is converted: reuse fails.
    expect((await checkout(token)).status).toBe(404);
  });

  it('idempotency: same key returns same order, stock deducted once', async () => {
    const { store, variant } = await merchantWithVariant();
    const { token } = await makeCart(store.slug);
    await addItem(token, variant.id, 2);
    const first = await checkout(token, {}, 'checkout-key-1');
    expect(first.status).toBe(201);
    const replay = await checkout(token, {}, 'checkout-key-1');
    expect(replay.status).toBe(200);
    expect(replay.body.order.id).toBe(first.body.order.id);
    expect(replay.body.trackingToken).toBeNull();
    const rows = await migratorQuery<{ stock: number }>('SELECT stock FROM product_variants WHERE id = $1', [variant.id]);
    expect(rows[0]!.stock).toBe(18);
  });

  it('oversell concurrency: parallel checkouts for last unit, exactly one succeeds', async () => {
    const { store, variant } = await merchantWithVariant({}, { stock: 1 });
    const carts = await Promise.all([makeCart(store.slug), makeCart(store.slug), makeCart(store.slug)]);
    for (const c of carts) await addItem(c.token, variant.id, 1);
    const results = await Promise.all(carts.map((c, i) => checkout(c.token, {}, `race-${i}`)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409]);
    const rows = await migratorQuery<{ stock: number }>('SELECT stock FROM product_variants WHERE id = $1', [variant.id]);
    expect(rows[0]!.stock).toBe(0);
    const orders = await migratorQuery('SELECT id FROM orders');
    expect(orders).toHaveLength(1);
  });

  it('state machine, confirm consumes, cancel restocks, invalid transitions 409', async () => {
    const { agent, store, variant } = await merchantWithVariant();
    const { token } = await makeCart(store.slug);
    await addItem(token, variant.id, 4);
    const placed = await checkout(token);
    const id = placed.body.order.id;

    expect((await agent.patch(`/api/v1/orders/${id}/status`).send({ status: 'SHIPPED' })).status).toBe(409);
    expect((await agent.patch(`/api/v1/orders/${id}/status`).send({ status: 'DELIVERED' })).status).toBe(409);

    const confirmed = await agent.patch(`/api/v1/orders/${id}/status`).send({ status: 'CONFIRMED' });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.order.confirmedAt).toBeTruthy();
    const sale = await migratorQuery("SELECT delta FROM inventory_movements WHERE reason = 'SALE'");
    expect(sale).toHaveLength(1);

    const cancelled = await agent.patch(`/api/v1/orders/${id}/status`).send({ status: 'CANCELLED' });
    expect(cancelled.status).toBe(200);
    const rows = await migratorQuery<{ stock: number }>('SELECT stock FROM product_variants WHERE id = $1', [variant.id]);
    expect(rows[0]!.stock).toBe(20); // fully restocked
    expect((await agent.patch(`/api/v1/orders/${id}/status`).send({ status: 'CONFIRMED' })).status).toBe(409);

    // Full happy path on a second order; order numbers increment per tenant.
    const cart2 = await makeCart(store.slug);
    await addItem(cart2.token, variant.id, 1);
    const second = await checkout(cart2.token);
    expect(second.body.order.orderNumber).toBe('ORD-000002');
    const id2 = second.body.order.id;
    for (const status of ['CONFIRMED', 'SHIPPED', 'DELIVERED']) {
      const r = await agent.patch(`/api/v1/orders/${id2}/status`).send({ status });
      expect(r.status).toBe(200);
      expect(r.body.order.status).toBe(status);
    }
    const list = await agent.get('/api/v1/orders?status=DELIVERED');
    expect(list.body.orders).toHaveLength(1);
  });

  it('cancel from PENDING releases reservation; expiry sweep releases + cancels', async () => {
    const { agent, store, variant } = await merchantWithVariant();
    const c1 = await makeCart(store.slug);
    await addItem(c1.token, variant.id, 3);
    const o1 = await checkout(c1.token);
    await agent.patch(`/api/v1/orders/${o1.body.order.id}/status`).send({ status: 'CANCELLED' });
    let rows = await migratorQuery<{ stock: number }>('SELECT stock FROM product_variants WHERE id = $1', [variant.id]);
    expect(rows[0]!.stock).toBe(20);

    const c2 = await makeCart(store.slug);
    await addItem(c2.token, variant.id, 6);
    const o2 = await checkout(c2.token);
    rows = await migratorQuery<{ stock: number }>('SELECT stock FROM product_variants WHERE id = $1', [variant.id]);
    expect(rows[0]!.stock).toBe(14);
    // Force expiry, run the cron-ready sweep.
    await migratorQuery("UPDATE inventory_reservations SET expires_at = now() - interval '1 minute' WHERE status = 'ACTIVE'");
    await migratorQuery("UPDATE orders SET reservation_expires_at = now() - interval '1 minute' WHERE id = $1", [o2.body.order.id]);
    expect(await releaseExpiredReservations()).toBe(1);
    expect(await releaseExpiredReservations()).toBe(0); // idempotent
    rows = await migratorQuery<{ stock: number }>('SELECT stock FROM product_variants WHERE id = $1', [variant.id]);
    expect(rows[0]!.stock).toBe(20);
    const fetched = await agent.get(`/api/v1/orders/${o2.body.order.id}`);
    expect(fetched.body.order.status).toBe('CANCELLED');
    // Confirming an expired/cancelled order is rejected.
    expect((await agent.patch(`/api/v1/orders/${o2.body.order.id}/status`).send({ status: 'CONFIRMED' })).status).toBe(409);
  });

  it('merchant endpoint expiry trigger + cross-tenant order isolation', async () => {
    const { agent, store, variant } = await merchantWithVariant();
    const { token } = await makeCart(store.slug);
    await addItem(token, variant.id, 2);
    const placed = await checkout(token);
    await migratorQuery("UPDATE orders SET reservation_expires_at = now() - interval '1 minute'");
    const sweep = await agent.post('/api/v1/orders/expire-reservations').send({});
    expect(sweep.body.expired).toBe(1);

    const other = await registerMerchant();
    expect((await other.agent.get(`/api/v1/orders/${placed.body.order.id}`)).status).toBe(404);
    expect((await other.agent.patch(`/api/v1/orders/${placed.body.order.id}/status`).send({ status: 'CONFIRMED' })).status).toBe(404);
    const otherList = await other.agent.get('/api/v1/orders');
    expect(otherList.body.orders).toHaveLength(0);
  });

  it('STAFF can confirm/ship but not cancel/deliver orders', async () => {
    const { agent, store, variant } = await merchantWithVariant();
    const { tokenFromMail, app } = await import('./helpers.js');
    await agent.post('/api/v1/invitations').send({ email: 'ops@example.com', role: 'STAFF' });
    const staff = (await import('supertest')).default.agent(app);
    await staff.post('/api/v1/invitations/accept').send({
      token: tokenFromMail('ops@example.com'), name: 'Ops', password: 'correct-horse-battery',
    });
    const { token } = await makeCart(store.slug);
    await addItem(token, variant.id, 1);
    const placed = await checkout(token);
    const id = placed.body.order.id;
    expect((await staff.patch(`/api/v1/orders/${id}/status`).send({ status: 'CANCELLED' })).status).toBe(403);
    expect((await staff.patch(`/api/v1/orders/${id}/status`).send({ status: 'CONFIRMED' })).status).toBe(200);
    expect((await staff.patch(`/api/v1/orders/${id}/status`).send({ status: 'SHIPPED' })).status).toBe(200);
    expect((await staff.patch(`/api/v1/orders/${id}/status`).send({ status: 'DELIVERED' })).status).toBe(403);
  });

  it('tax rounding half-up per line; GSTIN on store + product taxRateBps additive', async () => {
    const { agent, store } = await merchantWithVariant();
    const patched = await agent.patch('/api/v1/stores/me').send({ gstin: '09abcde1234f1z5' });
    expect(patched.body.store.gstin).toBe('09ABCDE1234F1Z5');
    expect((await agent.patch('/api/v1/stores/me').send({ gstin: 'bad' })).status).toBe(400);

    // 999 paise at 500 bps (5%) = 49.95 -> 50 paise tax.
    const product = await createProduct(agent, {
      taxRateBps: 500, purchaseType: 'RETAIL',
      variants: [{ name: 'V', sku: 'TAX-1', pricePaise: 999, stock: 10 }],
    }) as { taxRateBps: number; variants: Array<{ id: string }> };
    expect(product.taxRateBps).toBe(500);
    const { token } = await makeCart(store.slug);
    const added = await addItem(token, product.variants[0]!.id, 1);
    expect(added.body.cart.taxPaise).toBe(50);
    expect(added.body.cart.totalPaise).toBe(1049);
  });
});
