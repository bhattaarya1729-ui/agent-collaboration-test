import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../../lib/errors.js';

/**
 * Payment provider adapter (Stage 5). Merchant-own accounts: every call
 * uses the merchant's own gateway credentials (decrypted server-side,
 * never exposed to the frontend). Razorpay is the first provider; the
 * interface is the seam for additional providers.
 *
 * ⚠️ The Razorpay implementation below makes REAL HTTPS calls to
 * api.razorpay.com. It has NOT been exercised against a live/test
 * Razorpay account in this environment (no merchant credentials) —
 * tests inject a fake adapter via setPaymentProviderForTests(). Nothing
 * in the production path fakes a successful payment.
 */
export interface ProviderCredentials {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface CreateProviderOrderInput {
  amountPaise: bigint;
  currency: 'INR';
  receipt: string; // our order number
  notes?: Record<string, string>;
}

export interface ProviderOrder {
  providerOrderId: string;
  amountPaise: bigint;
  currency: string;
  status: string;
}

export interface CreateRefundInput {
  providerPaymentId: string;
  amountPaise: bigint;
  notes?: Record<string, string>;
}

export interface ProviderRefund {
  providerRefundId: string;
  amountPaise: bigint;
  status: string; // provider status, e.g. 'pending' | 'processed' | 'failed'
}

export interface PaymentProvider {
  readonly name: 'RAZORPAY';
  createOrder(creds: ProviderCredentials, input: CreateProviderOrderInput): Promise<ProviderOrder>;
  createRefund(creds: ProviderCredentials, input: CreateRefundInput): Promise<ProviderRefund>;
  /** HMAC-SHA256 over the RAW request body, constant-time compared. */
  verifyWebhookSignature(rawBody: Buffer, signature: string, webhookSecret: string): boolean;
}

function providerError(message: string): ApiError {
  return new ApiError(502, 'PAYMENT_PROVIDER_ERROR', message);
}

export class RazorpayProvider implements PaymentProvider {
  readonly name = 'RAZORPAY' as const;
  private readonly baseUrl = 'https://api.razorpay.com/v1';

  private async request(
    creds: ProviderCredentials,
    path: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const auth = Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64');
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          authorization: `Basic ${auth}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw providerError('Payment provider unreachable. Please retry.');
    }
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !data) {
      // Provider error detail stays server-side; client gets a generic 502.
      console.error(`razorpay ${path} failed: HTTP ${res.status}`);
      throw providerError('Payment provider rejected the request.');
    }
    return data;
  }

  async createOrder(
    creds: ProviderCredentials,
    input: CreateProviderOrderInput,
  ): Promise<ProviderOrder> {
    const data = await this.request(creds, '/orders', {
      // Razorpay amounts are in the smallest currency unit (paise for INR).
      amount: Number(input.amountPaise),
      currency: input.currency,
      receipt: input.receipt,
      notes: input.notes ?? {},
    });
    if (typeof data.id !== 'string' || typeof data.amount !== 'number') {
      throw providerError('Unexpected payment provider response.');
    }
    return {
      providerOrderId: data.id,
      amountPaise: BigInt(data.amount),
      currency: typeof data.currency === 'string' ? data.currency : input.currency,
      status: typeof data.status === 'string' ? data.status : 'created',
    };
  }

  async createRefund(
    creds: ProviderCredentials,
    input: CreateRefundInput,
  ): Promise<ProviderRefund> {
    const data = await this.request(
      creds,
      `/payments/${encodeURIComponent(input.providerPaymentId)}/refunds`,
      { amount: Number(input.amountPaise), notes: input.notes ?? {} },
    );
    if (typeof data.id !== 'string' || typeof data.amount !== 'number') {
      throw providerError('Unexpected payment provider response.');
    }
    return {
      providerRefundId: data.id,
      amountPaise: BigInt(data.amount),
      status: typeof data.status === 'string' ? data.status : 'pending',
    };
  }

  verifyWebhookSignature(rawBody: Buffer, signature: string, webhookSecret: string): boolean {
    const expected = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}

let activeProvider: PaymentProvider = new RazorpayProvider();

export function getPaymentProvider(): PaymentProvider {
  return activeProvider;
}

/** Test seam only: inject a fake adapter so tests make no live calls. */
export function setPaymentProviderForTests(provider: PaymentProvider | null): void {
  activeProvider = provider ?? new RazorpayProvider();
}
