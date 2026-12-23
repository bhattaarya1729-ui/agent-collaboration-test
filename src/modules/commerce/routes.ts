import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma, withTenantTx, type Tx } from '../../lib/db.js';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { asyncHandler, pageMeta, paginationSchema, paise, parse, slugSchema } from '../../lib/http.js';
import { hashToken } from '../auth/tokens.js';
import { initiatePayment } from '../payments/service.js';
import { requireAuth } from '../auth/middleware.js';
import { requireRole } from '../auth/rbac.js';
import {
  CART_TTL_MS,
  GSTIN_REGEX,
  RESERVATION_TTL_MS,
  issueTenantToken,
  lineTaxPaise,
  normalizeGstin,
  resolveUnitPrice,
  tenantFromToken,
  type CustomerType,
} from './pricing.js';

/**
 * Stage 4 commerce: guest carts, checkout -> orders, merchant order API,
 * public tracking, reservation expiry.
 *
 * Stock semantics: product_variants.stock is AVAILABLE stock. Checkout
 * atomically decrements it per line (conditional UPDATE ... WHERE
 * stock >= qty) and creates ACTIVE reservations (30 min). Confirm consumes
 * reservations (SALE movement, delta 0 — stock already deducted); cancel /
 * expiry releases stock back (RESERVATION_RELEASE / RESTOCK movements).
 * Oversell is impossible: the conditional update is the guard, the DB
 * CHECK stock >= 0 is the second layer.
 *
 * Guest identity: cart + tracking tokens are "<tenantId>.<secret>", hashed
 * at rest, returned once. Cart token travels in the X-Cart-Token header.
 * No customer auth this stage. ONLINE payment (Stage 5) initiates a
 * provider order after checkout; confirmation arrives only via signed
 * webhook (src/modules/payments) — never via browser redirect.
 */

const commerceRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.', details: null },
      requestId: req.requestId,
    });
  },
});

const gstinSchema = z
  .string()
  .trim()
  .transform(normalizeGstin)
  .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid GSTIN format.' });

const quantitySchema = z.number().int().min(1).max(100_000);

// ── Serializers ──────────────────────────────────────────────────────────────

interface CartLineView {
  itemId: string;
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  quantity: number;
  available: boolean;
  unitPricePaise: number | null;
  purchaseTypeApplied: 'RETAIL' | 'WHOLESALE' | null;
  taxRateBps: number;
  lineSubtotalPaise: number | null;
  taxPaise: number | null;
  lineTotalPaise: number | null;
}

const cartInclude = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: { variant: { include: { product: true } } },
  },
};

type CartWithItems = {
  id: string; tenantId: string; storeId: string; customerId: string | null;
  customerType: string; status: string; expiresAt: Date; createdAt: Date;
  items: Array<{
    id: string; variantId: string; quantity: number;
    variant: {
      id: string; name: string; sku: string; pricePaise: bigint;
      wholesalePricePaise: bigint | null; stock: number;
      product: {
        id: string; name: string; status: string; purchaseType: string;
        wholesalePricePaise: bigint | null; minOrderQty: number; taxRateBps: number;
      };
    };
  }>;
};

function cartView(cart: CartWithItems) {
  const lines: CartLineView[] = [];
  let subtotal = 0n;
  let tax = 0n;
  for (const item of cart.items) {
    const { variant } = item;
    const product = variant.product;
    let line: CartLineView = {
      itemId: item.id,
      variantId: variant.id,
      productId: product.id,
      productName: product.name,
      variantName: variant.name,
      sku: variant.sku,
      quantity: item.quantity,
      available: false,
      unitPricePaise: null,
      purchaseTypeApplied: null,
      taxRateBps: product.taxRateBps,
      lineSubtotalPaise: null,
      taxPaise: null,
      lineTotalPaise: null,
    };
    if (product.status === 'PUBLISHED') {
      try {
        const { unitPricePaise, applied } = resolveUnitPrice(
          product, variant, cart.customerType as CustomerType, item.quantity,
        );
        const lineSubtotal = unitPricePaise * BigInt(item.quantity);
        const lineTax = lineTaxPaise(lineSubtotal, product.taxRateBps);
        subtotal += lineSubtotal;
        tax += lineTax;
        line = {
          ...line,
          available: true,
          unitPricePaise: paise(unitPricePaise),
          purchaseTypeApplied: applied,
          lineSubtotalPaise: paise(lineSubtotal),
          taxPaise: paise(lineTax),
          lineTotalPaise: paise(lineSubtotal + lineTax),
        };
      } catch {
        // Pricing rule no longer satisfied (e.g. became ENQUIRY_ONLY):
        // line is flagged unavailable and excluded from totals.
      }
    }
    lines.push(line);
  }
  return {
    id: cart.id,
    storeId: cart.storeId,
    customerId: cart.customerId,
    customerType: cart.customerType,
    status: cart.status,
    expiresAt: cart.expiresAt.toISOString(),
    items: lines,
    subtotalPaise: paise(subtotal),
    taxPaise: paise(tax),
    totalPaise: paise(subtotal + tax),
    createdAt: cart.createdAt.toISOString(),
  };
}

type OrderWithItems = {
  id: string; tenantId: string; storeId: string; customerId: string | null;
  orderNumber: string; status: string; paymentMethod: string;
  customerName: string; customerEmail: string | null; customerPhone: string | null;
  customerGstin: string | null; shippingAddress: unknown;
  subtotalPaise: bigint; taxPaise: bigint; totalPaise: bigint;
  reservationExpiresAt: Date | null; confirmedAt: Date | null;
  shippedAt: Date | null; deliveredAt: Date | null; cancelledAt: Date | null;
  createdAt: Date; updatedAt: Date;
  items: Array<{
    id: string; productId: string | null; variantId: string | null;
    productName: string; variantName: string; sku: string;
    unitPricePaise: bigint; quantity: number; purchaseTypeApplied: string;
    taxRateBps: number; lineSubtotalPaise: bigint; taxPaise: bigint;
    lineTotalPaise: bigint;
  }>;
};

const serializeOrderItem = (i: OrderWithItems['items'][number]) => ({
  id: i.id,
  productId: i.productId,
  variantId: i.variantId,
  productName: i.productName,
  variantName: i.variantName,
  sku: i.sku,
  unitPricePaise: paise(i.unitPricePaise),
  quantity: i.quantity,
  purchaseTypeApplied: i.purchaseTypeApplied,
  taxRateBps: i.taxRateBps,
  lineSubtotalPaise: paise(i.lineSubtotalPaise),
  taxPaise: paise(i.taxPaise),
  lineTotalPaise: paise(i.lineTotalPaise),
});

export const serializeOrder = (o: OrderWithItems) => ({
  id: o.id,
  tenantId: o.tenantId,
  storeId: o.storeId,
  customerId: o.customerId,
  orderNumber: o.orderNumber,
  status: o.status,
  paymentMethod: o.paymentMethod,
  customer: {
    name: o.customerName,
    email: o.customerEmail,
    phone: o.customerPhone,
    gstin: o.customerGstin,
  },
  shippingAddress: o.shippingAddress,
  items: o.items.map(serializeOrderItem),
  subtotalPaise: paise(o.subtotalPaise),
  taxPaise: paise(o.taxPaise),
  totalPaise: paise(o.totalPaise),
  reservationExpiresAt: o.reservationExpiresAt?.toISOString() ?? null,
  confirmedAt: o.confirmedAt?.toISOString() ?? null,
  shippedAt: o.shippedAt?.toISOString() ?? null,
  deliveredAt: o.deliveredAt?.toISOString() ?? null,
  cancelledAt: o.cancelledAt?.toISOString() ?? null,
  createdAt: o.createdAt.toISOString(),
  updatedAt: o.updatedAt.toISOString(),
});

// ── Cart helpers ─────────────────────────────────────────────────────────────

async function publishedStoreBySlug(slug: string) {
  const store = await prisma.store.findFirst({ where: { slug, status: 'PUBLISHED' } });
  if (!store) throw notFound('Store not found.');
  return store;
}

/** Resolves + validates a guest cart inside its tenant transaction. */
async function loadActiveCart(tx: Tx, tenantId: string, token: string) {
  const cart = await tx.cart.findFirst({
    where: { tokenHash: hashToken(token), tenantId },
    include: cartInclude,
  });
  if (!cart || cart.status !== 'ACTIVE') throw notFound('Cart not found.');
  if (cart.expiresAt.getTime() <= Date.now()) {
    await tx.cart.update({ where: { id: cart.id }, data: { status: 'EXPIRED' } });
    throw notFound('Cart not found or expired.');
  }
  return cart as CartWithItems & { tokenHash: string };
}

function cartTokenFromHeader(req: { header(name: string): string | undefined }): {
  tenantId: string;
  token: string;
} {
  const token = req.header('x-cart-token');
  const tenantId = tenantFromToken(token);
  if (!token || !tenantId) throw notFound('Cart not found.');
  return { tenantId, token };
}

// ── Public cart + checkout router (mounted under /public for carts,
//    /checkout at v1 root — see app.ts) ─────────────────────────────────────

export const publicCommerceRouter = Router();

const createCartSchema = z.strictObject({
  customerType: z.enum(['RETAIL', 'WHOLESALE']).optional(),
  customerId: z.uuid().optional(),
});

publicCommerceRouter.post(
  '/stores/:slug/carts',
  commerceRateLimit,
  asyncHandler(async (req, res) => {
    const { slug } = parse(z.strictObject({ slug: slugSchema }), req.params);
    const input = parse(createCartSchema, req.body ?? {});
    const store = await publishedStoreBySlug(slug);
    const { token, tokenHash } = issueTenantToken(store.tenantId);
    const cart = await withTenantTx(store.tenantId, async (tx) => {
      let customerType: CustomerType = input.customerType ?? 'RETAIL';
      if (input.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: input.customerId, tenantId: store.tenantId },
        });
        if (!customer) throw notFound('Customer not found.');
        if (customer.status === 'BLOCKED') throw forbidden('Ordering is not available.');
        customerType = customer.customerType as CustomerType;
      }
      return tx.cart.create({
        data: {
          tenantId: store.tenantId,
          storeId: store.id,
          customerId: input.customerId ?? null,
          customerType,
          tokenHash,
          expiresAt: new Date(Date.now() + CART_TTL_MS),
        },
        include: cartInclude,
      });
    });
    // Raw cart token returned exactly once; only its hash is stored.
    res.status(201).json({ cart: cartView(cart as CartWithItems), cartToken: token });
  }),
);

publicCommerceRouter.get(
  '/carts',
  asyncHandler(async (req, res) => {
    const { tenantId, token } = cartTokenFromHeader(req);
    const cart = await withTenantTx(tenantId, (tx) => loadActiveCart(tx, tenantId, token));
    res.json({ cart: cartView(cart) });
  }),
);

const addItemSchema = z.strictObject({ variantId: z.uuid(), quantity: quantitySchema });

publicCommerceRouter.post(
  '/carts/items',
  asyncHandler(async (req, res) => {
    const input = parse(addItemSchema, req.body);
    const { tenantId, token } = cartTokenFromHeader(req);
    const cart = await withTenantTx(tenantId, async (tx) => {
      const active = await loadActiveCart(tx, tenantId, token);
      const variant = await tx.productVariant.findFirst({
        where: { id: input.variantId, tenantId },
        include: { product: true },
      });
      if (!variant || variant.product.storeId !== active.storeId || variant.product.status !== 'PUBLISHED') {
        throw notFound('Product not found.');
      }
      const existing = active.items.find((i) => i.variantId === input.variantId);
      const newQty = (existing?.quantity ?? 0) + input.quantity;
      // Validate pricing rules against the resulting quantity (throws 400).
      resolveUnitPrice(variant.product, variant, active.customerType as CustomerType, newQty);
      await tx.cartItem.upsert({
        where: { cartId_variantId: { cartId: active.id, variantId: input.variantId } },
        create: { tenantId, cartId: active.id, variantId: input.variantId, quantity: input.quantity },
        update: { quantity: newQty },
      });
      return loadActiveCart(tx, tenantId, token);
    });
    res.status(201).json({ cart: cartView(cart) });
  }),
);

const updateItemSchema = z.strictObject({ quantity: quantitySchema });

publicCommerceRouter.patch(
  '/carts/items/:itemId',
  asyncHandler(async (req, res) => {
    const { itemId } = parse(z.strictObject({ itemId: z.uuid() }), req.params);
    const input = parse(updateItemSchema, req.body);
    const { tenantId, token } = cartTokenFromHeader(req);
    const cart = await withTenantTx(tenantId, async (tx) => {
      const active = await loadActiveCart(tx, tenantId, token);
      const item = active.items.find((i) => i.id === itemId);
      if (!item) throw notFound('Cart item not found.');
      resolveUnitPrice(item.variant.product, item.variant, active.customerType as CustomerType, input.quantity);
      await tx.cartItem.update({ where: { id: itemId }, data: { quantity: input.quantity } });
      return loadActiveCart(tx, tenantId, token);
    });
    res.json({ cart: cartView(cart) });
  }),
);

publicCommerceRouter.delete(
  '/carts/items/:itemId',
  asyncHandler(async (req, res) => {
    const { itemId } = parse(z.strictObject({ itemId: z.uuid() }), req.params);
    const { tenantId, token } = cartTokenFromHeader(req);
    const cart = await withTenantTx(tenantId, async (tx) => {
      const active = await loadActiveCart(tx, tenantId, token);
      if (!active.items.some((i) => i.id === itemId)) throw notFound('Cart item not found.');
      await tx.cartItem.delete({ where: { id: itemId } });
      return loadActiveCart(tx, tenantId, token);
    });
    res.json({ cart: cartView(cart) });
  }),
);

// ── Checkout ─────────────────────────────────────────────────────────────────

const addressSchema = z.strictObject({
  line1: z.string().trim().min(1).max(200),
  line2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Invalid Indian pincode.'),
  country: z.string().trim().length(2).default('IN'),
});

const checkoutSchema = z.strictObject({
  customer: z.strictObject({
    name: z.string().trim().min(1).max(200),
    email: z.email().max(254).transform((v) => v.toLowerCase()).optional(),
    phone: z.string().trim().min(5).max(20).optional(),
    gstin: gstinSchema.optional(),
    customerType: z.enum(['RETAIL', 'WHOLESALE']).optional(),
  }),
  shippingAddress: addressSchema,
  paymentMethod: z.enum(['COD', 'MANUAL', 'ONLINE']),
});

export const checkoutRouter = Router();

checkoutRouter.post(
  '/',
  commerceRateLimit,
  asyncHandler(async (req, res) => {
    const input = parse(checkoutSchema, req.body);
    const { tenantId, token } = cartTokenFromHeader(req);
    const idempotencyKey = req.header('idempotency-key');
    if (idempotencyKey !== undefined && (idempotencyKey.length < 1 || idempotencyKey.length > 128)) {
      throw badRequest('Invalid Idempotency-Key header.');
    }

    if (input.paymentMethod === 'ONLINE') {
      // Fail before creating an order the guest cannot pay for.
      const cfg = await withTenantTx(tenantId, (tx) =>
        tx.merchantPaymentConfig.findFirst({ where: { tenantId }, select: { id: true } }),
      );
      if (!cfg) {
        throw new ApiError(409, 'PAYMENT_NOT_CONFIGURED', 'This store has not configured online payments.');
      }
    }

    const result = await withTenantTx(tenantId, async (tx) => {
      if (idempotencyKey) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId + ':checkout:' + idempotencyKey}))`;
        const existing = await tx.order.findFirst({
          where: { tenantId, idempotencyKey },
          include: { items: { orderBy: { createdAt: 'asc' } } },
        });
        if (existing) return { order: existing as OrderWithItems, trackingToken: null, replay: true };
      }

      const cart = await loadActiveCart(tx, tenantId, token);
      // Serialize concurrent checkouts of the same cart.
      await tx.$executeRaw`SELECT id FROM carts WHERE id = ${cart.id}::uuid FOR UPDATE`;
      const fresh = await loadActiveCart(tx, tenantId, token);
      if (fresh.items.length === 0) throw badRequest('Cart is empty.');
      if (
        input.customer.customerType &&
        input.customer.customerType !== fresh.customerType
      ) {
        throw badRequest('customerType does not match the cart customer type.');
      }
      const store = await tx.store.findFirst({ where: { id: fresh.storeId, tenantId } });
      if (!store || store.status !== 'PUBLISHED') throw notFound('Store not found.');

      // Resolve prices + validate every line before touching stock.
      const lines = fresh.items.map((item) => {
        if (item.variant.product.status !== 'PUBLISHED') {
          throw badRequest(`"${item.variant.product.name}" is no longer available.`);
        }
        const { unitPricePaise, applied } = resolveUnitPrice(
          item.variant.product, item.variant, fresh.customerType as CustomerType, item.quantity,
        );
        const lineSubtotal = unitPricePaise * BigInt(item.quantity);
        const tax = lineTaxPaise(lineSubtotal, item.variant.product.taxRateBps);
        return { item, unitPricePaise, applied, lineSubtotal, tax };
      });

      // Atomic conditional stock decrement, sorted by variant to avoid
      // deadlocks between concurrent multi-line checkouts. Any shortfall
      // rolls the whole transaction back — no partial reservations.
      const sorted = [...lines].sort((a, b) =>
        a.item.variantId < b.item.variantId ? -1 : 1,
      );
      for (const line of sorted) {
        const updated = await tx.$executeRaw`
          UPDATE product_variants
          SET stock = stock - ${line.item.quantity}, updated_at = now()
          WHERE id = ${line.item.variantId}::uuid
            AND tenant_id = ${tenantId}::uuid
            AND stock >= ${line.item.quantity}`;
        if (updated === 0) {
          throw conflict(`Insufficient stock for "${line.item.variant.product.name}".`);
        }
      }

      // Customer record: linked cart customer wins; else upsert by email;
      // else create a guest record from checkout details.
      let customerId = fresh.customerId;
      if (customerId) {
        const linked = await tx.customer.findFirst({ where: { id: customerId, tenantId } });
        if (linked?.status === 'BLOCKED') throw forbidden('Ordering is not available.');
      } else if (input.customer.email) {
        const byEmail = await tx.customer.findFirst({
          where: { tenantId, email: input.customer.email },
        });
        if (byEmail?.status === 'BLOCKED') throw forbidden('Ordering is not available.');
        if (byEmail) {
          customerId = byEmail.id;
        } else {
          const created = await tx.customer.create({
            data: {
              tenantId,
              name: input.customer.name,
              email: input.customer.email,
              phone: input.customer.phone ?? null,
              gstin: input.customer.gstin ?? null,
              customerType: fresh.customerType as CustomerType,
            },
          });
          customerId = created.id;
        }
      } else {
        const created = await tx.customer.create({
          data: {
            tenantId,
            name: input.customer.name,
            phone: input.customer.phone ?? null,
            gstin: input.customer.gstin ?? null,
            customerType: fresh.customerType as CustomerType,
          },
        });
        customerId = created.id;
      }

      const seqRows = await tx.$queryRaw<Array<{ seq: number }>>`
        INSERT INTO order_counters (tenant_id, next_value) VALUES (${tenantId}::uuid, 2)
        ON CONFLICT (tenant_id) DO UPDATE SET next_value = order_counters.next_value + 1
        RETURNING next_value - 1 AS seq`;
      const seq = seqRows[0]!.seq;
      const orderNumber = `ORD-${String(seq).padStart(6, '0')}`;

      const subtotal = lines.reduce((s, l) => s + l.lineSubtotal, 0n);
      const taxTotal = lines.reduce((s, l) => s + l.tax, 0n);
      const { token: trackingToken, tokenHash: trackingTokenHash } = issueTenantToken(tenantId);
      const reservationExpiresAt = new Date(Date.now() + RESERVATION_TTL_MS);

      const order = await tx.order.create({
        data: {
          tenantId,
          storeId: fresh.storeId,
          customerId,
          orderNumber,
          status: 'PENDING_PAYMENT',
          paymentMethod: input.paymentMethod,
          customerName: input.customer.name,
          customerEmail: input.customer.email ?? null,
          customerPhone: input.customer.phone ?? null,
          customerGstin: input.customer.gstin ?? null,
          shippingAddress: input.shippingAddress,
          subtotalPaise: subtotal,
          taxPaise: taxTotal,
          totalPaise: subtotal + taxTotal,
          trackingTokenHash,
          idempotencyKey: idempotencyKey ?? null,
          reservationExpiresAt,
          items: {
            create: lines.map((l) => ({
              // tenantId derived by Prisma from the composite order FK.
              productId: l.item.variant.product.id,
              variantId: l.item.variantId,
              productName: l.item.variant.product.name,
              variantName: l.item.variant.name,
              sku: l.item.variant.sku,
              unitPricePaise: l.unitPricePaise,
              quantity: l.item.quantity,
              purchaseTypeApplied: l.applied,
              taxRateBps: l.item.variant.product.taxRateBps,
              lineSubtotalPaise: l.lineSubtotal,
              taxPaise: l.tax,
              lineTotalPaise: l.lineSubtotal + l.tax,
            })),
          },
        },
        include: { items: { orderBy: { createdAt: 'asc' } } },
      });

      for (const line of lines) {
        await tx.inventoryReservation.create({
          data: {
            tenantId,
            orderId: order.id,
            variantId: line.item.variantId,
            quantity: line.item.quantity,
            expiresAt: reservationExpiresAt,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            variantId: line.item.variantId,
            delta: -line.item.quantity,
            reason: 'RESERVATION',
          },
        });
      }
      await tx.cart.update({ where: { id: fresh.id }, data: { status: 'CONVERTED' } });
      return { order: order as OrderWithItems, trackingToken, replay: false };
    });

    let payment = null;
    if (input.paymentMethod === 'ONLINE') {
      // Provider order created AFTER the checkout transaction commits
      // (no DB locks held across the network call). Confirmation comes
      // only via signed webhook.
      payment = await initiatePayment(tenantId, result.order);
    }
    res.status(result.replay ? 200 : 201).json({
      order: serializeOrder(result.order),
      ...(payment ? { payment } : {}),
      // Returned once at creation; idempotent replays return null (only the
      // hash is stored, so the token cannot be re-issued).
      trackingToken: result.trackingToken,
    });
  }),
);

// ── Reservation expiry (cron-ready job function + merchant trigger) ─────────

async function releaseReservations(
  tx: Tx,
  tenantId: string,
  orderId: string,
  movementReason: 'RESERVATION_RELEASE' | 'RESTOCK',
  reservationStatus: 'RELEASED' | 'EXPIRED',
  fromStatuses: Array<'ACTIVE' | 'CONSUMED'>,
): Promise<void> {
  const reservations = await tx.inventoryReservation.findMany({
    where: { tenantId, orderId, status: { in: fromStatuses } },
  });
  for (const r of reservations) {
    await tx.productVariant.update({
      where: { id: r.variantId },
      data: { stock: { increment: r.quantity } },
    });
    await tx.inventoryMovement.create({
      data: { tenantId, variantId: r.variantId, delta: r.quantity, reason: movementReason },
    });
    await tx.inventoryReservation.update({
      where: { id: r.id },
      data: { status: reservationStatus },
    });
  }
}

/** Expires one PENDING_PAYMENT order whose reservation window has passed. */
async function expireOrderIfDue(tx: Tx, tenantId: string, orderId: string): Promise<boolean> {
  const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
  if (
    !order ||
    order.status !== 'PENDING_PAYMENT' ||
    !order.reservationExpiresAt ||
    order.reservationExpiresAt.getTime() > Date.now()
  ) {
    return false;
  }
  await releaseReservations(tx, tenantId, orderId, 'RESERVATION_RELEASE', 'EXPIRED', ['ACTIVE']);
  await tx.order.update({
    where: { id: orderId },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
  return true;
}

/** Consumes ACTIVE reservations + marks order CONFIRMED (shared by the
 * merchant transition endpoint and the payment-captured webhook). Caller
 * must hold the order row lock / run inside the tenant transaction. */
export async function confirmOrderInTx(tx: Tx, tenantId: string, orderId: string): Promise<void> {
  const reservations = await tx.inventoryReservation.findMany({
    where: { tenantId, orderId, status: 'ACTIVE' },
  });
  for (const r of reservations) {
    await tx.inventoryReservation.update({ where: { id: r.id }, data: { status: 'CONSUMED' } });
    await tx.inventoryMovement.create({
      data: { tenantId, variantId: r.variantId, delta: 0, reason: 'SALE' },
    });
  }
  await tx.order.update({
    where: { id: orderId },
    data: { status: 'CONFIRMED', confirmedAt: new Date() },
  });
}

/**
 * Reservation expiry sweep. Cron/worker-ready: a future BullMQ job calls
 * this on a schedule (no Redis yet — Stage 4 document). Discovers expired
 * orders across tenants via the SECURITY DEFINER function, then processes
 * each inside its own tenant transaction. Idempotent.
 */
export async function releaseExpiredReservations(): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ tenant_id: string; order_id: string }>>`
    SELECT tenant_id, order_id FROM public.expired_reservation_orders()`;
  let expired = 0;
  for (const row of rows) {
    const did = await withTenantTx(row.tenant_id, (tx) =>
      expireOrderIfDue(tx, row.tenant_id, row.order_id),
    );
    if (did) expired += 1;
  }
  return expired;
}

// ── Merchant orders API ──────────────────────────────────────────────────────

/**
 * Order RBAC matrix (Stage 4): STAFF read + confirm + ship;
 * OWNER/ADMIN additionally deliver + cancel + run expiry sweep.
 * State machine: PENDING_PAYMENT -> CONFIRMED -> SHIPPED -> DELIVERED;
 * CANCELLED from PENDING_PAYMENT (release reservation) or CONFIRMED
 * (restock). Everything else -> 409. Reservation expiry auto-cancels
 * PENDING_PAYMENT orders (lazy on read/transition + sweep endpoint).
 */
export const ordersRouter = Router();
ordersRouter.use(requireAuth);

const listOrdersQuery = paginationSchema.extend({
  status: z
    .enum(['PENDING_PAYMENT', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'])
    .optional(),
});

ordersRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parse(listOrdersQuery, req.query);
    const { tenantId } = req.auth!;
    const where = { tenantId, ...(query.status ? { status: query.status } : {}) };
    const { items, total } = await withTenantTx(tenantId, async (tx) => {
      const [items, total] = await Promise.all([
        tx.order.findMany({
          where,
          include: { items: { orderBy: { createdAt: 'asc' } } },
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
        tx.order.count({ where }),
      ]);
      return { items, total };
    });
    res.json({
      orders: (items as OrderWithItems[]).map(serializeOrder),
      pagination: pageMeta(query.page, query.pageSize, total),
    });
  }),
);

ordersRouter.post(
  '/expire-reservations',
  requireRole('OWNER', 'ADMIN'),
  asyncHandler(async (req, res) => {
    const { tenantId } = req.auth!;
    const due = await withTenantTx(tenantId, (tx) =>
      tx.order.findMany({
        where: {
          tenantId,
          status: 'PENDING_PAYMENT',
          reservationExpiresAt: { lte: new Date() },
        },
        select: { id: true },
      }),
    );
    let expired = 0;
    for (const o of due) {
      const did = await withTenantTx(tenantId, (tx) => expireOrderIfDue(tx, tenantId, o.id));
      if (did) expired += 1;
    }
    res.json({ expired });
  }),
);

ordersRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const { id } = parse(z.strictObject({ id: z.uuid() }), req.params);
    const { tenantId } = req.auth!;
    const order = await withTenantTx(tenantId, async (tx) => {
      await expireOrderIfDue(tx, tenantId, id);
      return tx.order.findFirst({
        where: { id, tenantId },
        include: { items: { orderBy: { createdAt: 'asc' } } },
      });
    });
    if (!order) throw notFound('Order not found.');
    res.json({ order: serializeOrder(order as OrderWithItems) });
  }),
);

const transitionSchema = z.strictObject({
  status: z.enum(['CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
});

const TRANSITIONS: Record<string, string[]> = {
  PENDING_PAYMENT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

ordersRouter.patch(
  '/:id/status',
  asyncHandler(async (req, res) => {
    const { id } = parse(z.strictObject({ id: z.uuid() }), req.params);
    const { status: target } = parse(transitionSchema, req.body);
    const { tenantId, role } = req.auth!;
    // STAFF may confirm + ship only; deliver/cancel are OWNER/ADMIN.
    if ((target === 'DELIVERED' || target === 'CANCELLED') && role === 'STAFF') {
      throw forbidden('Only OWNER or ADMIN can deliver or cancel orders.');
    }
    const order = await withTenantTx(tenantId, async (tx) => {
      await tx.$executeRaw`SELECT id FROM orders WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE`;
      await expireOrderIfDue(tx, tenantId, id);
      const existing = await tx.order.findFirst({ where: { id, tenantId } });
      if (!existing) throw notFound('Order not found.');
      if (!TRANSITIONS[existing.status]!.includes(target)) {
        throw new ApiError(
          409,
          'INVALID_TRANSITION',
          `Order in ${existing.status} cannot move to ${target}.`,
        );
      }
      const now = new Date();
      if (target === 'CONFIRMED') {
        await confirmOrderInTx(tx, tenantId, id);
      }
      if (target === 'CANCELLED') {
        if (existing.status === 'PENDING_PAYMENT') {
          await releaseReservations(tx, tenantId, id, 'RESERVATION_RELEASE', 'RELEASED', ['ACTIVE']);
        } else {
          await releaseReservations(tx, tenantId, id, 'RESTOCK', 'RELEASED', ['CONSUMED']);
        }
      }
      return tx.order.update({
        where: { id },
        data: {
          status: target,
          ...(target === 'CONFIRMED' ? { confirmedAt: now } : {}),
          ...(target === 'SHIPPED' ? { shippedAt: now } : {}),
          ...(target === 'DELIVERED' ? { deliveredAt: now } : {}),
          ...(target === 'CANCELLED' ? { cancelledAt: now } : {}),
        },
        include: { items: { orderBy: { createdAt: 'asc' } } },
      });
    });
    res.json({ order: serializeOrder(order as OrderWithItems) });
  }),
);

// ── Public order tracking (token-based, no enumeration) ─────────────────────

publicCommerceRouter.get(
  '/stores/:slug/orders/:orderNumber',
  asyncHandler(async (req, res) => {
    const { slug, orderNumber } = parse(
      z.strictObject({
        slug: slugSchema,
        orderNumber: z.string().regex(/^ORD-[0-9]{6,}$/),
      }),
      req.params,
    );
    const { token } = parse(z.strictObject({ token: z.string().min(1).max(200) }), req.query);
    const store = await publishedStoreBySlug(slug);
    if (tenantFromToken(token) !== store.tenantId) throw notFound('Order not found.');
    const order = await withTenantTx(store.tenantId, async (tx) => {
      const found = await tx.order.findFirst({
        where: {
          tenantId: store.tenantId,
          storeId: store.id,
          orderNumber,
          trackingTokenHash: hashToken(token),
        },
        include: { items: { orderBy: { createdAt: 'asc' } } },
      });
      if (found) await expireOrderIfDue(tx, store.tenantId, found.id);
      return found
        ? tx.order.findFirst({
            where: { id: found.id, tenantId: store.tenantId },
            include: { items: { orderBy: { createdAt: 'asc' } } },
          })
        : null;
    });
    if (!order) throw notFound('Order not found.');
    const o = order as OrderWithItems;
    res.json({
      order: {
        orderNumber: o.orderNumber,
        status: o.status,
        paymentMethod: o.paymentMethod,
        store: { name: store.name, slug: store.slug },
        items: o.items.map(serializeOrderItem),
        subtotalPaise: paise(o.subtotalPaise),
        taxPaise: paise(o.taxPaise),
        totalPaise: paise(o.totalPaise),
        createdAt: o.createdAt.toISOString(),
        confirmedAt: o.confirmedAt?.toISOString() ?? null,
        shippedAt: o.shippedAt?.toISOString() ?? null,
        deliveredAt: o.deliveredAt?.toISOString() ?? null,
        cancelledAt: o.cancelledAt?.toISOString() ?? null,
      },
    });
  }),
);
