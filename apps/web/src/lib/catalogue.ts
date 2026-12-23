import type { Category, Product, PublicCategory, PurchaseType, Variant } from "./types";
import { formatPaise } from "./format";

/**
 * Stage 3 catalogue helpers. Contract: docs/api-contract.md (Stage 3).
 * There are NO quantity price tiers in the contract — only a single
 * wholesale price + minOrderQty — so nothing here invents tier pricing.
 * Backend is the price source of truth; these helpers only choose which
 * contracted fields to display and mirror validation for UX.
 */

export const PURCHASE_TYPES: { value: PurchaseType; label: string; hint: string }[] = [
  { value: "RETAIL", label: "Retail only", hint: "Sold at the retail price." },
  { value: "WHOLESALE", label: "Wholesale only", hint: "Sold at the wholesale price from the minimum order quantity." },
  { value: "BOTH", label: "Retail + wholesale", hint: "Retail price, plus wholesale price from the minimum order quantity." },
  { value: "ENQUIRY_ONLY", label: "Enquiry only", hint: "Storefront shows an enquiry call-to-action instead of a buy price." },
];
export function purchaseTypeLabel(t: PurchaseType): string {
  return PURCHASE_TYPES.find((p) => p.value === t)?.label ?? t;
}

/** Wholesale must not exceed retail whenever both are set (contract rule). */
export function wholesaleError(retailPaise: number | null, wholesalePaise: number | null): string | null {
  if (retailPaise !== null && wholesalePaise !== null && wholesalePaise > retailPaise)
    return "Wholesale price must not exceed the retail price.";
  return null;
}
export function minOrderQtyError(value: string): string | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return "Minimum order quantity must be a whole number of 1 or more.";
  return null;
}
export function isHttpsUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === "https:" && value.trim().length <= 2048;
  } catch {
    return false;
  }
}
export function httpsUrlError(value: string): string | null {
  if (!value.trim()) return "Enter an image URL.";
  if (value.trim().length > 2048) return "Image URL must be 2048 characters or fewer.";
  return isHttpsUrl(value) ? null : "Image URL must start with https:// (metadata only; upload is not available yet).";
}

/**
 * Effective wholesale unit price for display: variant wholesale overrides
 * product wholesale; a product-level wholesale above a variant's retail is
 * capped at that variant's retail (mirrors the Stage 4 server resolution).
 * Null = no wholesale price set.
 */
export function effectiveWholesalePaise(
  product: Pick<Product, "wholesalePricePaise">,
  variant?: Pick<Variant, "pricePaise" | "wholesalePricePaise">,
): number | null {
  if (variant?.wholesalePricePaise != null) return variant.wholesalePricePaise;
  if (product.wholesalePricePaise == null) return null;
  return variant ? Math.min(product.wholesalePricePaise, variant.pricePaise) : product.wholesalePricePaise;
}

export interface PricingDisplay {
  kind: "enquiry" | "retail" | "wholesale" | "both";
  retailPaise: number | null;
  wholesalePaise: number | null;
  minOrderQty: number;
  lines: string[];
}
/**
 * Which prices the storefront may present, per contract:
 * ENQUIRY_ONLY -> no buy price, enquiry CTA. Wholesale prices are public
 * catalogue fields (Stage 4 contract), so BOTH/WHOLESALE show them openly.
 */
export function pricingDisplay(
  product: Pick<Product, "purchaseType" | "pricePaise" | "wholesalePricePaise" | "minOrderQty">,
  variant?: Pick<Variant, "pricePaise" | "wholesalePricePaise">,
): PricingDisplay {
  const retail = variant?.pricePaise ?? product.pricePaise;
  const wholesale = effectiveWholesalePaise(product, variant);
  const moq = product.minOrderQty;
  switch (product.purchaseType) {
    case "ENQUIRY_ONLY":
      return { kind: "enquiry", retailPaise: null, wholesalePaise: null, minOrderQty: moq,
        lines: ["Price on enquiry"] };
    case "WHOLESALE": {
      const price = wholesale ?? retail;
      return { kind: "wholesale", retailPaise: null, wholesalePaise: price, minOrderQty: moq,
        lines: [`Wholesale ${formatPaise(price)}`, `Minimum order ${moq}`] };
    }
    case "RETAIL":
      return { kind: "retail", retailPaise: retail, wholesalePaise: null, minOrderQty: moq,
        lines: [formatPaise(retail)] };
    case "BOTH":
    default:
      return wholesale !== null
        ? { kind: "both", retailPaise: retail, wholesalePaise: wholesale, minOrderQty: moq,
            lines: [formatPaise(retail), `Wholesale ${formatPaise(wholesale)} from ${moq}+`] }
        : { kind: "retail", retailPaise: retail, wholesalePaise: null, minOrderQty: moq,
            lines: [formatPaise(retail)] };
  }
}

export interface CategoryNode<T> { category: T; depth: number; children: CategoryNode<T>[] }

/** Build a tree from the flat contract list (parentId). Orphans/cycles become roots. */
export function buildCategoryTree<T extends { id: string; parentId: string | null; sortOrder: number; name: string }>(
  categories: T[],
): CategoryNode<T>[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const childrenOf = new Map<string, T[]>();
  const roots: T[] = [];
  for (const c of categories) {
    if (c.parentId && byId.has(c.parentId) && c.parentId !== c.id) {
      const list = childrenOf.get(c.parentId) ?? [];
      list.push(c);
      childrenOf.set(c.parentId, list);
    } else {
      roots.push(c);
    }
  }
  const sort = (list: T[]) => [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const seen = new Set<string>();
  const build = (c: T, depth: number): CategoryNode<T> => {
    seen.add(c.id);
    const kids = sort(childrenOf.get(c.id) ?? []).filter((k) => !seen.has(k.id));
    return { category: c, depth, children: kids.map((k) => build(k, depth + 1)) };
  };
  const tree = sort(roots).map((c) => build(c, 1));
  // Anything unreachable (cycle) is surfaced as a root rather than dropped.
  for (const c of sort(categories)) if (!seen.has(c.id)) tree.push(build(c, 1));
  return tree;
}
export function flattenCategoryTree<T>(nodes: CategoryNode<T>[]): { category: T; depth: number }[] {
  return nodes.flatMap((n) => [{ category: n.category, depth: n.depth }, ...flattenCategoryTree(n.children)]);
}
/** Ids that may not be chosen as parent of `id` (itself + descendants; backend also rejects cycles). */
export function categoryDescendantIds(categories: Pick<Category, "id" | "parentId">[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of categories) {
      if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; }
    }
  }
  return out;
}
export function categoryPathLabel<T extends { id: string; name: string; parentId: string | null }>(
  categories: T[], id: string,
): string {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const parts: string[] = [];
  let cur = byId.get(id);
  const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    parts.unshift(cur.name);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return parts.join(" › ");
}
export type AnyCategory = Category | PublicCategory;

export function movementLabel(reason: string): string {
  const labels: Record<string, string> = {
    INITIAL: "Initial stock",
    ADJUSTMENT: "Adjustment",
    RESTOCK: "Restock",
    CORRECTION: "Correction",
    RESERVATION: "Reservation",
    SALE: "Sale",
    RELEASE: "Reservation released",
    RESTOCK_RETURN: "Return restock",
  };
  return labels[reason] ?? reason.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
}
export function formatDelta(delta: number): string {
  return delta > 0 ? `+${delta}` : String(delta);
}
