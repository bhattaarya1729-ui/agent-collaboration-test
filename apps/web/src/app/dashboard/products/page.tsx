"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MerchantShell, useAuth } from "@/components/auth";
import { Alert, Badge, Button, ButtonLink, ConfirmDialog, EmptyState, LoadingRows, Pagination, Select } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { formatPaise } from "@/lib/format";
import type { Product, Status } from "@/lib/types";

function Products() {
  const { auth } = useAuth();
  const canDelete = auth?.role !== "STAFF";
  const [items, setItems] = useState<Product[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [status, setStatus] = useState<"" | Status>("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Product | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.listProducts({ page, pageSize: 20, ...(status ? { status } : {}) });
      setItems(r.products);
      setTotalPages(r.pagination.totalPages);
    } catch (err) { setError(errorMessage(err)); setItems([]); }
  }, [page, status]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (p: Product) => {
    setBusyId(p.id); setError(null);
    try {
      await api.updateProduct(p.id, { status: p.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED" });
      setNotice(`${p.name} is now ${p.status === "PUBLISHED" ? "a draft" : "published"}.`);
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusyId(null); }
  };
  const remove = async () => {
    if (!toDelete) return;
    setBusyId(toDelete.id);
    try {
      await api.deleteProduct(toDelete.id);
      setNotice(`${toDelete.name} deleted.`);
      setToDelete(null);
      await load();
    } catch (err) { setError(errorMessage(err)); } finally { setBusyId(null); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Products</h1>
        <ButtonLink href="/dashboard/products/new">Add product</ButtonLink>
      </div>
      <div className="mt-5 max-w-xs">
        <label htmlFor="status-filter" className="mb-1.5 block text-sm font-medium">Status</label>
        <Select id="status-filter" value={status} onChange={(e) => { setStatus(e.target.value as "" | Status); setPage(1); }}>
          <option value="">All products</option>
          <option value="PUBLISHED">Published</option>
          <option value="DRAFT">Draft</option>
        </Select>
      </div>
      {notice ? <div className="mt-4"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error} <button className="font-bold underline" onClick={() => void load()}>Retry</button></Alert></div> : null}

      <div className="mt-6">
        {items === null ? <LoadingRows label="Loading products" /> : null}
        {items !== null && items.length === 0 ? (
          <EmptyState
            title={status ? "No products with this status" : "No products yet"}
            body={status ? "Try a different status filter." : "Add your first product to start selling."}
            action={status ? undefined : <ButtonLink href="/dashboard/products/new">Add product</ButtonLink>} />
        ) : null}
        {items && items.length > 0 ? (
          <>
            <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
              <table className="w-full min-w-[42rem] text-left text-sm">
                <caption className="sr-only">Your products</caption>
                <thead className="border-b border-line text-ink-soft">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">Product</th>
                    <th scope="col" className="px-5 py-3 font-semibold">SKU</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Price</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((p) => (
                    <tr key={p.id}>
                      <td className="px-5 py-4">
                        <Link className="font-semibold hover:underline" href={`/dashboard/products/${p.id}/edit`}>{p.name}</Link>
                        {p.variants.length ? <span className="block text-xs text-ink-soft">{p.variants.length} variant{p.variants.length > 1 ? "s" : ""}</span> : null}
                      </td>
                      <td className="px-5 py-4">{p.sku}</td>
                      <td className="px-5 py-4 font-medium">{formatPaise(p.pricePaise)}</td>
                      <td className="px-5 py-4">
                        <Badge tone={p.status === "PUBLISHED" ? "success" : "neutral"}>{p.status === "PUBLISHED" ? "Published" : "Draft"}</Badge>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" loading={busyId === p.id} onClick={() => void toggle(p)}>
                            {p.status === "PUBLISHED" ? "Unpublish" : "Publish"}
                          </Button>
                          <Link className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-semibold text-ink-soft hover:bg-accent-soft"
                            href={`/dashboard/products/${p.id}/edit`}>Edit</Link>
                          {canDelete ? (
                            <Button variant="ghost" onClick={() => setToDelete(p)}>Delete</Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={totalPages} onPage={setPage} />
          </>
        ) : null}
      </div>
      <ConfirmDialog open={!!toDelete} title="Delete product?"
        body={toDelete ? `“${toDelete.name}” and its variants will be permanently deleted. This cannot be undone.` : ""}
        confirmLabel="Delete" busy={busyId === toDelete?.id}
        onCancel={() => setToDelete(null)} onConfirm={() => void remove()} />
    </div>
  );
}
export default function ProductsPage() {
  return <MerchantShell><Products /></MerchantShell>;
}
