export type Role = "OWNER" | "ADMIN" | "STAFF";
export type Status = "DRAFT" | "PUBLISHED";
export type PurchaseType = "RETAIL" | "WHOLESALE" | "BOTH" | "ENQUIRY_ONLY";
export type StockReason = "INITIAL" | "ADJUSTMENT" | "RESTOCK" | "CORRECTION";

export interface User {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  createdAt: string;
}
export interface Tenant { id: string; name: string }
export interface AuthResponse { user: User; tenant: Tenant; role: Role }

export interface Store {
  id: string;
  tenantId?: string;
  name: string;
  slug: string;
  description: string | null;
  /** Stage 4 additive field; displayed only if present, not edited in Stage 3 UI. */
  gstin?: string | null;
  status: Status;
  createdAt: string;
  updatedAt: string;
}
export interface Category {
  id: string;
  tenantId?: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  status: Status;
  createdAt?: string;
  updatedAt?: string;
}
export interface PublicCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
}
export interface Variant {
  id: string;
  name: string;
  sku: string;
  pricePaise: number;
  wholesalePricePaise: number | null;
  stock: number;
}
export interface ProductImage {
  id: string;
  url: string;
  altText: string | null;
  sortOrder: number;
}
export interface InventoryMovement {
  id: string;
  variantId: string;
  delta: number;
  /** Stage 3: INITIAL/ADJUSTMENT/RESTOCK/CORRECTION; Stage 4 adds RESERVATION/SALE etc. */
  reason: string;
  createdById: string | null;
  createdAt: string;
}
export interface Product {
  id: string;
  tenantId?: string;
  storeId?: string;
  name: string;
  description: string | null;
  sku: string;
  pricePaise: number;
  compareAtPricePaise: number | null;
  status: Status;
  categoryId?: string | null;
  category: { id: string; name: string; slug: string } | null;
  purchaseType: PurchaseType;
  wholesalePricePaise: number | null;
  minOrderQty: number;
  /** Stage 4 additive field; not edited in Stage 3 UI. */
  taxRateBps?: number;
  variants: Variant[];
  images: ProductImage[];
  createdAt: string;
  updatedAt: string;
}
export interface Pagination { page: number; pageSize: number; total: number; totalPages: number }
export interface ProductList { products: Product[]; pagination: Pagination }

export interface Invitation {
  id: string;
  email: string;
  role: "ADMIN" | "STAFF";
  status: "PENDING" | "EXPIRED" | "ACCEPTED" | "REVOKED";
  expiresAt: string;
  createdAt: string;
}
