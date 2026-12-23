import { randomBytes } from 'node:crypto';
import { badRequest } from '../../lib/errors.js';
import { hashToken } from '../auth/tokens.js';

/**
 * Stage 4 commerce shared logic: price resolution, tax, guest tokens.
 *
 * PRICE RESOLUTION ALGORITHM (contract, docs/api-contract.md):
 * Cart items always reference a variant; the variant's pricePaise is the
 * retail unit price. Given product.purchaseType, cart customerType and qty:
 *  1. ENQUIRY_ONLY            -> 400 (never cartable).
 *  2. WHOLESALE product + RETAIL customer -> 400.
 *  3. WHOLESALE customer + (WHOLESALE|BOTH) product + qty >= minOrderQty
 *     -> wholesale unit price = variant.wholesalePricePaise
 *        ?? min(product.wholesalePricePaise, variant retail)  [variant
 *        overrides product; product-level fallback capped at variant retail]
 *        ?? variant retail (no wholesale price set anywhere)
 *     applied type WHOLESALE.
 *  4. WHOLESALE product + WHOLESALE customer + qty < minOrderQty -> 400
 *     (wholesale-only products cannot be bought below the minimum).
 *  5. Otherwise (RETAIL customer, or BOTH product below minOrderQty, or
 *     RETAIL-only product for any customer) -> retail unit price,
 *     applied type RETAIL.
 * Prices are always resolved server-side at cart read and again at
 * checkout; client-sent prices/totals are rejected as unknown fields.
 */
export type CustomerType = 'RETAIL' | 'WHOLESALE';

export interface PricedVariant {
  pricePaise: bigint;
  wholesalePricePaise: bigint | null;
}
export interface PricedProduct {
  purchaseType: string;
  wholesalePricePaise: bigint | null;
  minOrderQty: number;
}

export function resolveUnitPrice(
  product: PricedProduct,
  variant: PricedVariant,
  customerType: CustomerType,
  quantity: number,
): { unitPricePaise: bigint; applied: 'RETAIL' | 'WHOLESALE' } {
  if (product.purchaseType === 'ENQUIRY_ONLY') {
    throw badRequest('This product is enquiry-only and cannot be added to a cart.');
  }
  if (product.purchaseType === 'WHOLESALE' && customerType === 'RETAIL') {
    throw badRequest('This product is wholesale-only.');
  }
  const wholesaleEligible =
    customerType === 'WHOLESALE' &&
    (product.purchaseType === 'WHOLESALE' || product.purchaseType === 'BOTH');
  if (wholesaleEligible && quantity >= product.minOrderQty) {
    let unit = variant.wholesalePricePaise;
    if (unit === null && product.wholesalePricePaise !== null) {
      unit =
        product.wholesalePricePaise < variant.pricePaise
          ? product.wholesalePricePaise
          : variant.pricePaise;
    }
    return { unitPricePaise: unit ?? variant.pricePaise, applied: 'WHOLESALE' };
  }
  if (product.purchaseType === 'WHOLESALE' && quantity < product.minOrderQty) {
    throw badRequest(`Minimum order quantity for this product is ${product.minOrderQty}.`);
  }
  return { unitPricePaise: variant.pricePaise, applied: 'RETAIL' };
}

/**
 * GST per line: tax = round-half-up(lineSubtotal * taxRateBps / 10000).
 * BigInt arithmetic (amounts are non-negative, so adding half the divisor
 * before floor division is exact round-half-up). Order tax = sum of line
 * taxes; totals are sums of line values. taxRateBps is merchant-configured
 * per product (default 0) — flexible config, no hardcoded legal rates.
 */
export function lineTaxPaise(lineSubtotalPaise: bigint, taxRateBps: number): bigint {
  return (lineSubtotalPaise * BigInt(taxRateBps) + 5000n) / 10000n;
}

/** Indian GSTIN format (15 chars). Format check only, not a registry lookup. */
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const normalizeGstin = (v: string): string => v.trim().toUpperCase();

/**
 * Guest tokens (cart, order tracking): "<tenantId>.<secret>", 32 random
 * bytes. The tenant prefix lets the server set RLS context from the
 * server-issued token itself (same pattern as invitations); only the
 * SHA-256 hash of the whole token is stored, raw token returned once.
 */
export function issueTenantToken(tenantId: string): { token: string; tokenHash: string } {
  const token = `${tenantId}.${randomBytes(32).toString('base64url')}`;
  return { token, tokenHash: hashToken(token) };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Extracts the tenant prefix from a guest token; null if malformed. */
export function tenantFromToken(token: string | undefined): string | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const tenantId = token.slice(0, dot);
  return UUID_REGEX.test(tenantId) ? tenantId : null;
}

export const CART_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const RESERVATION_TTL_MS = 30 * 60 * 1000;
