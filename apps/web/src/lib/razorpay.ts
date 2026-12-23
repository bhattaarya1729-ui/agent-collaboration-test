import type { PaymentInitiation } from "./types";

/**
 * Razorpay Checkout.js integration, exactly as contracted: the merchant's
 * public keyId + providerOrderId + amount come from our API; no secret ever
 * reaches the browser. Widget success is NOT payment confirmation — the
 * order confirms only via the signed webhook, so callers must poll the
 * tracking/order status afterwards and never mark an order paid locally.
 */
interface RazorpayOptions {
  key: string; amount: number; currency: string; order_id: string;
  name?: string; description?: string;
  prefill?: { name?: string; email?: string; contact?: string };
  handler: (response: unknown) => void;
  modal?: { ondismiss?: () => void };
}
interface RazorpayInstance { open: () => void }
declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let scriptPromise: Promise<boolean> | null = null;
export function loadRazorpayCheckout(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  scriptPromise ??= new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => { scriptPromise = null; resolve(false); };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export type RazorpayOutcome = "submitted" | "dismissed" | "unavailable";

/** Open the widget. "submitted" only means Razorpay accepted the attempt. */
export async function openRazorpayCheckout(input: {
  payment: PaymentInitiation;
  storeName: string;
  orderNumber: string;
  prefill?: { name?: string; email?: string; contact?: string };
}): Promise<RazorpayOutcome> {
  const loaded = await loadRazorpayCheckout();
  if (!loaded || !window.Razorpay) return "unavailable";
  return new Promise<RazorpayOutcome>((resolve) => {
    let settled = false;
    const settle = (o: RazorpayOutcome) => { if (!settled) { settled = true; resolve(o); } };
    const rzp = new window.Razorpay!({
      key: input.payment.keyId,
      amount: input.payment.amountPaise,
      currency: input.payment.currency,
      order_id: input.payment.providerOrderId,
      name: input.storeName,
      description: `Order ${input.orderNumber}`,
      prefill: input.prefill,
      handler: () => settle("submitted"),
      modal: { ondismiss: () => settle("dismissed") },
    });
    rzp.open();
  });
}
