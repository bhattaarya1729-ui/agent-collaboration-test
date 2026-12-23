import { createHash } from 'node:crypto';
import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { decryptSecret, encryptSecret, maskKeyId } from '../../lib/crypto.js';
import { prisma, withTenantTx, type Tx } from '../../lib/db.js';
import { ApiError, badRequest, conflict, notFound } from '../../lib/errors.js';
import { asyncHandler, paise, parse, slugSchema } from '../../lib/http.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';
import { hashToken } from '../auth/tokens.js';
import { confirmOrderInTx } from '../commerce/routes.js';
import { tenantFromToken } from '../commerce/pricing.js';
import { getPaymentProvider } from './provider.js';
import { initiatePayment, loadCredentials, serializePayment } from './service.js';

/**
 * Stage 5 payments API.
 *
 * - Merchant gateway config: OWNER-only, secrets encrypted at rest and
 *   NEVER returned (masked status only).
 * - Refunds: OWNER/ADMIN via provider adapter; final state from webhook.
 * - Webhook: per-tenant URL /webhooks/razorpay/:tenantSlug, raw-body
 *   HMAC-SHA256 signature verification, idempotent event inbox,
 *   amount/currency validation. This is the ONLY path that confirms an
 *   online order — there is deliberately no browser-redirect endpoint.
 */

const webhookRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.', details: null },
      requestId: req.requestId,
    });
  },
});

// ── Merchant gateway config (OWNER only) ────────────────────────────────────

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth);

const configSchema = z.strictObject({
  provider: z.enum(['RAZORPAY']).default('RAZORPAY'),
  keyId: z.string().trim().min(8).max(128),
  keySecret: z.string().min(8).max(256),
  webhookSecret: z.string().min(8).max(256),
});

async function configView(tenantId: string) {
  const store = await withTenantTx(tenantId, (tx) =>
    tx.store.findFirst({ where: { tenantId }, select: { slug: true } }),
  );
  const cfg = await withTenantTx(tenantId, (tx) =>
    tx.merchantPaymentConfig.findFirst({ where: { tenantId } }),
  );
  if (!cfg) return { configured: false as const };
  return {
    configured: true as const,
    provider: cfg.provider,
    keyIdMasked: maskKeyId(cfg.keyId),
    webhookPath: store ? `/api/v1/webhooks/razorpay/${store.slug}` : null,
    updatedAt: cfg.updatedAt.toISOString(),
  };
}

paymentsRouter.put(
  '/config',
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const input = parse(configSchema, req.body);
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, (tx) =>
      tx.merchantPaymentConfig.upsert({
        where: { tenantId },
        create: {
          tenantId,
          provider: input.provider,
          keyId: input.keyId,
          keySecretEncrypted: encryptSecret(input.keySecret),
          webhookSecretEncrypted: encryptSecret(input.webhookSecret),
        },
        update: {
          provider: input.provider,
          keyId: input.keyId,
          keySecretEncrypted: encryptSecret(input.keySecret),
          webhookSecretEncrypted: encryptSecret(input.webhookSecret),
        },
      }),
    );
    res.json({ config: await configView(tenantId) });
  }),
);

paymentsRouter.get(
  '/config',
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    res.json({ config: await configView(req.auth!.tenantId) });
  }),
);

paymentsRouter.delete(
  '/config',
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const { tenantId } = req.auth!;
    await withTenantTx(tenantId, (tx) =>
      tx.merchantPaymentConfig.deleteMany({ where: { tenantId } }),
    );
    res.json({ ok: true });
  }),
);

// ── Refund (mounted under /orders in app.ts as ordersRefundRouter) ─────────

export const ordersRefundRouter = Router();
ordersRefundRouter.use(requireAuth);

const refundSchema = z.strictObject({
  amountPaise: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
  reason: z.string().trim().max(500).optional(),
});

ordersRefundRouter.post(
  '/:id/refund',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { id } = parse(z.strictObject({ id: z.uuid() }), req.params);
    const input = parse(refundSchema, req.body ?? {});
    const { tenantId } = req.auth!;

    const prepared = await withTenantTx(tenantId, async (tx) => {
      const order = await tx.order.findFirst({ where: { id, tenantId } });
      if (!order) throw notFound('Order not found.');
      const payment = await tx.payment.findFirst({
        where: { tenantId, orderId: id, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (!payment?.providerPaymentId) {
        throw conflict('Order has no captured online payment to refund.');
      }
      const prior = await tx.refund.aggregate({
        where: { tenantId, paymentId: payment.id, status: { in: ['PENDING', 'PROCESSED'] } },
        _sum: { amountPaise: true },
      });
      const already = prior._sum.amountPaise ?? 0n;
      const remaining = payment.amountPaise - already;
      const amount = input.amountPaise !== undefined ? BigInt(input.amountPaise) : remaining;
      if (amount <= 0n || amount > remaining) {
        throw badRequest(`Refund amount must be between 1 and ${remaining} paise.`);
      }
      const loaded = await loadCredentials(tx, tenantId);
      if (!loaded) throw conflict('Payment gateway is no longer configured.');
      const refund = await tx.refund.create({
        data: {
          tenantId,
          orderId: id,
          paymentId: payment.id,
          amountPaise: amount,
          status: 'PENDING',
          reason: input.reason ?? null,
        },
      });
      return { order, payment, refund, loaded, amount };
    });

    try {
      const providerRefund = await getPaymentProvider().createRefund(prepared.loaded.creds, {
        providerPaymentId: prepared.payment.providerPaymentId!,
        amountPaise: prepared.amount,
        notes: { orderId: id, orderNumber: prepared.order.orderNumber },
      });
      const updated = await withTenantTx(tenantId, (tx) =>
        tx.refund.update({
          where: { id: prepared.refund.id },
          data: {
            providerRefundId: providerRefund.providerRefundId,
            status: providerRefund.status === 'processed' ? 'PROCESSED' : 'PENDING',
          },
        }),
      );
      if (updated.status === 'PROCESSED') {
        await withTenantTx(tenantId, (tx) => applyRefundTotals(tx, tenantId, prepared.payment.id, id));
      }
      res.status(201).json({ refund: serializeRefund(updated) });
    } catch (err) {
      await withTenantTx(tenantId, (tx) =>
        tx.refund.update({ where: { id: prepared.refund.id }, data: { status: 'FAILED' } }),
      ).catch(() => undefined);
      throw err;
    }
  }),
);

const serializeRefund = (r: {
  id: string; orderId: string; paymentId: string; providerRefundId: string | null;
  amountPaise: bigint; status: string; reason: string | null; createdAt: Date;
}) => ({
  id: r.id,
  orderId: r.orderId,
  paymentId: r.paymentId,
  providerRefundId: r.providerRefundId,
  amountPaise: paise(r.amountPaise),
  status: r.status,
  reason: r.reason,
  createdAt: r.createdAt.toISOString(),
});

/** Recomputes payment/order refund state from PROCESSED refunds. */
async function applyRefundTotals(
  tx: Tx,
  tenantId: string,
  paymentId: string,
  orderId: string,
): Promise<void> {
  const payment = await tx.payment.findFirst({ where: { id: paymentId, tenantId } });
  if (!payment) return;
  const agg = await tx.refund.aggregate({
    where: { tenantId, paymentId, status: 'PROCESSED' },
    _sum: { amountPaise: true },
  });
  const refunded = agg._sum.amountPaise ?? 0n;
  if (refunded === 0n) return;
  const full = refunded >= payment.amountPaise;
  await tx.payment.update({
    where: { id: paymentId },
    data: { status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
  });
  if (full) {
    await tx.order.update({ where: { id: orderId }, data: { status: 'REFUNDED' } });
  }
}

// ── Public payment (re-)initiation with tracking token ─────────────────────

export const publicPaymentsRouter = Router();

publicPaymentsRouter.post(
  '/stores/:slug/orders/:orderNumber/payments',
  webhookRateLimit,
  asyncHandler(async (req, res) => {
    const { slug, orderNumber } = parse(
      z.strictObject({ slug: slugSchema, orderNumber: z.string().regex(/^ORD-[0-9]{6,}$/) }),
      req.params,
    );
    const { token } = parse(z.strictObject({ token: z.string().min(1).max(200) }), req.body ?? {});
    const store = await prisma.store.findFirst({ where: { slug, status: 'PUBLISHED' } });
    if (!store || tenantFromToken(token) !== store.tenantId) throw notFound('Order not found.');
    const order = await withTenantTx(store.tenantId, (tx) =>
      tx.order.findFirst({
        where: {
          tenantId: store.tenantId,
          storeId: store.id,
          orderNumber,
          trackingTokenHash: hashToken(token),
          paymentMethod: 'ONLINE',
        },
      }),
    );
    if (!order) throw notFound('Order not found.');
    const payment = await initiatePayment(store.tenantId, order);
    res.status(201).json({ payment });
  }),
);

// ── Razorpay webhook (raw body, signature-verified, idempotent) ────────────

export const webhooksRouter = Router();

interface RazorpayEntity {
  id?: string;
  order_id?: string;
  payment_id?: string;
  amount?: number;
  currency?: string;
  status?: string;
}

function entityOf(payload: Record<string, unknown>, key: string): RazorpayEntity {
  const p = payload.payload as Record<string, unknown> | undefined;
  const holder = p?.[key] as Record<string, unknown> | undefined;
  return (holder?.entity as RazorpayEntity) ?? {};
}

webhooksRouter.post(
  '/razorpay/:tenantSlug',
  webhookRateLimit,
  asyncHandler(async (req: Request, res) => {
    const { tenantSlug } = parse(z.strictObject({ tenantSlug: slugSchema }), req.params);
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
    const signature = req.header('x-razorpay-signature');
    if (!rawBody || !signature) {
      throw new ApiError(400, 'INVALID_SIGNATURE', 'Missing webhook signature.');
    }
    const store = await prisma.store.findFirst({ where: { slug: tenantSlug } });
    if (!store) throw notFound('Store not found.');
    const tenantId = store.tenantId;

    const cfg = await withTenantTx(tenantId, (tx) =>
      tx.merchantPaymentConfig.findFirst({ where: { tenantId } }),
    );
    if (!cfg) throw notFound('Payment configuration not found.');
    const webhookSecret = decryptSecret(cfg.webhookSecretEncrypted);
    if (!getPaymentProvider().verifyWebhookSignature(rawBody, signature, webhookSecret)) {
      // Unauthenticated payloads are rejected and NOT stored.
      throw new ApiError(400, 'INVALID_SIGNATURE', 'Webhook signature verification failed.');
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw badRequest('Malformed webhook payload.');
    }
    const eventType = typeof payload.event === 'string' ? payload.event : 'unknown';
    const providerEventId =
      req.header('x-razorpay-event-id') ??
      `sha256:${createHash('sha256').update(rawBody).digest('hex')}`;

    const outcome = await withTenantTx(tenantId, async (tx) => {
      const existing = await tx.paymentWebhookEvent.findFirst({
        where: { tenantId, provider: 'RAZORPAY', providerEventId },
      });
      if (existing) return { duplicate: true, note: 'already processed' };
      const event = await tx.paymentWebhookEvent.create({
        data: {
          tenantId,
          provider: 'RAZORPAY',
          providerEventId,
          eventType,
          payload: payload as never,
          status: 'RECEIVED',
        },
      });
      const result = await processEvent(tx, tenantId, eventType, payload);
      await tx.paymentWebhookEvent.update({
        where: { id: event.id },
        data: {
          status: result.status,
          processingNote: result.note,
          processedAt: new Date(),
        },
      });
      return { duplicate: false, note: result.note };
    });

    res.json({ received: true, duplicate: outcome.duplicate, note: outcome.note });
  }),
);

async function processEvent(
  tx: Tx,
  tenantId: string,
  eventType: string,
  payload: Record<string, unknown>,
): Promise<{ status: 'PROCESSED' | 'IGNORED' | 'FLAGGED'; note: string }> {
  if (eventType === 'payment.captured' || eventType === 'order.paid') {
    const entity = entityOf(payload, 'payment');
    const payment = await tx.payment.findFirst({
      where: {
        tenantId,
        OR: [
          ...(entity.order_id ? [{ providerOrderId: entity.order_id }] : []),
          ...(entity.id ? [{ providerPaymentId: entity.id }] : []),
        ],
      },
    });
    if (!payment) return { status: 'FLAGGED', note: 'payment not found for captured event' };
    if (payment.status === 'CAPTURED') return { status: 'PROCESSED', note: 'already captured' };
    const order = await tx.order.findFirst({ where: { id: payment.orderId, tenantId } });
    if (!order) return { status: 'FLAGGED', note: 'order not found' };
    // Amount + currency must match server-side records exactly.
    if (
      entity.amount === undefined ||
      BigInt(entity.amount) !== payment.amountPaise ||
      BigInt(entity.amount) !== order.totalPaise ||
      (entity.currency ?? 'INR') !== 'INR'
    ) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { failureReason: 'AMOUNT_MISMATCH' },
      });
      return { status: 'FLAGGED', note: 'amount/currency mismatch — order NOT confirmed' };
    }
    await tx.$executeRaw`SELECT id FROM orders WHERE id = ${order.id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: 'CAPTURED',
        providerPaymentId: entity.id ?? payment.providerPaymentId,
        capturedAt: new Date(),
        failureReason: null,
      },
    });
    if (order.status === 'PENDING_PAYMENT') {
      await confirmOrderInTx(tx, tenantId, order.id);
      return { status: 'PROCESSED', note: 'payment captured; order confirmed' };
    }
    return { status: 'FLAGGED', note: `payment captured but order is ${order.status}` };
  }

  if (eventType === 'payment.failed') {
    const entity = entityOf(payload, 'payment');
    const payment = entity.order_id
      ? await tx.payment.findFirst({ where: { tenantId, providerOrderId: entity.order_id } })
      : null;
    if (!payment) return { status: 'FLAGGED', note: 'payment not found for failed event' };
    if (payment.status === 'CREATED') {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'FAILED',
          providerPaymentId: entity.id ?? payment.providerPaymentId,
          failureReason: 'PAYMENT_FAILED',
        },
      });
    }
    // Order stays PENDING_PAYMENT until reservation expiry; guest may retry.
    return { status: 'PROCESSED', note: 'payment failed; order awaiting retry/expiry' };
  }

  if (eventType === 'refund.processed' || eventType === 'refund.created') {
    const entity = entityOf(payload, 'refund');
    const refund = entity.id
      ? await tx.refund.findFirst({ where: { tenantId, providerRefundId: entity.id } })
      : null;
    if (!refund) return { status: 'FLAGGED', note: 'refund not found for refund event' };
    if (entity.amount !== undefined && BigInt(entity.amount) !== refund.amountPaise) {
      return { status: 'FLAGGED', note: 'refund amount mismatch' };
    }
    if (eventType === 'refund.processed' && refund.status !== 'PROCESSED') {
      await tx.refund.update({ where: { id: refund.id }, data: { status: 'PROCESSED' } });
      await applyRefundTotals(tx, tenantId, refund.paymentId, refund.orderId);
    }
    return { status: 'PROCESSED', note: `refund ${eventType}` };
  }

  return { status: 'IGNORED', note: `unhandled event type ${eventType}` };
}

export { serializePayment };
