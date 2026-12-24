import type { Metadata } from "next";
import { formatPaise } from "./format";
import type { Product, Store } from "./types";

/**
 * Storefront SEO / link-sharing metadata (frontend-only, existing public API).
 *
 * Before this, every storefront and product page inherited the root layout's
 * generic "Shopfront" title/description, so a product link shared on WhatsApp
 * or social showed no store name, no price and no image.
 *
 * Canonical/absolute URLs need the platform origin, which is still undecided
 * (domain decision pending). Set NEXT_PUBLIC_SITE_URL once it exists and
 * canonicals + metadataBase light up with no code change; until then we emit
 * title/description/OG/Twitter with the product's absolute https image URLs
 * (contract-guaranteed) and no canonical, rather than baking in a wrong host.
 */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");

function truncate(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function firstImage(product: Product) {
  const img = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder)[0];
  return img ? [{ url: img.url, alt: img.altText ?? product.name }] : undefined;
}

export function storeMetadata(store: Store): Metadata {
  const title = `${store.name} — Shop online`;
  const description = truncate(
    store.description?.trim() ||
      `Browse and buy products from ${store.name} online.`,
  );
  return {
    title: { absolute: title },
    description,
    ...(SITE_URL
      ? { alternates: { canonical: `${SITE_URL}/store/${store.slug}` } }
      : {}),
    openGraph: { title, description, type: "website", siteName: store.name },
    twitter: { card: "summary", title, description },
  };
}

export function productMetadata(store: Store, product: Product): Metadata {
  const title = `${product.name} — ${store.name}`;
  const priceLine =
    product.purchaseType === "ENQUIRY_ONLY"
      ? "Price on enquiry"
      : formatPaise(product.pricePaise);
  const description = truncate(
    [priceLine, product.description?.trim()].filter(Boolean).join(" · "),
  );
  const images = firstImage(product);
  return {
    title: { absolute: title },
    description,
    ...(SITE_URL
      ? {
          alternates: {
            canonical: `${SITE_URL}/store/${store.slug}/products/${product.id}`,
          },
        }
      : {}),
    openGraph: {
      title,
      description,
      type: "website",
      siteName: store.name,
      ...(images ? { images } : {}),
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title,
      description,
      ...(images ? { images: images.map((i) => i.url) } : {}),
    },
    ...(product.purchaseType === "ENQUIRY_ONLY"
      ? {}
      : {
          other: {
            "product:price:amount": (product.pricePaise / 100).toFixed(2),
            "product:price:currency": "INR",
          },
        }),
  };
}

/** schema.org Product JSON-LD for rich results. Prices are INR (contract). */
export function productJsonLd(store: Store, product: Product) {
  const inStock =
    product.variants.length === 0 ||
    product.variants.some((v) => v.stock > 0);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku,
    ...(product.description ? { description: truncate(product.description, 500) } : {}),
    ...(product.category ? { category: product.category.name } : {}),
    ...(product.images.length
      ? {
          image: [...product.images]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((i) => i.url),
        }
      : {}),
    brand: { "@type": "Brand", name: store.name },
    ...(product.purchaseType === "ENQUIRY_ONLY"
      ? {}
      : {
          offers: {
            "@type": "Offer",
            priceCurrency: "INR",
            price: (product.pricePaise / 100).toFixed(2),
            availability: inStock
              ? "https://schema.org/InStock"
              : "https://schema.org/OutOfStock",
            ...(SITE_URL
              ? { url: `${SITE_URL}/store/${store.slug}/products/${product.id}` }
              : {}),
          },
        }),
  };
}
