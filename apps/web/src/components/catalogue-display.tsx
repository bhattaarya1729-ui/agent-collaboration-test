import { Badge } from "./ui";
import { pricingDisplay, purchaseTypeLabel } from "@/lib/catalogue";
import { formatPaise } from "@/lib/format";
import type { Product, ProductImage } from "@/lib/types";

/** Primary image (images[0] by contract sortOrder) or a letter placeholder. */
export function ProductImageView({ product, className = "h-36", priority = false }: {
  product: Pick<Product, "name" | "images">; className?: string; priority?: boolean;
}) {
  const image: ProductImage | undefined = product.images?.[0];
  if (!image) {
    return (
      <div aria-hidden className={`grid place-items-center rounded-lg bg-accent-soft text-4xl font-bold text-accent ${className}`}>
        {product.name.charAt(0).toUpperCase()}
      </div>
    );
  }
  return (
    // Merchant-supplied https URL (metadata only); plain img because hosts are arbitrary.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image.url} alt={image.altText ?? product.name} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : undefined}
      className={`w-full rounded-lg object-cover ${className}`} />
  );
}

/**
 * Storefront price block per contract: ENQUIRY_ONLY shows an enquiry CTA and
 * no buy price; wholesale prices are public catalogue fields.
 */
export function PricingBlock({ product, large = false }: { product: Product; large?: boolean }) {
  const d = pricingDisplay(product);
  if (d.kind === "enquiry") {
    return (
      <p className={large ? "mt-5" : "mt-3"}>
        <Badge tone="warning">Enquiry only</Badge>
        <span className={`mt-2 block font-semibold ${large ? "text-2xl" : "text-base"}`}>Price on enquiry</span>
        <span className="mt-1 block text-sm text-ink-soft">
          Contact the store for pricing and availability.
        </span>
      </p>
    );
  }
  return (
    <div className={large ? "mt-5" : "mt-3"}>
      {d.retailPaise !== null ? (
        <p className="flex flex-wrap items-baseline gap-2">
          <span className={`font-bold ${large ? "text-3xl" : "text-lg"}`}>{formatPaise(d.retailPaise)}</span>
          {product.compareAtPricePaise != null && product.compareAtPricePaise > d.retailPaise ? (
            <span className="text-sm text-ink-soft line-through">{formatPaise(product.compareAtPricePaise)}</span>
          ) : null}
          {d.kind === "both" ? <span className="text-xs font-medium text-ink-soft">retail</span> : null}
        </p>
      ) : null}
      {d.wholesalePaise !== null ? (
        <p className="mt-1 text-sm">
          <span className="font-semibold">Wholesale {formatPaise(d.wholesalePaise)}</span>
          <span className="text-ink-soft"> · minimum order {d.minOrderQty}</span>
        </p>
      ) : null}
    </div>
  );
}

export function PurchaseTypeBadge({ product }: { product: Pick<Product, "purchaseType" | "minOrderQty"> }) {
  if (product.purchaseType === "BOTH" && product.minOrderQty <= 1) return null;
  const tone = product.purchaseType === "ENQUIRY_ONLY" ? "warning" : "neutral";
  return <Badge tone={tone}>{purchaseTypeLabel(product.purchaseType)}</Badge>;
}
