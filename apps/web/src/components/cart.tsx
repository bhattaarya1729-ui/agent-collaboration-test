"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Alert, Button, ButtonLink, Field, Input, Logo, Select } from "./ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { CART_UPDATED_EVENT, clearStoredCart, loadStoredCart, saveStoredCart } from "@/lib/cart";
import { addToCartError, customerTypeLabel, defaultCartQuantity } from "@/lib/commerce";
import { formatPaise } from "@/lib/format";
import type { CustomerType, Product } from "@/lib/types";

/** Storefront header with cart + tracking links (cart count from the API). */
export function StorefrontHeader({ slug, storeName }: { slug: string; storeName?: string }) {
  const [count, setCount] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    const stored = loadStoredCart(slug);
    if (!stored) { setCount(0); return; }
    try {
      const { cart } = await api.getCart(stored.token);
      setCount(cart.items.reduce((n, i) => n + i.quantity, 0));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) clearStoredCart(slug);
      setCount(0);
    }
  }, [slug]);
  useEffect(() => {
    void refresh();
    const onUpdate = () => void refresh();
    window.addEventListener(CART_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(CART_UPDATED_EVENT, onUpdate);
  }, [refresh]);
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <Link href={`/store/${slug}`} aria-label={`${storeName ?? "Store"} home`}><Logo /></Link>
        <nav aria-label="Storefront" className="flex flex-wrap items-center gap-4 text-sm font-semibold">
          <Link className="text-accent underline" href={`/store/${slug}`}>Shop</Link>
          <Link className="text-accent underline" href={`/store/${slug}/track`}>Track order</Link>
          <Link className="text-accent underline" href={`/store/${slug}/cart`}>
            Cart{count ? ` (${count})` : ""}
          </Link>
          <Link className="text-ink-soft underline" href="/login">Merchant login</Link>
        </nav>
      </div>
    </header>
  );
}

/**
 * Add-to-cart for a published, non-enquiry product. Variant + quantity +
 * retail/wholesale buying type; the cart is created on first add with the
 * chosen customerType (contract), prices/totals always from the backend.
 */
export function AddToCart({ slug, product }: { slug: string; product: Product }) {
  const [variantId, setVariantId] = useState(product.variants[0]?.id ?? "");
  const [customerType, setCustomerType] = useState<CustomerType>(
    product.purchaseType === "WHOLESALE" ? "WHOLESALE" : "RETAIL");
  const [quantity, setQuantity] = useState(
    String(defaultCartQuantity(product.purchaseType, product.minOrderQty)));
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [typeConflict, setTypeConflict] = useState(false);

  useEffect(() => {
    const stored = loadStoredCart(slug);
    if (stored && product.purchaseType !== "WHOLESALE") setCustomerType(stored.customerType);
  }, [slug, product.purchaseType]);

  if (product.purchaseType === "ENQUIRY_ONLY") return null;
  if (product.variants.length === 0) {
    return (
      <p className="mt-8 rounded-lg bg-accent-soft px-4 py-3 text-sm text-ink-soft">
        This product has no purchasable options yet. Contact the store to order.
      </p>
    );
  }
  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0]!;

  const doAdd = async (forceNewCart: boolean) => {
    const qty = Number(quantity);
    const local = addToCartError({
      purchaseType: product.purchaseType, minOrderQty: product.minOrderQty,
      customerType, quantity: qty, variantCount: product.variants.length,
    });
    if (local) { setError(local); return; }
    if (variant.stock < qty) {
      setError(`Only ${variant.stock} in stock for ${variant.name}. Reduce the quantity or choose another option.`);
      return;
    }
    setBusy(true); setError(null); setAdded(false);
    try {
      let stored = forceNewCart ? null : loadStoredCart(slug);
      if (stored && stored.customerType !== customerType) {
        // Cart customerType is fixed at creation; don't silently switch it.
        const { cart } = await api.getCart(stored.token).catch(() => ({ cart: null }));
        if (cart && cart.items.length > 0) { setTypeConflict(true); setBusy(false); return; }
        stored = null;
      }
      if (!stored) {
        const created = await api.createCart(slug, customerType);
        stored = { token: created.cartToken, customerType };
        saveStoredCart(slug, stored);
      }
      try {
        await api.addCartItem(stored.token, variant.id, qty);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          // Expired/converted cart: start a fresh one and retry once.
          clearStoredCart(slug);
          const created = await api.createCart(slug, customerType);
          saveStoredCart(slug, { token: created.cartToken, customerType });
          await api.addCartItem(created.cartToken, variant.id, qty);
        } else throw err;
      }
      setTypeConflict(false);
      setAdded(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void doAdd(false); };

  return (
    <form onSubmit={submit} noValidate className="mt-8 space-y-4 rounded-[var(--radius-card)] border border-line bg-surface p-5">
      <h2 className="font-semibold">Buy this product</h2>
      {error ? <Alert>{error}</Alert> : null}
      {added ? (
        <Alert tone="success">
          Added to your cart.{" "}
          <Link className="font-bold underline" href={`/store/${slug}/cart`}>View cart</Link>
        </Alert>
      ) : null}
      {typeConflict ? (
        <Alert tone="warning">
          Your cart is a {customerTypeLabel(loadStoredCart(slug)?.customerType ?? "RETAIL").toLowerCase()} cart,
          so {customerTypeLabel(customerType).toLowerCase()} items cannot be added to it.{" "}
          <button type="button" className="font-bold underline" onClick={() => void doAdd(true)}>
            Start a new {customerTypeLabel(customerType).toLowerCase()} cart instead
          </button>{" "}
          (your current cart items will be left behind).
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Option" htmlFor="atc-variant">
          <Select id="atc-variant" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
            {product.variants.map((v) => (
              <option key={v.id} value={v.id} disabled={v.stock === 0}>
                {v.name} — {formatPaise(v.pricePaise)}{v.stock === 0 ? " (out of stock)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Buying as" htmlFor="atc-type"
          hint={product.purchaseType === "WHOLESALE"
            ? `Wholesale only · minimum ${product.minOrderQty}`
            : product.minOrderQty > 1
              ? `Wholesale price from ${product.minOrderQty}+ units`
              : undefined}>
          <Select id="atc-type" value={customerType}
            onChange={(e) => setCustomerType(e.target.value as CustomerType)}>
            <option value="RETAIL">Retail</option>
            <option value="WHOLESALE">Wholesale</option>
          </Select>
        </Field>
        <Field label="Quantity" htmlFor="atc-qty">
          <Input id="atc-qty" inputMode="numeric" min={1} value={quantity}
            onChange={(e) => setQuantity(e.target.value)} />
        </Field>
      </div>
      <p className="text-sm text-ink-soft">
        {variant.stock > 0 ? `Available quantity: ${variant.stock}.` : "Out of stock."}{" "}
        Final price, GST and total are calculated by the store at cart and checkout.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={busy} disabled={variant.stock === 0}>Add to cart</Button>
        <ButtonLink variant="secondary" href={`/store/${slug}/cart`}>View cart</ButtonLink>
      </div>
    </form>
  );
}
