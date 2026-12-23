import Link from "next/link";
import { notFound } from "next/navigation";
import { PricingBlock, ProductImageView, PurchaseTypeBadge } from "@/components/catalogue-display";
import { Badge, Logo } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { pricingDisplay } from "@/lib/catalogue";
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
  const enquiry = product.purchaseType === "ENQUIRY_ONLY";
  return (
    <div id="main" className="min-h-screen">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Logo />
          <Link className="text-sm font-semibold text-accent underline" href={`/store/${slug}`}>← {store.name}</Link>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-2">
        <div>
          <ProductImageView product={product} className="min-h-72 text-7xl" />
          {product.images.length > 1 ? (
            <ul className="mt-3 grid grid-cols-4 gap-3" aria-label="Product images">
              {product.images.map((img) => (
                <li key={img.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.url} alt={img.altText ?? product.name} loading="lazy"
                    className="h-20 w-full rounded-lg object-cover" />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="rise">
          <div className="flex flex-wrap items-center gap-2">
            {product.category ? (
              <Link href={`/store/${slug}?category=${encodeURIComponent(product.category.slug)}`}
                className="text-xs font-semibold uppercase tracking-wide text-accent underline">
                {product.category.name}
              </Link>
            ) : null}
            <PurchaseTypeBadge product={product} />
          </div>
          <h1 className="mt-1 text-4xl font-bold tracking-tight">{product.name}</h1>
          <p className="mt-2 text-sm text-ink-soft">SKU {product.sku} · sold by {store.name}</p>
          <PricingBlock product={product} large />
          {product.description ? (
            <p className="mt-5 whitespace-pre-wrap leading-7 text-ink-soft">{product.description}</p>
          ) : null}
          {product.variants.length ? (
            <section aria-labelledby="variants" className="mt-8">
              <h2 id="variants" className="font-semibold">Options</h2>
              <ul className="mt-3 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
                {product.variants.map((v) => {
                  const d = pricingDisplay(product, v);
                  return (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                      <span className="font-medium">{v.name} <span className="text-sm text-ink-soft">· SKU {v.sku}</span></span>
                      <span className="flex flex-wrap items-center gap-3">
                        {enquiry ? (
                          <span className="text-sm font-semibold">Price on enquiry</span>
                        ) : (
                          <span className="text-right">
                            {d.retailPaise !== null ? <span className="font-semibold">{formatPaise(d.retailPaise)}</span> : null}
                            {d.wholesalePaise !== null ? (
                              <span className="block text-xs text-ink-soft">
                                Wholesale {formatPaise(d.wholesalePaise)} · min {product.minOrderQty}
                              </span>
                            ) : null}
                          </span>
                        )}
                        <Badge tone={v.stock > 0 ? "success" : "danger"}>
                          {v.stock > 0 ? `${v.stock} in stock` : "Out of stock"}
                        </Badge>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <p className="mt-8 rounded-lg bg-accent-soft px-4 py-3 text-sm text-ink-soft">
            {enquiry
              ? <>This product is available on enquiry only. Contact {store.name} for pricing, minimum quantities and availability.</>
              : <>Online checkout is coming soon. Contact {store.name} to place an order
                  {product.minOrderQty > 1 ? <> — wholesale minimum order is {product.minOrderQty} units</> : null}.</>}
          </p>
        </div>
      </main>
    </div>
  );
}
