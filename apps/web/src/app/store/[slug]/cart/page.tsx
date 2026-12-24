"use client";
import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { StorefrontHeader } from "@/components/cart";
import { TotalsBlock } from "@/components/commerce-display";
import { Alert, Button, ButtonLink, Card, EmptyState, Input, LoadingRows } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { clearStoredCart, loadStoredCart, notifyCartUpdated } from "@/lib/cart";
import { customerTypeLabel, quantityError, taxRateLabel } from "@/lib/commerce";
import { formatPaise } from "@/lib/format";
import type { Cart } from "@/lib/types";

/**
 * Guest cart page. Prices/totals are re-resolved by the backend on every
 * read; unavailable lines (unpublished / pricing rule no longer holds) are
 * shown with null prices, excluded from totals, and must be removed before
 * checkout (backend rejects them with 400).
 */
function CartView({ slug }: { slug: string }) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});

  const apply = useCallback((c: Cart) => {
    setCart(c);
    setQuantities(Object.fromEntries(c.items.map((i) => [i.itemId, String(i.quantity)])));
    notifyCartUpdated(slug);
  }, [slug]);

  const load = useCallback(async () => {
    const stored = loadStoredCart(slug);
    if (!stored) { setCart(null); setLoading(false); return; }
    try {
      apply((await api.getCart(stored.token)).cart);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        clearStoredCart(slug);
        setCart(null);
        setError("Your previous cart expired or was already checked out. Start a new cart from the shop.");
      } else setError(errorMessage(err));
    } finally { setLoading(false); }
  }, [slug, apply]);
  useEffect(() => { void load(); }, [load]);

  const mutate = async (itemId: string, fn: (token: string) => Promise<{ cart: Cart }>) => {
    const stored = loadStoredCart(slug);
    if (!stored) return;
    setBusyItem(itemId); setError(null);
    try {
      apply((await fn(stored.token)).cart);
    } catch (err) {
      setError(errorMessage(err));
      void load();
    } finally { setBusyItem(null); }
  };
  const updateQty = (itemId: string) => {
    const err = quantityError(quantities[itemId] ?? "");
    if (err) { setError(err); return; }
    void mutate(itemId, (t) => api.updateCartItem(t, itemId, Number(quantities[itemId])));
  };

  if (loading) return <LoadingRows label="Loading your cart" />;
  const hasUnavailable = cart?.items.some((i) => !i.available) ?? false;

  return (
    <div>
      <h1 className="text-4xl font-extrabold">Your cart</h1>
      {cart ? (
        <p className="mt-1 text-sm text-ink-soft">
          {customerTypeLabel(cart.customerType)} cart · prices and GST are calculated by the store
          and refreshed whenever you view this page.
        </p>
      ) : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {!cart || cart.items.length === 0 ? (
        <div className="mt-6">
          <EmptyState title="Your cart is empty"
            body="Add products from the shop and they will appear here with store-calculated prices."
            action={<ButtonLink href={`/store/${slug}`}>Browse products</ButtonLink>} />
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
          <Card>
            <ul className="divide-y divide-line">
              {cart.items.map((i) => (
                <li key={i.itemId} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link className="font-semibold hover:underline"
                        href={`/store/${slug}/products/${i.productId}`}>{i.productName}</Link>
                      <p className="text-sm text-ink-soft">
                        {i.variantName} · SKU {i.sku}
                        {i.purchaseTypeApplied ? ` · ${customerTypeLabel(i.purchaseTypeApplied)} price` : ""}
                      </p>
                      {i.available && i.unitPricePaise !== null ? (
                        <p className="mt-1 text-sm">
                          {formatPaise(i.unitPricePaise)} each
                          {i.taxPaise !== null && i.taxPaise > 0
                            ? <span className="text-ink-soft"> · GST {formatPaise(i.taxPaise)} ({taxRateLabel(i.taxRateBps)})</span>
                            : null}
                        </p>
                      ) : (
                        <p className="mt-1 text-sm font-medium text-danger" role="alert">
                          No longer available at the previous price — remove this item to check out.
                        </p>
                      )}
                    </div>
                    <p className="font-semibold">
                      {i.lineTotalPaise !== null ? formatPaise(i.lineTotalPaise) : "—"}
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <div>
                      <label htmlFor={`qty-${i.itemId}`} className="mb-1 block text-xs font-medium text-ink-soft">
                        Quantity for {i.productName}
                      </label>
                      <Input id={`qty-${i.itemId}`} inputMode="numeric" className="w-24"
                        value={quantities[i.itemId] ?? String(i.quantity)}
                        onChange={(e) => setQuantities((q) => ({ ...q, [i.itemId]: e.target.value }))} />
                    </div>
                    <Button variant="secondary" loading={busyItem === i.itemId}
                      onClick={() => updateQty(i.itemId)}>Update</Button>
                    <Button variant="ghost" loading={busyItem === i.itemId}
                      onClick={() => void mutate(i.itemId, (t) => api.removeCartItem(t, i.itemId))}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="h-fit">
            <h2 className="mb-3 font-semibold">Order summary</h2>
            <TotalsBlock subtotalPaise={cart.subtotalPaise} taxPaise={cart.taxPaise} totalPaise={cart.totalPaise} />
            {hasUnavailable ? (
              <p className="mt-3 text-sm font-medium text-danger" role="alert">
                Remove unavailable items before checkout — they are not included in the total.
              </p>
            ) : null}
            <div className="mt-5 space-y-2">
              {hasUnavailable ? (
                <Button disabled className="w-full">Proceed to checkout</Button>
              ) : (
                <ButtonLink href={`/store/${slug}/checkout`} >Proceed to checkout</ButtonLink>
              )}
              <p><Link className="text-sm font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href={`/store/${slug}`}>
                Continue shopping</Link></p>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

export default function CartPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <div id="main" className="min-h-screen">
      <StorefrontHeader slug={slug} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6"><CartView slug={slug} /></main>
    </div>
  );
}
