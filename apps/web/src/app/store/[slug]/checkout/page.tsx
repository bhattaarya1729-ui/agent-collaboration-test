"use client";
import { use, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StorefrontHeader } from "@/components/cart";
import { TotalsBlock } from "@/components/commerce-display";
import { Alert, Button, ButtonLink, Card, EmptyState, Field, Input, LoadingRows } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { clearStoredCart, loadStoredCart, newIdempotencyKey } from "@/lib/cart";
import { customerTypeLabel, gstinError, paymentMethodLabel, phoneError, pincodeError } from "@/lib/commerce";
import { emailError, formatPaise } from "@/lib/format";
import { openRazorpayCheckout } from "@/lib/razorpay";
import type { Cart, PaymentMethod } from "@/lib/types";

const METHODS: { value: PaymentMethod; hint: string }[] = [
  { value: "COD", hint: "Pay when your order is delivered. The store confirms your order first." },
  { value: "MANUAL", hint: "Pay the store directly (bank transfer / UPI as arranged with the store)." },
  { value: "ONLINE", hint: "Pay now with Razorpay. Your order is confirmed once the store receives the payment confirmation." },
];

/**
 * Guest checkout (contract: customer + shippingAddress + paymentMethod).
 * Totals shown are the backend cart totals; the order total is frozen by
 * the backend at checkout. ONLINE opens Razorpay Checkout.js with the
 * API-issued keyId/providerOrderId and then polls tracking — widget
 * success alone never marks the order paid.
 */
function CheckoutView({ slug }: { slug: string }) {
  const router = useRouter();
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [providerFailed, setProviderFailed] = useState(false);
  const [placedNoToken, setPlacedNoToken] = useState<string | null>(null);
  const idempotencyKey = useRef(newIdempotencyKey());
  const [form, setForm] = useState({
    name: "", email: "", phone: "", gstin: "",
    line1: "", line2: "", city: "", state: "", pincode: "",
  });
  const [method, setMethod] = useState<PaymentMethod>("COD");
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const load = useCallback(async () => {
    const stored = loadStoredCart(slug);
    if (!stored) { setLoading(false); return; }
    try {
      setCart((await api.getCart(stored.token)).cart);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) clearStoredCart(slug);
      else setError(errorMessage(err));
    } finally { setLoading(false); }
  }, [slug]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingRows label="Loading checkout" />;
  if (!cart || cart.items.length === 0) {
    return (
      <EmptyState title="Nothing to check out"
        body="Your cart is empty or has expired. Add products from the shop first."
        action={<ButtonLink href={`/store/${slug}`}>Browse products</ButtonLink>} />
    );
  }
  const hasUnavailable = cart.items.some((i) => !i.available);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!form.name.trim()) local["customer.name"] = "Enter your name.";
    if (form.email.trim() && emailError(form.email)) local["customer.email"] = emailError(form.email)!;
    const ph = phoneError(form.phone); if (ph) local["customer.phone"] = ph;
    const gs = gstinError(form.gstin); if (gs) local["customer.gstin"] = gs;
    if (!form.line1.trim()) local["shippingAddress.line1"] = "Enter your address.";
    if (!form.city.trim()) local["shippingAddress.city"] = "Enter your city.";
    if (!form.state.trim()) local["shippingAddress.state"] = "Enter your state.";
    const pin = pincodeError(form.pincode); if (pin) local["shippingAddress.pincode"] = pin;
    setErrors(local);
    if (Object.keys(local).length) return;
    const stored = loadStoredCart(slug);
    if (!stored) { setError("Your cart has expired. Please add the products again."); return; }
    setBusy(true); setError(null); setProviderFailed(false);
    try {
      const result = await api.checkout(stored.token, idempotencyKey.current, {
        customer: {
          name: form.name.trim(),
          ...(form.email.trim() ? { email: form.email.trim() } : {}),
          ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
          ...(form.gstin.trim() ? { gstin: form.gstin.trim().toUpperCase() } : {}),
          customerType: cart.customerType,
        },
        shippingAddress: {
          line1: form.line1.trim(),
          ...(form.line2.trim() ? { line2: form.line2.trim() } : {}),
          city: form.city.trim(), state: form.state.trim(),
          pincode: form.pincode.trim(), country: "IN",
        },
        paymentMethod: method,
      });
      clearStoredCart(slug);
      if (method === "ONLINE" && result.payment) {
        const outcome = await openRazorpayCheckout({
          payment: result.payment, storeName: slug, orderNumber: result.order.orderNumber,
          prefill: { name: form.name.trim(), email: form.email.trim() || undefined, contact: form.phone.trim() || undefined },
        });
        if (outcome === "unavailable") {
          setError("The payment window could not be loaded. Your order is placed and awaiting payment — use the tracking page to retry payment.");
        }
      }
      if (result.trackingToken) {
        router.replace(
          `/store/${slug}/orders/${result.order.orderNumber}?token=${encodeURIComponent(result.trackingToken)}&placed=1`);
      } else {
        // Idempotent replay: token is returned once only (contract).
        setPlacedNoToken(result.order.orderNumber);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        if (err.code === "PAYMENT_NOT_CONFIGURED") {
          setError("This store has not configured online payments yet. Choose cash on delivery or manual payment instead.");
        } else if (err.status === 502) {
          // Order exists PENDING_PAYMENT, payment FAILED (contract). Retrying
          // with the same idempotency key replays the order and re-initiates.
          setProviderFailed(true);
          setError("The payment provider could not start your payment. Your order may already be placed and awaiting payment — retry below to re-initiate payment for the same order, or contact the store. Do not place a second order.");
        } else if (err.status === 409) {
          setError(`${err.message} Review your cart quantities and try again.`);
          void load();
        } else setError(errorMessage(err));
      } else setError(errorMessage(err));
    } finally { setBusy(false); }
  };

  if (placedNoToken) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <h1 className="text-2xl font-bold">Order {placedNoToken} placed</h1>
        <p className="mt-2 text-sm text-ink-soft">
          {method === "ONLINE"
            ? "Payment confirmation is received by the store directly from the payment provider; the order is confirmed only after that. Keep your order number and contact the store if you need the tracking link."
            : "The store will confirm your order. Keep your order number for reference."}
        </p>
        <p className="mt-4"><ButtonLink href={`/store/${slug}`}>Continue shopping</ButtonLink></p>
      </Card>
    );
  }

  return (
    <div>
      <h1 className="text-4xl font-extrabold">Checkout</h1>
      <p className="mt-1 text-sm text-ink-soft">
        {customerTypeLabel(cart.customerType)} order · guest checkout, no account needed.
      </p>
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {hasUnavailable ? (
        <div className="mt-4"><Alert tone="warning">
          Some cart items are no longer available.{" "}
          <Link className="font-bold underline" href={`/store/${slug}/cart`}>Review your cart</Link>{" "}
          and remove them before checking out.
        </Alert></div>
      ) : null}
      <form onSubmit={submit} noValidate className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Card>
            <h2 className="font-semibold">Your details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="co-name" error={errors["customer.name"]}>
                <Input id="co-name" value={form.name} onChange={set("name")} maxLength={200} autoComplete="name" />
              </Field>
              <Field label="Email (optional)" htmlFor="co-email" error={errors["customer.email"]}>
                <Input id="co-email" type="email" value={form.email} onChange={set("email")} autoComplete="email" />
              </Field>
              <Field label="Phone (optional)" htmlFor="co-phone" error={errors["customer.phone"]}>
                <Input id="co-phone" value={form.phone} onChange={set("phone")} autoComplete="tel" maxLength={20} />
              </Field>
              <Field label="GSTIN (optional, for B2B invoice)" htmlFor="co-gstin" error={errors["customer.gstin"]}>
                <Input id="co-gstin" value={form.gstin} onChange={set("gstin")} maxLength={15} />
              </Field>
            </div>
          </Card>
          <Card>
            <h2 className="font-semibold">Delivery address</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Address line 1" htmlFor="co-line1" error={errors["shippingAddress.line1"]}>
                <Input id="co-line1" value={form.line1} onChange={set("line1")} maxLength={200} autoComplete="address-line1" />
              </Field>
              <Field label="Address line 2 (optional)" htmlFor="co-line2">
                <Input id="co-line2" value={form.line2} onChange={set("line2")} maxLength={200} autoComplete="address-line2" />
              </Field>
              <Field label="City" htmlFor="co-city" error={errors["shippingAddress.city"]}>
                <Input id="co-city" value={form.city} onChange={set("city")} maxLength={100} autoComplete="address-level2" />
              </Field>
              <Field label="State" htmlFor="co-state" error={errors["shippingAddress.state"]}>
                <Input id="co-state" value={form.state} onChange={set("state")} maxLength={100} autoComplete="address-level1" />
              </Field>
              <Field label="Pincode" htmlFor="co-pincode" error={errors["shippingAddress.pincode"]}>
                <Input id="co-pincode" inputMode="numeric" value={form.pincode} onChange={set("pincode")} maxLength={6} autoComplete="postal-code" />
              </Field>
            </div>
          </Card>
          <Card>
            <fieldset>
              <legend className="font-semibold">Payment method</legend>
              <div className="mt-3 space-y-3">
                {METHODS.map((m) => (
                  <label key={m.value} className="flex cursor-pointer gap-3 rounded-lg border border-line p-4 has-checked:border-accent has-checked:bg-accent-soft">
                    <input type="radio" name="paymentMethod" value={m.value}
                      checked={method === m.value} onChange={() => setMethod(m.value)}
                      className="mt-1 h-4 w-4" />
                    <span>
                      <span className="block font-semibold">{paymentMethodLabel(m.value)}</span>
                      <span className="block text-sm text-ink-soft">{m.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </Card>
        </div>
        <Card className="h-fit">
          <h2 className="mb-3 font-semibold">Order summary</h2>
          <ul className="mb-3 space-y-1.5 text-sm">
            {cart.items.map((i) => (
              <li key={i.itemId} className="flex justify-between gap-3">
                <span className="min-w-0">{i.productName} × {i.quantity}</span>
                <span>{i.lineTotalPaise !== null ? formatPaise(i.lineTotalPaise) : "—"}</span>
              </li>
            ))}
          </ul>
          <TotalsBlock subtotalPaise={cart.subtotalPaise} taxPaise={cart.taxPaise} totalPaise={cart.totalPaise} />
          <p className="mt-3 text-xs text-ink-soft">
            Prices, GST and total are calculated by the store and frozen on your order.
          </p>
          <div className="mt-5">
            <Button type="submit" loading={busy} disabled={hasUnavailable} className="w-full">
              {providerFailed ? "Retry payment for this order"
                : method === "ONLINE" ? "Place order & pay online" : "Place order"}
            </Button>
          </div>
          <p className="mt-3 text-sm">
            <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href={`/store/${slug}/cart`}>Back to cart</Link>
          </p>
        </Card>
      </form>
    </div>
  );
}

export default function CheckoutPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return (
    <div id="main" className="min-h-screen">
      <StorefrontHeader slug={slug} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6"><CheckoutView slug={slug} /></main>
    </div>
  );
}
