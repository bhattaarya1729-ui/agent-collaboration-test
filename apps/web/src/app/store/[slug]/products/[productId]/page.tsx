import Link from "next/link";
import { notFound } from "next/navigation";
import { PricingBlock, ProductImageView, PurchaseTypeBadge } from "@/components/catalogue-display";
import { Badge } from "@/components/ui";
import { AddToCart, StorefrontHeader } from "@/components/cart";
import { api, ApiError } from "@/lib/api";
import { pricingDisplay } from "@/lib/catalogue";
import { formatPaise } from "@/lib/format";
import { productJsonLd, productMetadata } from "@/lib/seo";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; productId: string }>;
}): Promise<Metadata> {
  const { slug, productId } = await params;
  try {
    const [{ store }, { product }] = await Promise.all([
      api.publicStore(slug),
      api.publicProduct(slug, productId),
    ]);
    return productMetadata(store, product);
  } catch {
    return {}; // page itself 404s / surfaces the error
  }
}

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
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(productJsonLd(store, product)).replace(/</g, "\\u003c"),
        }}
      />
      <StorefrontHeader slug={slug} storeName={store.name} />
      <main className="mx-auto grid max-w-6xl gap-10 px-4 py-10 sm:px-6 lg:grid-cols-2 lg:py-14">
        <div>
          <div className="overflow-hidden rounded-[2rem] shadow-[var(--shadow-lift)] ring-1 ring-line/70"><ProductImageView product={product} className="aspect-[4/3] w-full text-8xl" priority /></div>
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
                className="text-xs font-semibold uppercase tracking-wide text-accent-strong underline decoration-accent/40 underline-offset-4 hover:decoration-accent">
                {product.category.name}
              </Link>
            ) : null}
            <PurchaseTypeBadge product={product} />
          </div>
          <h1 className="mt-2 text-4xl font-extrabold leading-tight sm:text-5xl">{product.name}</h1>
          <p className="mt-2 text-sm text-ink-soft">SKU {product.sku} · sold by {store.name}</p>
          <PricingBlock product={product} large />
          {product.description ? (
            <p className="mt-5 whitespace-pre-wrap leading-7 text-ink-soft">{product.description}</p>
          ) : null}
          {product.variants.length ? (
            <section aria-labelledby="variants" className="mt-8">
              <h2 id="variants" className="text-lg font-bold">Options</h2>
              <ul className="mt-3 divide-y divide-line/70 overflow-hidden rounded-[var(--radius-card)] border border-line/80 bg-surface shadow-[var(--shadow-card)]">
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
          {enquiry ? (
            <p className="mt-8 rounded-2xl bg-ember-soft px-5 py-4 text-sm font-medium text-ink ring-1 ring-inset ring-warning/25">
              This product is available on enquiry only. Contact {store.name} for pricing,
              minimum quantities and availability.
            </p>
          ) : (
            <AddToCart slug={slug} product={product} />
          )}
        </div>
      </main>
    </div>
  );
}
