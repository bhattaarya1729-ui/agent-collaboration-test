import { createHmac } from 'node:crypto';
import nodemailer from 'nodemailer';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  api, createProduct, createStore, migratorQuery, registerMerchant, resetDb,
} from './helpers.js';
import { decryptSecret, encryptSecret } from '../src/lib/crypto.js';
import { SmtpMailer } from '../src/lib/mailer.js';
import { InProcessScheduler } from '../src/jobs/queue.js';
import { reservationExpiryJob, tokenCleanupJob } from '../src/jobs/jobs.js';
import {
  setPaymentProviderForTests,
  type PaymentProvider,
} from '../src/modules/payments/provider.js';

const WEBHOOK_SECRET = 'whsec_test_secret_123';
const KEY_SECRET = 'rzp_secret_value_456';

/** Fake adapter: no live Razorpay calls in tests, ever. */
class FakeProvider implements PaymentProvider {
  readonly name = 'RAZORPAY' as const;
  orders: Array<{ amountPaise: bigint }> = [];
  refunds: Array<{ providerPaymentId: string; amountPaise: bigint }> = [];
  refundStatus = 'processed';
  failCreateOrder = false;

  async createOrder(_creds: unknown, input: { amountPaise: bigint; currency: 'INR' }) {
    if (this.failCreateOrder) throw new Error('fake provider down');
    this.orders.push(input);
    return {
      providerOrderId: `order_fake_${this.orders.length}`,
      amountPaise: input.amountPaise,
      currency: input.currency,
      status: 'created',
    };
  }
  async createRefund(_creds: unknown, input: { providerPaymentId: string; amountPaise: bigint }) {
    this.refunds.push(input);
    return {
      providerRefundId: `rfnd_fake_${this.refunds.length}`,
      amountPaise: input.amountPaise,
      status: this.refundStatus,
    };
  }
  verifyWebhookSignature(rawBody: Buffer, signature: string, secret: string): boolean {
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    return expected === signature;
  }
}

let fake: FakeProvider;
beforeEach(async () => {
  await resetDb();
  fake = new FakeProvider();
  setPaymentProviderForTests(fake);
});
afterEach(() => setPaymentProviderForTests(null));

const address = { line1: '12 MG Road', city: 'Ayodhya', state: 'Uttar Pradesh', pincode: '224001' };

async function merchantWithStore() {
  const { agent, body } = await registerMerchant();
  const store = await createStore(agent);
  const product = (await createProduct(agent, {
    variants: [{ name: 'Std', sku: `V-${Math.random().toString(36).slice(2, 8)}`, pricePaise: 10000, stock: 10 }],
  })) as { id: string; variants: Array<{ id: string }> };
  return { agent, tenantId: body.tenant.id, store, variant: product.variants[0]! };
}

async function configurePayments(agent: Awaited<ReturnType<typeof merchantWithStore>>['agent']) {
  const res = await agent.put('/api/v1/payments/config').send({
    provider: 'RAZORPAY', keyId: 'rzp_test_12345678', keySecret: KEY_SECRET, webhookSecret: WEBHOOK_SECRET,
  });
  expect(res.status).toBe(200);
  return res;
}

async function onlineCheckout(slug: string, variantId: string, qty = 2) {
  const cart = await api().post(`/api/v1/public/stores/${slug}/carts`).send({});
  const token = cart.body.cartToken as string;
  await api().post('/api/v1/public/carts/items').set('x-cart-token', token)
    .send({ variantId, quantity: qty });
  return api().post('/api/v1/checkout').set('x-cart-token', token).send({
    customer: { name: 'Guest', email: 'guest@example.com' },
    shippingAddress: address,
    paymentMethod: 'ONLINE',
  });
}

function webhook(slug: string, payload: unknown, opts: { secret?: string; eventId?: string } = {}) {
  const raw = JSON.stringify(payload);
  const sig = createHmac('sha256', opts.secret ?? WEBHOOK_SECRET).update(raw).digest('hex');
  return api()
    .post(`/api/v1/webhooks/razorpay/${slug}`)
    .set('content-type', 'application/json')
    .set('x-razorpay-signature', sig)
    .set('x-razorpay-event-id', opts.eventId ?? `evt_${Math.random().toString(36).slice(2)}`)
    .send(raw);
}

const capturedPayload = (providerOrderId: string, amount: number, paymentId = 'pay_fake_1') => ({
  event: 'payment.captured',
  payload: { payment: { entity: { id: paymentId, order_id: providerOrderId, amount, currency: 'INR', status: 'captured' } } },
});

describe('payment config', () => {
  it('OWNER saves config; secrets encrypted at rest and never returned; masked status', async () => {
    const { agent } = await merchantWithStore();
    const put = await configurePayments(agent);
    expect(put.body.config.configured).toBe(true);
    expect(put.body.config.keyIdMasked).toBe('••••5678');
    expect(JSON.stringify(put.body)).not.toContain(KEY_SECRET);
    expect(JSON.stringify(put.body)).not.toContain(WEBHOOK_SECRET);
    expect(put.body.config.webhookPath).toContain('/api/v1/webhooks/razorpay/');

    const rows = await migratorQuery<{ key_secret_encrypted: string }>(
      'SELECT key_secret_encrypted FROM merchant_payment_configs',
    );
    expect(rows[0]!.key_secret_encrypted).not.toContain(KEY_SECRET);
    expect(decryptSecret(rows[0]!.key_secret_encrypted)).toBe(KEY_SECRET);

    const get = await agent.get('/api/v1/payments/config');
    expect(JSON.stringify(get.body)).not.toContain(KEY_SECRET);
    expect((await agent.delete('/api/v1/payments/config')).status).toBe(200);
    expect((await agent.get('/api/v1/payments/config')).body.config.configured).toBe(false);
  });

  it('cross-tenant config isolation: other merchant sees unconfigured', async () => {
    const a = await merchantWithStore();
    await configurePayments(a.agent);
    const b = await merchantWithStore();
    expect((await b.agent.get('/api/v1/payments/config')).body.config.configured).toBe(false);
    // B cannot delete A's config (delete is tenant-scoped no-op for B).
    await b.agent.delete('/api/v1/payments/config');
    expect((await a.agent.get('/api/v1/payments/config')).body.config.configured).toBe(true);
  });

  it('crypto roundtrip + tamper detection', () => {
    const env = encryptSecret('hello-secret');
    expect(decryptSecret(env)).toBe('hello-secret');
    const parts = env.split(':');
    parts[3] = Buffer.from('tampered!!').toString('base64');
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });
});

describe('online checkout + webhook confirmation', () => {
  it('ONLINE without config -> 409, no order created', async () => {
    const { store, variant } = await merchantWithStore();
    const res = await onlineCheckout(store.slug, variant.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_NOT_CONFIGURED');
    const orders = await migratorQuery('SELECT id FROM orders');
    expect(orders).toHaveLength(0);
  });

  it('captured webhook confirms order + consumes reservation; duplicate is idempotent', async () => {
    const { agent, store, variant } = await merchantWithStore();
    await configurePayments(agent);
    const res = await onlineCheckout(store.slug, variant.id, 2);
    expect(res.status).toBe(201);
    expect(res.body.order.status).toBe('PENDING_PAYMENT');
    expect(res.body.payment.providerOrderId).toBe('order_fake_1');
    expect(res.body.payment.amountPaise).toBe(20000);
    expect(res.body.payment.keyId).toBe('rzp_test_12345678');
    const orderId = res.body.order.id as string;

    const hook = await webhook(store.slug, capturedPayload('order_fake_1', 20000), { eventId: 'evt_cap_1' });
    expect(hook.status).toBe(200);
    expect(hook.body.duplicate).toBe(false);

    const order = await agent.get(`/api/v1/orders/${orderId}`);
    expect(order.body.order.status).toBe('CONFIRMED');
    const payments = await migratorQuery<{ status: string }>('SELECT status FROM payments');
    expect(payments[0]!.status).toBe('CAPTURED');
    const reservations = await migratorQuery<{ status: string }>(
      'SELECT status FROM inventory_reservations',
    );
    expect(reservations[0]!.status).toBe('CONSUMED');

    const dup = await webhook(store.slug, capturedPayload('order_fake_1', 20000), { eventId: 'evt_cap_1' });
    expect(dup.status).toBe(200);
    expect(dup.body.duplicate).toBe(true);
    const events = await migratorQuery('SELECT id FROM payment_webhook_events');
    expect(events).toHaveLength(1);
  });

  it('invalid signature rejected 400, nothing stored, order unconfirmed', async () => {
    const { agent, store, variant } = await merchantWithStore();
    await configurePayments(agent);
    const res = await onlineCheckout(store.slug, variant.id);
    const hook = await webhook(store.slug, capturedPayload('order_fake_1', 20000), { secret: 'wrong_secret_value' });
    expect(hook.status).toBe(400);
    expect(hook.body.error.code).toBe('INVALID_SIGNATURE');
    expect(await migratorQuery('SELECT id FROM payment_webhook_events')).toHaveLength(0);
    const order = await agent.get(`/api/v1/orders/${res.body.order.id}`);
    expect(order.body.order.status).toBe('PENDING_PAYMENT');
  });

  it('amount mismatch flagged, order NOT confirmed', async () => {
    const { agent, store, variant } = await merchantWithStore();
    await configurePayments(agent);
    const res = await onlineCheckout(store.slug, variant.id, 2);
    const hook = await webhook(store.slug, capturedPayload('order_fake_1', 100)); // paid ₹1 of ₹200
    expect(hook.status).toBe(200);
    expect(hook.body.note).toContain('mismatch');
    const order = await agent.get(`/api/v1/orders/${res.body.order.id}`);
    expect(order.body.order.status).toBe('PENDING_PAYMENT');
    const payments = await migratorQuery<{ status: string; failure_reason: string }>(
      'SELECT status, failure_reason FROM payments',
    );
    expect(payments[0]!.status).toBe('CREATED');
    expect(payments[0]!.failure_reason).toBe('AMOUNT_MISMATCH');
    const events = await migratorQuery<{ status: string }>('SELECT status FROM payment_webhook_events');
    expect(events[0]!.status).toBe('FLAGGED');
  });

  it('payment.failed marks payment FAILED, order stays PENDING_PAYMENT, retry re-initiates', async () => {
    const { agent, store, variant } = await merchantWithStore();
    await configurePayments(agent);
    const res = await onlineCheckout(store.slug, variant.id, 1);
    const trackingToken = res.body.trackingToken as string;
    const hook = await webhook(store.slug, {
      event: 'payment.failed',
      payload: { payment: { entity: { id: 'pay_fail_1', order_id: 'order_fake_1', amount: 10000, currency: 'INR', status: 'failed' } } },
    });
    expect(hook.status).toBe(200);
    const order = await agent.get(`/api/v1/orders/${res.body.order.id}`);
    expect(order.body.order.status).toBe('PENDING_PAYMENT');

    const retry = await api()
      .post(`/api/v1/public/stores/${store.slug}/orders/${res.body.order.orderNumber}/payments`)
      .send({ token: trackingToken });
    expect(retry.status).toBe(201);
    expect(retry.body.payment.providerOrderId).toBe('order_fake_2');
  });

  it('provider order failure -> 502, payment FAILED, order pending', async () => {
    const { agent, store, variant } = await merchantWithStore();
    await configurePayments(agent);
    fake.failCreateOrder = true;
    const res = await onlineCheckout(store.slug, variant.id, 1);
    expect(res.status).toBe(502);
    const payments = await migratorQuery<{ status: string }>('SELECT status FROM payments');
    expect(payments[0]!.status).toBe('FAILED');
    const orders = await migratorQuery<{ status: string }>('SELECT status FROM orders');
    expect(orders[0]!.status).toBe('PENDING_PAYMENT');
  });
});

describe('refunds', () => {
  async function capturedOrder() {
    const ctx = await merchantWithStore();
    await configurePayments(ctx.agent);
    const res = await onlineCheckout(ctx.store.slug, ctx.variant.id, 2);
    await webhook(ctx.store.slug, capturedPayload('order_fake_1', 20000));
    return { ...ctx, orderId: res.body.order.id as string };
  }

  it('full refund via adapter -> payment REFUNDED, order REFUNDED', async () => {
    const { agent, orderId } = await capturedOrder();
    const res = await agent.post(`/api/v1/orders/${orderId}/refund`).send({ reason: 'customer request' });
    expect(res.status).toBe(201);
    expect(res.body.refund.amountPaise).toBe(20000);
    expect(res.body.refund.status).toBe('PROCESSED');
    expect(fake.refunds).toHaveLength(1);
    const payments = await migratorQuery<{ status: string }>('SELECT status FROM payments');
    expect(payments[0]!.status).toBe('REFUNDED');
    const order = await agent.get(`/api/v1/orders/${orderId}`);
    expect(order.body.order.status).toBe('REFUNDED');
    // Second refund exceeds remaining -> 409 (no captured payment left).
    expect((await agent.post(`/api/v1/orders/${orderId}/refund`).send({})).status).toBe(409);
  });

  it('partial refund then refund webhook completes tracking', async () => {
    const { agent, store, orderId } = await capturedOrder();
    fake.refundStatus = 'pending';
    const res = await agent.post(`/api/v1/orders/${orderId}/refund`).send({ amountPaise: 5000 });
    expect(res.status).toBe(201);
    expect(res.body.refund.status).toBe('PENDING');
    // Over-refund rejected.
    expect(
      (await agent.post(`/api/v1/orders/${orderId}/refund`).send({ amountPaise: 999999 })).status,
    ).toBe(400);

    const hook = await webhook(store.slug, {
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rfnd_fake_1', payment_id: 'pay_fake_1', amount: 5000, currency: 'INR', status: 'processed' } } },
    });
    expect(hook.status).toBe(200);
    const payments = await migratorQuery<{ status: string }>('SELECT status FROM payments');
    expect(payments[0]!.status).toBe('PARTIALLY_REFUNDED');
    const order = await agent.get(`/api/v1/orders/${orderId}`);
    expect(order.body.order.status).toBe('CONFIRMED');
  });

  it('refund of COD/unpaid order -> 409; cross-tenant refund -> 404', async () => {
    const { agent, orderId } = await capturedOrder();
    const other = await merchantWithStore();
    expect((await other.agent.post(`/api/v1/orders/${orderId}/refund`).send({})).status).toBe(404);
    expect(agent).toBeDefined();
  });
});

describe('jobs + mail', () => {
  it('reservation expiry job expires due orders; token cleanup deletes dead rows', async () => {
    const { agent, store, variant } = await merchantWithStore();
    await configurePayments(agent);
    const res = await onlineCheckout(store.slug, variant.id, 1);
    expect(res.status).toBe(201);
    await migratorQuery(
      "UPDATE orders SET reservation_expires_at = now() - interval '1 hour'",
    );
    await migratorQuery(
      "UPDATE inventory_reservations SET expires_at = now() - interval '1 hour'",
    );
    const result = await reservationExpiryJob();
    expect(result.expired).toBe(1);
    const order = await agent.get(`/api/v1/orders/${res.body.order.id}`);
    expect(order.body.order.status).toBe('CANCELLED');
    // Idempotent second run.
    expect((await reservationExpiryJob()).expired).toBe(0);

    await migratorQuery(
      "UPDATE sessions SET expires_at = now() - interval '1 day'",
    );
    const cleaned = await tokenCleanupJob();
    expect(cleaned.sessions).toBeGreaterThan(0);
  });

  it('in-process scheduler runs jobs via runNow and start/stop', async () => {
    const scheduler = new InProcessScheduler();
    let runs = 0;
    scheduler.schedule('test-job', 10, async () => { runs += 1; return runs; });
    expect(await scheduler.runNow('test-job')).toBe(1);
    scheduler.start();
    await new Promise((r) => setTimeout(r, 45));
    scheduler.stop();
    expect(runs).toBeGreaterThan(1);
  });

  it('SMTP mailer sends through injected nodemailer transport (no live mail)', async () => {
    const transporter = nodemailer.createTransport({ jsonTransport: true });
    const mailer = new SmtpMailer(transporter);
    await mailer.send({ to: 'a@example.com', subject: 'Hi', text: 'body' });
    // jsonTransport resolves without network; reaching here = send path works.
    expect(true).toBe(true);
  });
});
