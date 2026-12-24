import Link from "next/link";
import { notFound } from "next/navigation";
import { PricingBlock, ProductImageView, PurchaseTypeBadge } from "@/components/catalogue-display";
import { Badge, ButtonLink, EmptyState } from "@/components/ui";
import { StorefrontHeader } from "@/components/cart";
import { api, ApiError } from "@/lib/api";
import { buildCategoryTree, flattenCategoryTree } from "@/lib/catalogue";
import { storeMetadata } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    return storeMetadata((await api.publicStore(slug)).store);
  } catch {
    return {}; // page itself 404s / surfaces the error
  }
}

/**
 * Public storefront: published products only (backend-enforced), Stage 3
 * category browsing + search via contracted query params.
 */
export default async function StorefrontPage({
  params, searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string; search?: string; category?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const search = (sp.search ?? "").trim().slice(0, 200);
  const category = (sp.category ?? "").trim();
  let store;
  try {
    store = (await api.publicStore(slug)).store;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
  const [{ categories }, { products, pagination }] = await Promise.all([
    api.publicCategories(slug),
    api.publicProducts(slug, { page, pageSize: 20, search, category }),
  ]);
  const flatCategories = flattenCategoryTree(buildCategoryTree(categories));
  const activeCategory = categories.find((c) => c.slug === category);
  const hasFilters = Boolean(search || category);
  const pageHref = (p: number) => {
    const q = new URLSearchParams();
    if (search) q.set("search", search);
    if (category) q.set("category", category);
    if (p > 1) q.set("page", String(p));
    const qs = q.toString();
    return `/store/${slug}${qs ? `?${qs}` : ""}`;
  };
  const categoryHref = (catSlug: string) => {
    const q = new URLSearchParams();
    if (search) q.set("search", search);
    if (catSlug) q.set("category", catSlug);
    const qs = q.toString();
    return `/store/${slug}${qs ? `?${qs}` : ""}`;
  };

  return (
    <div id="main" className="min-h-screen">
      <StorefrontHeader slug={slug} storeName={store.name} />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="rise">
          <h1 className="text-4xl font-bold tracking-tight">{store.name}</h1>
          {store.description ? <p className="mt-3 max-w-2xl text-lg text-ink-soft">{store.description}</p> : null}
        </div>

        <form method="get" action={`/store/${slug}`} className="mt-8 flex max-w-xl gap-2" role="search">
          {category ? <input type="hidden" name="category" value={category} /> : null}
          <div className="flex-1">
            <label htmlFor="storefront-search" className="sr-only">Search products</label>
            <input id="storefront-search" name="search" type="search" defaultValue={search} maxLength={200}
              placeholder="Search products by name or SKU"
              className="min-h-11 w-full rounded-lg border border-line bg-surface px-3.5 py-2.5 text-base placeholder:text-ink-soft/60" />
          </div>
          <button type="submit"
            className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-strong">
            Search
          </button>
          {hasFilters ? <ButtonLink variant="secondary" href={`/store/${slug}`}>Clear</ButtonLink> : null}
        </form>

        {flatCategories.length > 0 ? (
          <nav aria-label="Categories" className="mt-6">
            <ul className="flex flex-wrap gap-2">
              <li>
                <Link href={categoryHref("")} aria-current={!category ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 py-2 text-sm font-semibold ${!category ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink-soft hover:bg-accent-soft"}`}>
                  All products
                </Link>
              </li>
              {flatCategories.map(({ category: c, depth }) => (
                <li key={c.id}>
                  <Link href={categoryHref(c.slug)} aria-current={category === c.slug ? "page" : undefined}
                    className={`inline-flex min-h-11 items-center rounded-full border px-4 py-2 text-sm font-semibold ${category === c.slug ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink-soft hover:bg-accent-soft"}`}>
                    {depth > 1 ? `${"› ".repeat(depth - 1)}` : ""}{c.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        <p className="mt-6 text-sm text-ink-soft" role="status">
          {pagination.total} product{pagination.total === 1 ? "" : "s"}
          {activeCategory ? ` in ${activeCategory.name}` : ""}
          {search ? ` matching “${search}”` : ""}
        </p>

        <section aria-label="Products" className="mt-4">
          {products.length === 0 ? (
            <EmptyState
              title={hasFilters ? "No products match" : "No products yet"}
              body={hasFilters
                ? "Try a different search or category."
                : "This store has not published any products. Check back soon."}
              action={hasFilters ? <ButtonLink variant="secondary" href={`/store/${slug}`}>View all products</ButtonLink> : undefined} />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => (
                <li key={p.id} className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-sm transition hover:shadow-md">
                  <div className="mb-4"><ProductImageView product={p} className="h-36" /></div>
                  <div className="flex flex-wrap items-center gap-2">
                    {p.category ? (
                      <Link href={categoryHref(p.category.slug)}
                        className="text-xs font-semibold uppercase tracking-wide text-accent underline">
                        {p.category.name}
                      </Link>
                    ) : null}
                    <PurchaseTypeBadge product={p} />
                  </div>
                  <Link href={`/store/${slug}/products/${p.id}`} className="mt-1 block text-lg font-semibold hover:underline">{p.name}</Link>
                  {p.description ? <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{p.description}</p> : null}
                  <PricingBlock product={p} />
                  {p.purchaseType === "ENQUIRY_ONLY" ? (
                    <p className="mt-3">
                      <ButtonLink href={`/store/${slug}/products/${p.id}`}>Enquire</ButtonLink>
                    </p>
                  ) : null}
                  {p.variants.length ? (
                    <p className="mt-2"><Badge tone={p.variants.some((v) => v.stock > 0) ? "success" : "danger"}>
                      {p.variants.some((v) => v.stock > 0) ? "In stock" : "Out of stock"}
                    </Badge></p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {pagination.totalPages > 1 ? (
            <nav aria-label="Pagination" className="mt-8 flex items-center justify-between">
              {page > 1 ? <ButtonLink variant="secondary" href={pageHref(page - 1)}>Previous</ButtonLink> : <span />}
              <span className="text-sm text-ink-soft">Page {pagination.page} of {pagination.totalPages}</span>
              {page < pagination.totalPages ? <ButtonLink variant="secondary" href={pageHref(page + 1)}>Next</ButtonLink> : <span />}
            </nav>
          ) : null}
        </section>
      </main>
    </div>
  );
}
