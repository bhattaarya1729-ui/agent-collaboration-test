import { describe, expect, it } from "vitest";
import { productJsonLd, productMetadata, storeMetadata } from "../src/lib/seo";
import type { Product, Store } from "../src/lib/types";

const store: Store = {
  id: "s1", name: "Sharma Traders", slug: "sharma-traders",
  description: "Wholesale & retail spices since 1998.", status: "PUBLISHED",
  createdAt: "2026-12-23T00:00:00Z", updatedAt: "2026-12-23T00:00:00Z",
};
const product: Product = {
  id: "p1", name: "Turmeric Powder 500g", description: "Stone-ground.",
  sku: "TUR-500", pricePaise: 14900, compareAtPricePaise: null,
  status: "PUBLISHED", category: { id: "c1", name: "Spices", slug: "spices" },
  purchaseType: "BOTH", wholesalePricePaise: 11000,
  minOrderQty: 10,
  variants: [{ id: "v1", name: "500g", sku: "TUR-500", pricePaise: 14900, wholesalePricePaise: 11000, stock: 5 }],
  images: [{ id: "i1", url: "https://cdn.example.com/tur.jpg", altText: null, sortOrder: 0 }],
  createdAt: "2026-12-23T00:00:00Z", updatedAt: "2026-12-23T00:00:00Z",
};

describe("storefront SEO metadata", () => {
  it("store title/description use the store, not the platform", () => {
    const m = storeMetadata(store);
    expect(m.title).toEqual({ absolute: "Sharma Traders — Shop online" });
    expect(m.description).toContain("spices since 1998");
  });
  it("product metadata carries price + image for link previews", () => {
    const m = productMetadata(store, product);
    expect(m.title).toEqual({ absolute: "Turmeric Powder 500g — Sharma Traders" });
    expect(m.description).toContain("₹149");
    expect(JSON.stringify(m.openGraph)).toContain("https://cdn.example.com/tur.jpg");
    expect(m.other).toMatchObject({ "product:price:amount": "149.00", "product:price:currency": "INR" });
  });
  it("enquiry-only products publish no price", () => {
    const enquiry = { ...product, purchaseType: "ENQUIRY_ONLY" as const };
    expect(productMetadata(store, enquiry).description).toContain("Price on enquiry");
    expect(productJsonLd(store, enquiry)).not.toHaveProperty("offers");
  });
  it("JSON-LD offer reflects stock", () => {
    expect(productJsonLd(store, product).offers).toMatchObject({
      price: "149.00", priceCurrency: "INR",
      availability: "https://schema.org/InStock",
    });
    const soldOut = { ...product, variants: [{ ...product.variants[0]!, stock: 0 }] };
    expect(productJsonLd(store, soldOut).offers?.availability)
      .toBe("https://schema.org/OutOfStock");
  });
});
