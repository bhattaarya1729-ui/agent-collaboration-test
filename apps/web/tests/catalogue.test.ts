import { describe, expect, it } from "vitest";
import {
  buildCategoryTree, categoryDescendantIds, categoryPathLabel, effectiveWholesalePaise,
  flattenCategoryTree, formatDelta, httpsUrlError, minOrderQtyError, movementLabel,
  pricingDisplay, wholesaleError,
} from "@/lib/catalogue";
import type { Category } from "@/lib/types";

const cat = (id: string, name: string, parentId: string | null = null, sortOrder = 0): Category => ({
  id, name, slug: id, parentId, sortOrder, status: "PUBLISHED",
});

describe("category tree (flat contract list)", () => {
  const cats = [cat("b", "Bottoms", "clothing", 2), cat("clothing", "Clothing"), cat("a", "Tops", "clothing", 1), cat("shoes", "Shoes", null, 1)];
  it("nests by parentId, orders by sortOrder then name, tracks depth", () => {
    const flat = flattenCategoryTree(buildCategoryTree(cats));
    expect(flat.map((f) => [f.category.id, f.depth])).toEqual([
      ["clothing", 1], ["a", 2], ["b", 2], ["shoes", 1],
    ]);
  });
  it("orphans become roots and cycles are surfaced, not dropped", () => {
    const weird = [cat("x", "X", "missing"), cat("y", "Y", "z"), cat("z", "Z", "y")];
    const flat = flattenCategoryTree(buildCategoryTree(weird));
    expect(flat.map((f) => f.category.id).sort()).toEqual(["x", "y", "z"]);
  });
  it("descendants (incl. self) cannot be chosen as parent", () => {
    expect([...categoryDescendantIds(cats, "clothing")].sort()).toEqual(["a", "b", "clothing"]);
    expect([...categoryDescendantIds(cats, "a")]).toEqual(["a"]);
  });
  it("path label joins ancestors", () => {
    expect(categoryPathLabel(cats, "a")).toBe("Clothing › Tops");
  });
});

describe("retail/wholesale pricing display (contract fields only, no tiers)", () => {
  const base = { pricePaise: 100000, wholesalePricePaise: 70000, minOrderQty: 10 };
  it("ENQUIRY_ONLY shows no buy price", () => {
    const d = pricingDisplay({ ...base, purchaseType: "ENQUIRY_ONLY" });
    expect(d.kind).toBe("enquiry");
    expect(d.retailPaise).toBeNull();
    expect(d.wholesalePaise).toBeNull();
    expect(d.lines.join(" ")).not.toContain("1,000");
  });
  it("RETAIL shows retail only; WHOLESALE shows wholesale + MOQ", () => {
    expect(pricingDisplay({ ...base, purchaseType: "RETAIL" }).lines).toEqual(["₹1,000"]);
    const w = pricingDisplay({ ...base, purchaseType: "WHOLESALE" });
    expect(w.wholesalePaise).toBe(70000);
    expect(w.lines.join(" ")).toContain("Minimum order 10");
  });
  it("BOTH shows retail and wholesale-from-MOQ; null wholesale falls back to retail only", () => {
    const both = pricingDisplay({ ...base, purchaseType: "BOTH" });
    expect(both.kind).toBe("both");
    expect(both.lines.join(" ")).toContain("Wholesale ₹700 from 10+");
    const noWholesale = pricingDisplay({ ...base, wholesalePricePaise: null, purchaseType: "BOTH" });
    expect(noWholesale.kind).toBe("retail");
    expect(noWholesale.wholesalePaise).toBeNull();
  });
  it("variant wholesale overrides product; product wholesale caps at variant retail", () => {
    expect(effectiveWholesalePaise({ wholesalePricePaise: 70000 },
      { pricePaise: 90000, wholesalePricePaise: 60000 })).toBe(60000);
    expect(effectiveWholesalePaise({ wholesalePricePaise: 70000 },
      { pricePaise: 50000, wholesalePricePaise: null })).toBe(50000);
    expect(effectiveWholesalePaise({ wholesalePricePaise: null },
      { pricePaise: 50000, wholesalePricePaise: null })).toBeNull();
  });
  it("wholesale > retail and MOQ < 1 are rejected client-side (backend enforces too)", () => {
    expect(wholesaleError(1000, 1001)).not.toBeNull();
    expect(wholesaleError(1000, 1000)).toBeNull();
    expect(wholesaleError(1000, null)).toBeNull();
    expect(minOrderQtyError("0")).not.toBeNull();
    expect(minOrderQtyError("2.5")).not.toBeNull();
    expect(minOrderQtyError("5")).toBeNull();
  });
});

describe("image metadata + ledger helpers", () => {
  it("https URLs only", () => {
    expect(httpsUrlError("https://cdn.example.com/a.jpg")).toBeNull();
    expect(httpsUrlError("http://cdn.example.com/a.jpg")).not.toBeNull();
    expect(httpsUrlError("not a url")).not.toBeNull();
    expect(httpsUrlError("")).not.toBeNull();
  });
  it("movement labels incl. Stage 4 reasons, signed deltas", () => {
    expect(movementLabel("INITIAL")).toBe("Initial stock");
    expect(movementLabel("RESTOCK")).toBe("Restock");
    expect(movementLabel("RESERVATION")).toBe("Reservation");
    expect(formatDelta(5)).toBe("+5");
    expect(formatDelta(-3)).toBe("-3");
    expect(formatDelta(0)).toBe("0");
  });
});
