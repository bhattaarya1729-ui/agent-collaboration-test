"use client";
import { use, useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { MerchantShell, useAuth } from "@/components/auth";
import { OrderItemsTable, OrderStatusBadge, OrderTimeline, PaymentMethodText, TotalsBlock } from "@/components/commerce-display";
import { Alert, Button, Card, ConfirmDialog, EmptyState, Field, Input, LoadingRows } from "@/components/ui";
import { api, ApiError, errorMessage } from "@/lib/api";
import { allowedOrderTransitions, orderStatusLabel, transitionLabel } from "@/lib/commerce";
import { formatDate, formatPaise, parseRupeesToPaise } from "@/lib/format";
import type { Order, OrderStatus } from "@/lib/types";

/**
 * Merchant order detail: snapshot lines/totals, customer + shipping
 * snapshots, contracted status transitions (RBAC-aware; backend enforces),
 * and refund for captured ONLINE payments (OWNER/ADMIN). ONLINE orders
 * confirm only via webhook — there is deliberately no "mark paid" action;
 * confirming a PENDING_PAYMENT order is the manual COD/offline path.
 */
function OrderDetail({ id }: { id: string }) {
  const { auth } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [refundError, setRefundError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setOrder((await api.getOrder(id)).order);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setError(errorMessage(err));
    } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingRows label="Loading order" />;
  if (notFound || !order) {
    return <EmptyState title="Order not found"
      body="This order does not exist in your store."
      action={<Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/dashboard/orders">Back to orders</Link>} />;
  }
  const transitions = allowedOrderTransitions(order.status, auth?.role);
  const canRefund = (auth?.role === "OWNER" || auth?.role === "ADMIN")
    && order.paymentMethod === "ONLINE"
    && ["CONFIRMED", "SHIPPED", "DELIVERED"].includes(order.status);
  const addr = order.shippingAddress;

  const transition = async (status: OrderStatus) => {
    setBusy(true); setError(null); setMsg(null);
    try {
      const { order: updated } = await api.transitionOrder(order.id, status);
      setOrder(updated);
      setMsg(`Order ${updated.orderNumber} is now ${orderStatusLabel(updated.status).toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof ApiError && err.code === "INVALID_TRANSITION"
        ? "That status change is not allowed from the current status. Refreshing the order."
        : errorMessage(err));
      void load();
    } finally { setBusy(false); setConfirmCancel(false); }
  };
  const refund = async (e: FormEvent) => {
    e.preventDefault();
    setRefundError(null); setError(null); setMsg(null);
    let amountPaise: number | undefined;
    if (refundAmount.trim()) {
      const parsed = parseRupeesToPaise(refundAmount);
      if (parsed === null || parsed < 1) { setRefundError("Enter a refund amount like 499 or 499.50, or leave blank for the full remaining amount."); return; }
      amountPaise = parsed;
    }
    setBusy(true);
    try {
      const { refund: r } = await api.refundOrder(order.id, {
        ...(amountPaise !== undefined ? { amountPaise } : {}),
        ...(refundReason.trim() ? { reason: refundReason.trim() } : {}),
      });
      setMsg(`Refund of ${formatPaise(r.amountPaise)} initiated (${r.status.toLowerCase()}). Final refund state arrives via the payment webhook.`);
      setRefundAmount(""); setRefundReason("");
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <div>
      <p><Link className="text-sm font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href="/dashboard/orders">← Orders</Link></p>
      <h1 className="mt-2 flex flex-wrap items-center gap-3 text-4xl font-extrabold">
        {order.orderNumber} <OrderStatusBadge status={order.status} />
      </h1>
      <p className="mt-1 text-sm text-ink-soft">
        Placed {formatDate(order.createdAt)} · <PaymentMethodText method={order.paymentMethod} />
        {order.reservationExpiresAt && order.status === "PENDING_PAYMENT"
          ? ` · stock reserved until ${formatDate(order.reservationExpiresAt)}` : ""}
      </p>
      {msg ? <div className="mt-4"><Alert tone="success">{msg}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {order.status === "PENDING_PAYMENT" && order.paymentMethod === "ONLINE" ? (
        <div className="mt-4"><Alert tone="warning">
          Awaiting online payment confirmation from Razorpay (webhook). Do not ship until
          this order is confirmed. Unpaid reservations expire automatically and stock is released.
        </Alert></div>
      ) : null}

      {transitions.length ? (
        <div className="mt-5 flex flex-wrap gap-3" aria-label="Order actions">
          {transitions.map((s) => s === "CANCELLED" ? (
            <Button key={s} variant="danger" loading={busy} onClick={() => setConfirmCancel(true)}>
              {transitionLabel(s)}
            </Button>
          ) : (
            <Button key={s} loading={busy} onClick={() => void transition(s)}>{transitionLabel(s)}</Button>
          ))}
        </div>
      ) : auth?.role === "STAFF" && order.status === "SHIPPED" ? (
        <p className="mt-4 text-sm text-ink-soft">Marking delivered requires an owner or admin.</p>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card>
          <h2 className="mb-2 font-semibold">Items (as ordered)</h2>
          <OrderItemsTable items={order.items} />
          <div className="mt-4 border-t border-line pt-4">
            <TotalsBlock subtotalPaise={order.subtotalPaise} taxPaise={order.taxPaise} totalPaise={order.totalPaise} />
          </div>
        </Card>
        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 font-semibold">Customer</h2>
            <dl className="space-y-1.5 text-sm">
              <div><dt className="sr-only">Name</dt><dd className="font-medium">{order.customer.name}</dd></div>
              {order.customer.email ? <div><dt className="sr-only">Email</dt><dd>{order.customer.email}</dd></div> : null}
              {order.customer.phone ? <div><dt className="sr-only">Phone</dt><dd>{order.customer.phone}</dd></div> : null}
              {order.customer.gstin ? <div><dt className="inline text-ink-soft">GSTIN </dt><dd className="inline">{order.customer.gstin}</dd></div> : null}
              {order.customerId ? (
                <p className="pt-1">
                  <Link className="font-semibold text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent" href={`/dashboard/customers/${order.customerId}`}>
                    View customer record
                  </Link>
                </p>
              ) : null}
            </dl>
            <h3 className="mb-1 mt-4 font-semibold">Delivery address</h3>
            <address className="text-sm not-italic text-ink-soft">
              {addr.line1}{addr.line2 ? <><br />{addr.line2}</> : null}<br />
              {addr.city}, {addr.state} {addr.pincode}
              {addr.country && addr.country !== "IN" ? <><br />{addr.country}</> : null}
            </address>
          </Card>
          <Card>
            <h2 className="mb-3 font-semibold">Timeline</h2>
            <OrderTimeline order={order} />
          </Card>
          {canRefund ? (
            <Card>
              <h2 className="font-semibold">Refund online payment</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Leave the amount blank to refund the full remaining captured amount.
                A full refund moves the order to Refunded once Razorpay confirms it.
              </p>
              <form onSubmit={refund} noValidate className="mt-4 space-y-4">
                <Field label="Amount (₹, optional)" htmlFor="refund-amount" error={refundError ?? undefined}>
                  <Input id="refund-amount" inputMode="decimal" value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)} placeholder="Full remaining" />
                </Field>
                <Field label="Reason (optional)" htmlFor="refund-reason">
                  <Input id="refund-reason" value={refundReason} maxLength={200}
                    onChange={(e) => setRefundReason(e.target.value)} />
                </Field>
                <Button type="submit" variant="secondary" loading={busy}>Initiate refund</Button>
              </form>
            </Card>
          ) : null}
        </div>
      </div>
      <ConfirmDialog open={confirmCancel} title={`Cancel ${order.orderNumber}?`}
        body="Reserved stock will be released back to your catalogue. This cannot be undone."
        confirmLabel="Cancel order" busy={busy}
        onCancel={() => setConfirmCancel(false)}
        onConfirm={() => void transition("CANCELLED")} />
    </div>
  );
}
export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <MerchantShell><OrderDetail id={id} /></MerchantShell>;
}
