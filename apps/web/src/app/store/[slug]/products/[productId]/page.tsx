import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Logo } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { formatPaise } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string; productId: string }>;
}) {
  const { slug, productId } = await params;
  let store, product;
  try {
    store = (await api.publicStore(slug)).store;
    product = (await api.publicProduct(slug, productId)).product;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
  return (
    <div id="main" className="min-h-screen">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Logo />
          <Link className="text-sm font-semibold text-accent underline" href={`/store/${slug}`}>← {store.name}</Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-2">
        <div aria-hidden className="grid min-h-72 place-items-center rounded-[var(--radius-card)] bg-accent-soft text-7xl font-bold text-accent">
          {product.name.charAt(0).toUpperCase()}
        </div>
        <div className="rise">
          <h1 className="text-4xl font-bold tracking-tight">{product.name}</h1>
          <p className="mt-2 text-sm text-ink-soft">SKU {product.sku} · sold by {store.name}</p>
          <p className="mt-5 flex items-baseline gap-3">
            <span className="text-3xl font-bold">{formatPaise(product.pricePaise)}</span>
            {product.compareAtPricePaise != null && product.compareAtPricePaise > product.pricePaise ? (
              <span className="text-lg text-ink-soft line-through">{formatPaise(product.compareAtPricePaise)}</span>
            ) : null}
          </p>
          {product.description ? (
            <p className="mt-5 whitespace-pre-wrap leading-7 text-ink-soft">{product.description}</p>
          ) : null}
          {product.variants.length ? (
            <section aria-labelledby="variants" className="mt-8">
              <h2 id="variants" className="font-semibold">Options</h2>
              <ul className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
                {product.variants.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                    <span className="font-medium">{v.name}</span>
                    <span className="flex items-center gap-3">
                      <span className="font-semibold">{formatPaise(v.pricePaise)}</span>
                      <Badge tone={v.stock > 0 ? "success" : "danger"}>
                        {v.stock > 0 ? `${v.stock} in stock` : "Out of stock"}
                      </Badge>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="mt-8 rounded-lg bg-accent-soft px-4 py-3 text-sm text-ink-soft">
            Online checkout is coming soon. Contact {store.name} to place an order.
          </p>
        </div>
      </main>
    </div>
  );
}
