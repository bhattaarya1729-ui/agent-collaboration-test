import type { CustomerType, OrderStatus, PaymentMethod, PurchaseType, Role } from "./types";

/**
 * Stage 4/5 commerce helpers. Contract: docs/api-contract.md (Commerce +
 * Payments). The backend is the source of truth for prices, totals, stock,
 * permissions and payment confirmation — nothing here computes a price or
 * total, marks anything paid, or invents a field. These helpers only label
 * contracted values, mirror validation for UX, and decide which contracted
 * actions to offer (backend enforces regardless).
 */

export const ORDER_STATUSES: OrderStatus[] = [
  "PENDING_PAYMENT", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED", "REFUNDED",
];
export function orderStatusLabel(s: OrderStatus): string {
  const labels: Record<OrderStatus, string> = {
    PENDING_PAYMENT: "Pending payment",
    CONFIRMED: "Confirmed",
    SHIPPED: "Shipped",
    DELIVERED: "Delivered",
    CANCELLED: "Cancelled",
    REFUNDED: "Refunded",
  };
  return labels[s] ?? s;
}
export function orderStatusTone(s: OrderStatus): "success" | "neutral" | "warning" | "danger" {
  switch (s) {
    case "CONFIRMED": case "DELIVERED": return "success";
    case "PENDING_PAYMENT": case "SHIPPED": return "warning";
    case "CANCELLED": case "REFUNDED": return "danger";
    default: return "neutral";
  }
}
export function paymentMethodLabel(m: PaymentMethod): string {
  const labels: Record<PaymentMethod, string> = {
    COD: "Cash on delivery",
    MANUAL: "Manual / offline payment",
    ONLINE: "Online payment (Razorpay)",
  };
  return labels[m] ?? m;
}
export function customerTypeLabel(t: CustomerType): string {
  return t === "WHOLESALE" ? "Wholesale" : "Retail";
}

/**
 * Contract state machine: PENDING_PAYMENT → CONFIRMED → SHIPPED → DELIVERED;
 * CANCELLED from PENDING_PAYMENT or CONFIRMED. RBAC: STAFF confirm + ship;
 * OWNER/ADMIN additionally deliver + cancel. REFUNDED is webhook-driven only.
 */
export function allowedOrderTransitions(
  status: OrderStatus, role: Role | null | undefined,
): OrderStatus[] {
  if (!role) return [];
  const manage = role === "OWNER" || role === "ADMIN";
  switch (status) {
    case "PENDING_PAYMENT": return manage ? ["CONFIRMED", "CANCELLED"] : ["CONFIRMED"];
    case "CONFIRMED": return manage ? ["SHIPPED", "CANCELLED"] : ["SHIPPED"];
    case "SHIPPED": return manage ? ["DELIVERED"] : [];
    default: return [];
  }
}
export function transitionLabel(s: OrderStatus): string {
  const labels: Partial<Record<OrderStatus, string>> = {
    CONFIRMED: "Confirm order",
    SHIPPED: "Mark shipped",
    DELIVERED: "Mark delivered",
    CANCELLED: "Cancel order",
  };
  return labels[s] ?? s;
}

/** ONLINE orders confirm only via signed webhook — poll while pending. */
export function shouldPollOrder(status: OrderStatus, method: PaymentMethod): boolean {
  return status === "PENDING_PAYMENT" && method === "ONLINE";
}
export function isTerminalOrderStatus(s: OrderStatus): boolean {
  return s === "DELIVERED" || s === "CANCELLED" || s === "REFUNDED";
}

/**
 * Client-side mirror of the contracted cart pricing rules, for UX only
 * (backend re-checks and returns 400): ENQUIRY_ONLY never cartable;
 * WHOLESALE product needs a WHOLESALE customer and quantity >= minOrderQty.
 */
export function addToCartError(input: {
  purchaseType: PurchaseType; minOrderQty: number;
  customerType: CustomerType; quantity: number; variantCount: number;
}): string | null {
  if (input.purchaseType === "ENQUIRY_ONLY")
    return "This product is available on enquiry only and cannot be added to the cart.";
  if (input.variantCount === 0)
    return "This product has no purchasable options yet. Contact the store to order.";
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 100000)
    return "Quantity must be a whole number of 1 or more.";
  if (input.purchaseType === "WHOLESALE" && input.customerType !== "WHOLESALE")
    return "This is a wholesale-only product. Switch to wholesale buying to add it.";
  if (input.purchaseType === "WHOLESALE" && input.quantity < input.minOrderQty)
    return `Minimum order quantity for this product is ${input.minOrderQty}.`;
  return null;
}
export function defaultCartQuantity(purchaseType: PurchaseType, minOrderQty: number): number {
  return purchaseType === "WHOLESALE" ? Math.max(1, minOrderQty) : 1;
}
export function quantityError(value: string): string | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 100000)
    return "Quantity must be a whole number of 1 or more.";
  return null;
}

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export function gstinError(value: string, required = false): string | null {
  const v = value.trim().toUpperCase();
  if (!v) return required ? "Enter a GSTIN." : null;
  return GSTIN_PATTERN.test(v) ? null : "Enter a valid 15-character GSTIN.";
}
export function pincodeError(value: string): string | null {
  return /^[1-9][0-9]{5}$/.test(value.trim()) ? null : "Enter a valid 6-digit pincode.";
}
export function phoneError(value: string, required = false): string | null {
  const v = value.trim();
  if (!v) return required ? "Enter a phone number." : null;
  return v.length >= 5 && v.length <= 20 ? null : "Phone must be 5–20 characters.";
}

/** GST rate: merchant-configured percent in the UI, basis points in the API. */
export function taxPercentToBps(value: string): number | null {
  const v = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const bps = Math.round(Number(v) * 100);
  return bps >= 0 && bps <= 10000 ? bps : null;
}
export function bpsToTaxPercent(bps: number | undefined): string {
  if (!bps) return "0";
  return (bps / 100).toFixed(2).replace(/\.?0+$/, "");
}
export function taxRateLabel(bps: number): string {
  return `${bpsToTaxPercent(bps)}% GST`;
}

/** Razorpay key ids: rzp_test_… is test mode, rzp_live_… is live. Display only. */
export function razorpayKeyMode(keyId: string): "test" | "live" | "unknown" {
  if (keyId.startsWith("rzp_test_")) return "test";
  if (keyId.startsWith("rzp_live_")) return "live";
  return "unknown";
}
export function paymentConfigError(input: {
  keyId: string; keySecret: string; webhookSecret: string;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.keyId.trim().length < 8 || input.keyId.trim().length > 128)
    errors.keyId = "Enter your Razorpay key ID (starts with rzp_test_ or rzp_live_).";
  if (input.keySecret.length < 8 || input.keySecret.length > 256)
    errors.keySecret = "Enter your Razorpay key secret.";
  if (input.webhookSecret.length < 8 || input.webhookSecret.length > 256)
    errors.webhookSecret = "Enter the webhook secret you set in Razorpay.";
  return errors;
}
