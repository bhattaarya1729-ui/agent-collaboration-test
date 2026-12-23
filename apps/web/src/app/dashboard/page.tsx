"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MerchantShell, useAuth } from "@/components/auth";
import { Alert, Badge, Button, ButtonLink, Card, EmptyState, LoadingRows } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatPaise } from "@/lib/format";
import { purchaseTypeLabel } from "@/lib/catalogue";
import type { Order, Product } from "@/lib/types";
import { OrderStatusBadge } from "@/components/commerce-display";

function Overview() {
  const { auth, store, storeChecked, setStore } = useAuth();
  const router = useRouter();
  const [counts, setCounts] = useState<{ total: number; published: number; draft: number; categories: number; orders: number; pendingOrders: number; customers: number } | null>(null);
  const [recentOrders, setRecentOrders] = useState<Order[]>([]);
  const [recent, setRecent] = useState<Product[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (storeChecked && !store) router.replace("/onboarding/store");
  }, [storeChecked, store, router]);

  const load = useCallback(async () => {
    try {
      const [all, published, draft, cats, orders, pending, customers] = await Promise.all([
        api.listProducts({ page: 1, pageSize: 5 }),
        api.listProducts({ page: 1, pageSize: 1, status: "PUBLISHED" }),
        api.listProducts({ page: 1, pageSize: 1, status: "DRAFT" }),
        api.listCategories().catch(() => ({ categories: [] })),
        api.listOrders({ page: 1, pageSize: 5 }).catch(() => null),
        api.listOrders({ page: 1, pageSize: 1, status: "PENDING_PAYMENT" }).catch(() => null),
        api.listCustomers({ page: 1, pageSize: 1 }).catch(() => null),
      ]);
      setRecent(all.products);
      setRecentOrders(orders?.orders ?? []);
      setCounts({ total: all.pagination.total, published: published.pagination.total, draft: draft.pagination.total, categories: cats.categories.length, orders: orders?.pagination.total ?? 0, pendingOrders: pending?.pagination.total ?? 0, customers: customers?.pagination.total ?? 0 });
    } catch (err) { setError(errorMessage(err)); }
  }, []);
  useEffect(() => { if (store) void load(); }, [store, load]);

  if (!store) return <LoadingRows label="Loading your store" />;
  const canManageStore = auth?.role !== "STAFF";
  const togglePublish = async () => {
    setBusy(true); setError(null);
    try {
      const { store: updated } = await api.updateStore({
        status: store.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED",
      });
      setStore(updated);
    } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{store.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-soft">
            <Badge tone={store.status === "PUBLISHED" ? "success" : "neutral"}>
              {store.status === "PUBLISHED" ? "Published" : "Draft"}
            </Badge>
            <Link className="font-semibold text-accent underline" href={`/store/${store.slug}`}>/store/{store.slug}</Link>
          </p>
        </div>
        <div className="flex gap-2">
          {canManageStore ? (
            <Button variant="secondary" loading={busy} onClick={togglePublish}>
              {store.status === "PUBLISHED" ? "Unpublish store" : "Publish store"}
            </Button>
          ) : null}
          <ButtonLink href="/dashboard/products/new">Add product</ButtonLink>
        </div>
      </div>
      {error ? <div className="mt-4"><Alert>{error}</Alert></div> : null}
      {store.status === "DRAFT" ? (
        <div className="mt-4"><Alert tone="warning">Your store is a draft — customers cannot see it yet. Publish it when you are ready.</Alert></div>
      ) : null}

      <section aria-label="Store counts" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Total products", counts?.total],
          ["Published", counts?.published],
          ["Drafts", counts?.draft],
          ["Categories", counts?.categories],
          ["Orders", counts?.orders],
          ["Pending payment", counts?.pendingOrders],
          ["Customers", counts?.customers],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <p className="text-sm font-medium text-ink-soft">{label}</p>
            <p className="mt-1 text-3xl font-bold">{value ?? "—"}</p>
          </Card>
        ))}
      </section>

      <section aria-labelledby="recent-orders" className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="recent-orders" className="text-lg font-semibold">Recent orders</h2>
          <Link className="text-sm font-semibold text-accent underline" href="/dashboard/orders">View all</Link>
        </div>
        {counts !== null && recentOrders.length === 0 ? (
          <EmptyState title="No orders yet" body="When customers check out on your storefront, their orders will appear here." />
        ) : (
          <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
            {recentOrders.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <Link className="font-semibold hover:underline" href={`/dashboard/orders/${o.id}`}>{o.orderNumber}</Link>
                  <p className="text-sm text-ink-soft">{o.customer.name}</p>
                </div>
                <div className="flex items-center gap-3">
                  <OrderStatusBadge status={o.status} />
                  <span className="font-semibold">{formatPaise(o.totalPaise)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="recent" className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="recent" className="text-lg font-semibold">Recent products</h2>
          <Link className="text-sm font-semibold text-accent underline" href="/dashboard/products">View all</Link>
        </div>
        {counts === null && !error ? <LoadingRows rows={3} label="Loading products" /> : null}
        {counts !== null && recent.length === 0 ? (
          <EmptyState title="No products yet" body="Add your first product, publish it, and it will appear on your storefront."
            action={<ButtonLink href="/dashboard/products/new">Add your first product</ButtonLink>} />
        ) : (
          <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
            {recent.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <Link className="font-semibold hover:underline" href={`/dashboard/products/${p.id}/edit`}>{p.name}</Link>
                  <p className="text-sm text-ink-soft">SKU {p.sku}{p.category ? ` · ${p.category.name}` : ""} · {purchaseTypeLabel(p.purchaseType)}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={p.status === "PUBLISHED" ? "success" : "neutral"}>{p.status === "PUBLISHED" ? "Published" : "Draft"}</Badge>
                  <span className="font-semibold">{formatPaise(p.pricePaise)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
export default function DashboardPage() {
  return <MerchantShell><Overview /></MerchantShell>;
}
