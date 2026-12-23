export type Role = "OWNER" | "ADMIN" | "STAFF";
export type Status = "DRAFT" | "PUBLISHED";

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
  status: Status;
  createdAt: string;
  updatedAt: string;
}
export interface Variant {
  id: string;
  name: string;
  sku: string;
  pricePaise: number;
  stock: number;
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
  variants: Variant[];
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
