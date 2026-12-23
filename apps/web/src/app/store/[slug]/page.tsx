import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, ButtonLink, EmptyState, Logo } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { formatPaise } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function StorefrontPage({
  params, searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  const page = Math.max(1, Number((await searchParams).page ?? 1) || 1);
  let store;
  try {
    store = (await api.publicStore(slug)).store;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
  const { products, pagination } = await api.publicProducts(slug, page, 20);

  return (
    <div id="main" className="min-h-screen">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Logo />
          <Link className="text-sm font-semibold text-accent underline" href="/login">Merchant login</Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="rise">
          <h1 className="text-4xl font-bold tracking-tight">{store.name}</h1>
          {store.description ? <p className="mt-3 max-w-2xl text-lg text-ink-soft">{store.description}</p> : null}
        </div>
        <section aria-label="Products" className="mt-10">
          {products.length === 0 ? (
            <EmptyState title="No products yet" body="This store has not published any products. Check back soon." />
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => (
                <li key={p.id} className="rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-sm transition hover:shadow-md">
                  <div aria-hidden className="mb-4 grid h-36 place-items-center rounded-lg bg-accent-soft text-4xl font-bold text-accent">
                    {p.name.charAt(0).toUpperCase()}
                  </div>
                  <Link href={`/store/${slug}/products/${p.id}`} className="text-lg font-semibold hover:underline">{p.name}</Link>
                  {p.description ? <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{p.description}</p> : null}
                  <p className="mt-3 flex items-baseline gap-2">
                    <span className="text-lg font-bold">{formatPaise(p.pricePaise)}</span>
                    {p.compareAtPricePaise != null && p.compareAtPricePaise > p.pricePaise ? (
                      <span className="text-sm text-ink-soft line-through">{formatPaise(p.compareAtPricePaise)}</span>
                    ) : null}
                  </p>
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
              {page > 1 ? <ButtonLink variant="secondary" href={`/store/${slug}?page=${page - 1}`}>Previous</ButtonLink> : <span />}
              <span className="text-sm text-ink-soft">Page {pagination.page} of {pagination.totalPages}</span>
              {page < pagination.totalPages ? <ButtonLink variant="secondary" href={`/store/${slug}?page=${page + 1}`}>Next</ButtonLink> : <span />}
            </nav>
          ) : null}
        </section>
      </main>
    </div>
  );
}
