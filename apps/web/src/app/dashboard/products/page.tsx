"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { MerchantShell, useAuth } from "@/components/auth";
import { ProductImageView, PurchaseTypeBadge } from "@/components/catalogue-display";
import { Alert, Badge, Button, ButtonLink, ConfirmDialog, EmptyState, Field, Input, LoadingRows, Pagination, Select } from "@/components/ui";
import { api, errorMessage } from "@/lib/api";
import { buildCategoryTree, flattenCategoryTree, pricingDisplay } from "@/lib/catalogue";
import { formatPaise } from "@/lib/format";
import type { Category, Product, Status } from "@/lib/types";

/** Merchant product list: Stage 3 search (name+SKU) and category filter. */
function Products() {
  const { auth } = useAuth();
  const canDelete = auth?.role !== "STAFF";
  const [items, setItems] = useState<Product[] | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<"" | Status>("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Product | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    api.listCategories().then((r) => setCategories(r.categories)).catch(() => setCategories([]));
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api.listProducts({
        page, pageSize: 20,
        ...(status ? { status } : {}),
        ...(search ? { search } : {}),
        ...(categoryId ? { categoryId } : {}),
      });
      setItems(r.products);
      setTotalPages(r.pagination.totalPages);
      setTotal(r.pagination.total);
    } catch (err) { setError(errorMessage(err)); setItems([]); }
  }, [page, status, search, categoryId]);
  useEffect(() => { void load(); }, [load]);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };
  const clearFilters = () => {
    setSearchInput(""); setSearch(""); setStatus(""); setCategoryId(""); setPage(1);
  };
  const hasFilters = Boolean(search || status || categoryId);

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

  const flatCategories = flattenCategoryTree(buildCategoryTree(categories));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-extrabold">Products</h1>
        <div className="flex gap-2">
          <ButtonLink href="/dashboard/categories" variant="secondary">Categories</ButtonLink>
          <ButtonLink href="/dashboard/products/new">Add product</ButtonLink>
        </div>
      </div>

      <form onSubmit={submitSearch} className="mt-5 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_12rem_14rem_auto]">
        <Field label="Search products" htmlFor="product-search" hint="Matches product name and SKU.">
          <Input id="product-search" type="search" value={searchInput} maxLength={200}
            placeholder="e.g. kurta or KURTA-1"
            onChange={(e) => setSearchInput(e.target.value)} />
        </Field>
        <Field label="Status" htmlFor="status-filter">
          <Select id="status-filter" value={status} onChange={(e) => { setStatus(e.target.value as "" | Status); setPage(1); }}>
            <option value="">All products</option>
            <option value="PUBLISHED">Published</option>
            <option value="DRAFT">Draft</option>
          </Select>
        </Field>
        <Field label="Category" htmlFor="category-filter">
          <Select id="category-filter" value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}>
            <option value="">All categories</option>
            {flatCategories.map(({ category: c, depth }) => (
              <option key={c.id} value={c.id}>{"  ".repeat(depth - 1)}{c.name}{c.status === "DRAFT" ? " (draft)" : ""}</option>
            ))}
          </Select>
        </Field>
        <div className="flex gap-2">
          <Button type="submit">Search</Button>
          {hasFilters ? <Button type="button" variant="secondary" onClick={clearFilters}>Clear filters</Button> : null}
        </div>
      </form>
      {items !== null ? (
        <p className="mt-3 text-sm text-ink-soft" role="status">
          {total} product{total === 1 ? "" : "s"}{search ? ` matching “${search}”` : ""}
        </p>
      ) : null}

      {notice ? <div className="mt-4"><Alert tone="success">{notice}</Alert></div> : null}
      {error ? <div className="mt-4"><Alert>{error} <button className="font-bold underline" onClick={() => void load()}>Retry</button></Alert></div> : null}

      <div className="mt-6">
        {items === null ? <LoadingRows label="Loading products" /> : null}
        {items !== null && items.length === 0 ? (
          <EmptyState
            title={hasFilters ? "No products match" : "No products yet"}
            body={hasFilters
              ? "Try a different search, status or category — or clear the filters."
              : "Add your first product to start selling."}
            action={hasFilters
              ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
              : <ButtonLink href="/dashboard/products/new">Add product</ButtonLink>} />
        ) : null}
        {items && items.length > 0 ? (
          <>
            <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line/80 bg-surface shadow-[var(--shadow-card)]">
              <table className="w-full min-w-[48rem] text-left text-sm">
                <caption className="sr-only">Your products</caption>
                <thead className="border-b border-line text-ink-soft">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-semibold">Product</th>
                    <th scope="col" className="px-5 py-3 font-semibold">SKU</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Category</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Price</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((p) => {
                    const pricing = pricingDisplay(p);
                    return (
                      <tr key={p.id}>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-12 shrink-0"><ProductImageView product={p} className="h-12 text-lg" /></div>
                            <div className="min-w-0">
                              <Link className="font-semibold hover:underline" href={`/dashboard/products/${p.id}/edit`}>{p.name}</Link>
                              <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
                                {p.variants.length ? `${p.variants.length} variant${p.variants.length > 1 ? "s" : ""} · ${p.variants.reduce((n, v) => n + v.stock, 0)} in stock` : "No variants"}
                                <PurchaseTypeBadge product={p} />
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">{p.sku}</td>
                        <td className="px-5 py-4">{p.category ? p.category.name : <span className="text-ink-soft">—</span>}</td>
                        <td className="px-5 py-4">
                          {p.purchaseType === "ENQUIRY_ONLY" ? (
                            <span className="font-medium">Enquiry only</span>
                          ) : (
                            <>
                              <span className="font-medium">{formatPaise(p.pricePaise)}</span>
                              {pricing.wholesalePaise !== null ? (
                                <span className="block text-xs text-ink-soft">
                                  Wholesale {formatPaise(pricing.wholesalePaise)} · min {p.minOrderQty}
                                </span>
                              ) : null}
                            </>
                          )}
                        </td>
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
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={totalPages} onPage={setPage} />
          </>
        ) : null}
      </div>
      <ConfirmDialog open={!!toDelete} title="Delete product?"
        body={toDelete ? `“${toDelete.name}” and its variants, images and stock history will be permanently deleted. This cannot be undone.` : ""}
        confirmLabel="Delete" busy={busyId === toDelete?.id}
        onCancel={() => setToDelete(null)} onConfirm={() => void remove()} />
    </div>
  );
}
export default function ProductsPage() {
  return <MerchantShell><Products /></MerchantShell>;
}
