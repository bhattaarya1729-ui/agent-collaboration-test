import type { CustomerType } from "./types";

/**
 * Guest cart token handling (contract: opaque token returned once at cart
 * creation, sent as the X-Cart-Token header, stored hashed server-side,
 * 7-day expiry). It is a guest-cart capability, not an auth credential —
 * merchant sessions stay in the HttpOnly cookie and never touch storage.
 * The token is kept per store slug so a returning guest keeps their cart;
 * it is cleared on checkout conversion or when the API returns 404.
 */
const keyFor = (slug: string) => `shopfront.cart.${slug}`;
export const CART_UPDATED_EVENT = "shopfront:cart-updated";

export interface StoredCart { token: string; customerType: CustomerType }

export function loadStoredCart(slug: string): StoredCart | null {
  try {
    const raw = window.localStorage.getItem(keyFor(slug));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredCart>;
    if (typeof parsed.token !== "string" || !parsed.token) return null;
    return {
      token: parsed.token,
      customerType: parsed.customerType === "WHOLESALE" ? "WHOLESALE" : "RETAIL",
    };
  } catch {
    return null;
  }
}
export function saveStoredCart(slug: string, cart: StoredCart): void {
  try {
    window.localStorage.setItem(keyFor(slug), JSON.stringify(cart));
  } catch { /* storage unavailable: cart still works for this page view */ }
  notifyCartUpdated(slug);
}
export function clearStoredCart(slug: string): void {
  try {
    window.localStorage.removeItem(keyFor(slug));
  } catch { /* ignore */ }
  notifyCartUpdated(slug);
}
export function notifyCartUpdated(slug: string): void {
  window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { slug } }));
}

/** One idempotency key per checkout attempt; reused on retry of that attempt. */
export function newIdempotencyKey(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `checkout-${Date.now().toString(36)}-${rand}`;
}
