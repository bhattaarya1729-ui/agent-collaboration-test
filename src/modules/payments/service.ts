import { decryptSecret } from '../../lib/crypto.js';
import { withTenantTx, type Tx } from '../../lib/db.js';
import { ApiError, conflict } from '../../lib/errors.js';
import { paise } from '../../lib/http.js';
import { getPaymentProvider, type ProviderCredentials } from './provider.js';

/**
 * Payment initiation service (Stage 5). Creates the Payment record and the
 * provider order with the MERCHANT's own credentials. Confirmation never
 * happens here — only the signed webhook (routes.ts) confirms an order.
 */

export async function loadCredentials(
  tx: Tx,
  tenantId: string,
): Promise<{ keyId: string; creds: ProviderCredentials } | null> {
  const cfg = await tx.merchantPaymentConfig.findFirst({ where: { tenantId } });
  if (!cfg) return null;
  return {
    keyId: cfg.keyId,
    creds: {
      keyId: cfg.keyId,
      keySecret: decryptSecret(cfg.keySecretEncrypted),
      webhookSecret: decryptSecret(cfg.webhookSecretEncrypted),
    },
  };
}

export interface PaymentView {
  id: string;
  status: string;
  provider: string;
  providerOrderId: string | null;
  amountPaise: number;
  currency: string;
  keyId: string; // public key id for the frontend checkout widget
}

export const serializePayment = (
  p: {
    id: string; status: string; provider: string; providerOrderId: string | null;
    amountPaise: bigint; currency: string;
  },
  keyId: string,
): PaymentView => ({
  id: p.id,
  status: p.status,
  provider: p.provider,
  providerOrderId: p.providerOrderId,
  amountPaise: paise(p.amountPaise),
  currency: p.currency,
  keyId,
});

/**
 * Initiates (or returns the existing live) provider order for an
 * PENDING_PAYMENT online order. Throws 409 if the merchant has no gateway
 * configured, 502 if the provider call fails (Payment row marked FAILED;
 * the order stays PENDING_PAYMENT until reservation expiry and payment
 * can be re-initiated).
 */
export async function initiatePayment(
  tenantId: string,
  order: { id: string; orderNumber: string; totalPaise: bigint; status: string },
): Promise<PaymentView> {
  if (order.status !== 'PENDING_PAYMENT') {
    throw conflict(`Order in ${order.status} cannot accept payment.`);
  }
  const prepared = await withTenantTx(tenantId, async (tx) => {
    const loaded = await loadCredentials(tx, tenantId);
    if (!loaded) {
      throw new ApiError(
        409,
        'PAYMENT_NOT_CONFIGURED',
        'This store has not configured online payments.',
      );
    }
    const existing = await tx.payment.findFirst({
      where: { tenantId, orderId: order.id, status: 'CREATED' },
      orderBy: { createdAt: 'desc' },
    });
    if (existing?.providerOrderId) return { loaded, payment: existing, reuse: true };
    const payment = await tx.payment.create({
      data: {
        tenantId,
        orderId: order.id,
        amountPaise: order.totalPaise,
        currency: 'INR',
        status: 'CREATED',
      },
    });
    return { loaded, payment, reuse: false };
  });

  if (prepared.reuse) return serializePayment(prepared.payment, prepared.loaded.keyId);

  try {
    const providerOrder = await getPaymentProvider().createOrder(prepared.loaded.creds, {
      amountPaise: order.totalPaise,
      currency: 'INR',
      receipt: order.orderNumber,
      notes: { orderId: order.id, tenantId },
    });
    if (providerOrder.amountPaise !== order.totalPaise || providerOrder.currency !== 'INR') {
      throw new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'Provider order amount mismatch.');
    }
    const updated = await withTenantTx(tenantId, (tx) =>
      tx.payment.update({
        where: { id: prepared.payment.id },
        data: { providerOrderId: providerOrder.providerOrderId },
      }),
    );
    return serializePayment(updated, prepared.loaded.keyId);
  } catch (err) {
    await withTenantTx(tenantId, (tx) =>
      tx.payment.update({
        where: { id: prepared.payment.id },
        data: { status: 'FAILED', failureReason: 'PROVIDER_ORDER_FAILED' },
      }),
    ).catch(() => undefined);
    // Any provider-side failure surfaces as a generic 502, never a 500.
    throw err instanceof ApiError
      ? err
      : new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'Payment provider request failed.');
  }
}
