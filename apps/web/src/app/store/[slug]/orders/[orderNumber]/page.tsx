"use client";
import { Suspense, use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { StorefrontHeader } from "@/components/cart";
import { OrderItemsTable, OrderStatusBadge, OrderTimeline, PaymentMethodText, TotalsBlock } from "@/components/commerce-display";
import { Alert, Button, ButtonLink, Card, EmptyState, LoadingRows } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { orderStatusLabel, shouldPollOrder } from "@/lib/commerce";
import { formatPaise } from "@/lib/format";
import { openRazorpayCheckout } from "@/lib/razorpay";
import type { PublicOrder } from "@/lib/types";

/**
 * Order confirmation + public tracking (contract: orderNumber + unguessable
 * tracking token; wrong/missing token never reveals the order). ONLINE
 * orders in PENDING_PAYMENT poll the tracking endpoint — confirmation
 * arrives only via the signed webhook, never from the widget. Guests can
 * re-initiate payment with the tracking token until reservation expiry.
 */
function TrackingView({ slug, orderNumber }: { slug: string; orderNumber: string }) {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const placed = searchParams.get("placed") === "1";
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [polls, setPolls] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!token) { setNotFound(true); setLoading(false); return; }
    try {
      const { order: o } = await api.trackOrder(slug, orderNumber, token);
      setOrder(o);
      setNotFound(false);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) setNotFound(true);
      else setError(errorMessage(err));
    } finally { setLoading(false); }
  }, [slug, orderNumber, token]);
  useEffect(() => { void load(); }, [load]);

  const polling = order ? shouldPollOrder(order.status, order.paymentMethod) : false;
  useEffect(() => {
    if (!polling || polls >= 40) return;
    timer.current = setTimeout(() => { setPolls((p) => p + 1); void load(); }, 5000);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [polling, polls, load, order]);

  const payNow = async () => {
    setPaying(true); setError(null);
    try {
      const { payment } = await api.initiatePublicPayment(slug, orderNumber, token);
      const outcome = await openRazorpayCheckout({
        payment, storeName: order?.store.name ?? slug, orderNumber,
      });
      if (outcome === "unavailable")
        setError("The payment window could not be loaded. Check your connection and try again.");
      setPolls(0);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally { setPaying(false); }
  };

  if (loading) return <LoadingRows label="Loading your order" />;
  if (notFound || !order) {
    return (
      <EmptyState title="Order not found"
        body="Check the order number and tracking link from your confirmation. For privacy, orders are only shown with their tracking token."
        action={<ButtonLink href={`/store/${slug}/track`}>Track an order</ButtonLink>} />
    );
  }
  const awaitingOnline = order.status === "PENDING_PAYMENT" && order.paymentMethod === "ONLINE";
  const awaitingOffline = order.status === "PENDING_PAYMENT" && order.paymentMethod !== "ONLINE";

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-ink-soft">{order.store.name}</p>
      <h1 className="mt-1 flex flex-wrap items-center gap-3 text-4xl font-extrabold">
        {placed ? "Order placed" : "Order"} {order.orderNumber}
        <OrderStatusBadge status={order.status} />
      </h1>
      {placed ? (
        <p className="mt-2 text-ink-soft">
          Keep this page link — it is your tracking link for this order.
        </p>
      ) : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {awaitingOnline ? (
        <div className="mt-4">
          <Alert tone="warning">
            Awaiting payment confirmation. If you just paid, confirmation can take a few
            moments — this page checks automatically{polls >= 40 ? " (paused; refresh to check again)" : ""}.
            Your order is confirmed only once the store receives the payment confirmation
            from Razorpay.
          </Alert>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button loading={paying} onClick={() => void payNow()}>
              Pay {formatPaise(order.totalPaise)} online
            </Button>
            <Button variant="secondary" onClick={() => { setPolls(0); void load(); }}>
              Check payment status
            </Button>
          </div>
          <p className="mt-2 text-sm text-ink-soft">
            If a previous payment failed or was closed, use Pay online to try again before
            the reservation expires.
          </p>
        </div>
      ) : null}
      {awaitingOffline ? (
        <div className="mt-4"><Alert tone="warning">
          {order.paymentMethod === "COD"
            ? "The store will confirm your order; pay on delivery."
            : "The store will confirm your order once your manual payment is received."}
        </Alert></div>
      ) : null}
      {order.status === "CANCELLED" ? (
        <div className="mt-4"><Alert tone="warning">
          This order was cancelled (for online orders, an unpaid reservation expires
          automatically). Contact the store if you still want these items.
        </Alert></div>
      ) : null}
      {order.status === "REFUNDED" ? (
        <div className="mt-4"><Alert tone="warning">
          This order has been refunded. Refund timing depends on your bank/payment method.
        </Alert></div>
      ) : null}

      <Card className="mt-6">
        <h2 className="mb-2 font-semibold">Items</h2>
        <OrderItemsTable items={order.items} />
        <div className="mt-4 border-t border-line pt-4">
          <TotalsBlock subtotalPaise={order.subtotalPaise} taxPaise={order.taxPaise} totalPaise={order.totalPaise} />
        </div>
      </Card>
      <div className="mt-6 grid gap-6 sm:grid-cols-2">
        <Card>
          <h2 className="mb-3 font-semibold">Status</h2>
          <p className="mb-3 text-sm">
            <OrderStatusBadge status={order.status} />{" "}
            <span className="text-ink-soft">{orderStatusLabel(order.status)}</span>
          </p>
          <OrderTimeline order={order} />
        </Card>
        <Card>
          <h2 className="mb-3 font-semibold">Payment</h2>
          <p className="text-sm"><PaymentMethodText method={order.paymentMethod} /></p>
          <p className="mt-1 text-sm text-ink-soft">Total {formatPaise(order.totalPaise)}</p>
          <p className="mt-3 text-sm">
            <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href={`/store/${slug}`}>
              Continue shopping
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}

export default function TrackingPage({
  params,
}: {
  params: Promise<{ slug: string; orderNumber: string }>;
}) {
  const { slug, orderNumber } = use(params);
  return (
    <div id="main" className="min-h-screen">
      <StorefrontHeader slug={slug} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <Suspense fallback={<LoadingRows label="Loading your order" />}>
          <TrackingView slug={slug} orderNumber={orderNumber} />
        </Suspense>
      </main>
    </div>
  );
}
