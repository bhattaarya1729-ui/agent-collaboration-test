"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MerchantShell, useAuth } from "@/components/auth";
import { OrderStatusBadge, PaymentMethodText } from "@/components/commerce-display";
import { Alert, Button, EmptyState, Field, LoadingRows, Pagination, Select } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { ORDER_STATUSES, orderStatusLabel } from "@/lib/commerce";
import { formatDate, formatPaise } from "@/lib/format";
import type { Order, OrderStatus } from "@/lib/types";

function Orders() {
  const { auth } = useAuth();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<OrderStatus | "">("");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const canSweep = auth?.role === "OWNER" || auth?.role === "ADMIN";

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.listOrders({ page, pageSize: 20, status: status || undefined });
      setOrders(r.orders); setTotal(r.pagination.total); setTotalPages(r.pagination.totalPages);
    } catch (err) { setError(errorMessage(err)); setOrders([]); }
  }, [page, status]);
  useEffect(() => { void load(); }, [load]);

  const sweep = async () => {
    setSweeping(true); setMsg(null); setError(null);
    try {
      const r = await api.expireReservations();
      setMsg(r.expired === 0
        ? "No expired reservations to release."
        : `Released ${r.expired} expired reservation${r.expired === 1 ? "" : "s"}; those orders were cancelled and stock restored.`);
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setSweeping(false); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-4xl font-extrabold">Orders</h1>
          <p className="mt-1 text-sm text-ink-soft">{total} order{total === 1 ? "" : "s"} · newest first</p>
        </div>
        {canSweep ? (
          <Button variant="secondary" loading={sweeping} onClick={() => void sweep()}>
            Release expired reservations
          </Button>
        ) : null}
      </div>
      {msg ? <div className="mt-4"><Alert tone="success">{msg}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      <div className="mt-5 max-w-xs">
        <Field label="Filter by status" htmlFor="orders-status">
          <Select id="orders-status" value={status}
            onChange={(e) => { setStatus(e.target.value as OrderStatus | ""); setPage(1); }}>
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{orderStatusLabel(s)}</option>)}
          </Select>
        </Field>
      </div>
      <div className="mt-5">
        {orders === null ? <LoadingRows label="Loading orders" /> : orders.length === 0 ? (
          <EmptyState title={status ? "No orders with this status" : "No orders yet"}
            body={status ? "Try a different status filter."
              : "When customers check out on your storefront, their orders will appear here."} />
        ) : (
          <ul className="divide-y divide-line/70 overflow-hidden rounded-[var(--radius-card)] border border-line/80 bg-surface shadow-[var(--shadow-card)]">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <Link className="font-semibold hover:underline" href={`/dashboard/orders/${o.id}`}>
                    {o.orderNumber}
                  </Link>
                  <p className="text-sm text-ink-soft">
                    {o.customer.name} · {formatDate(o.createdAt)} · <PaymentMethodText method={o.paymentMethod} />
                    {" · "}{o.items.reduce((n, i) => n + i.quantity, 0)} item(s)
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <OrderStatusBadge status={o.status} />
                  <span className="font-semibold">{formatPaise(o.totalPaise)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} totalPages={totalPages} onPage={setPage} />
      </div>
    </div>
  );
}
export default function OrdersPage() {
  return <MerchantShell><Orders /></MerchantShell>;
}
