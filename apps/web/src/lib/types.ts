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

// --- Stage 4 commerce + Stage 5 payments (docs/api-contract.md) ---
export type CustomerType = "RETAIL" | "WHOLESALE";
export type CustomerStatus = "ACTIVE" | "BLOCKED";
export interface Customer {
  id: string; tenantId: string; name: string;
  email: string | null; phone: string | null; gstin: string | null;
  customerType: CustomerType; status: CustomerStatus;
  createdAt: string; updatedAt: string;
}
export interface CartItem {
  itemId: string; variantId: string; productId: string;
  productName: string; variantName: string; sku: string; quantity: number;
  available: boolean; unitPricePaise: number | null;
  purchaseTypeApplied: CustomerType | null; taxRateBps: number;
  lineSubtotalPaise: number | null; taxPaise: number | null; lineTotalPaise: number | null;
}
export interface Cart {
  id: string; storeId: string; customerId: string | null;
  customerType: CustomerType; status: "ACTIVE" | "CONVERTED" | "EXPIRED";
  expiresAt: string; items: CartItem[];
  subtotalPaise: number; taxPaise: number; totalPaise: number; createdAt: string;
}
export type PaymentMethod = "COD" | "MANUAL" | "ONLINE";
export type OrderStatus =
  | "PENDING_PAYMENT" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "REFUNDED";
export interface OrderItem {
  id: string; productId: string | null; variantId: string | null;
  productName: string; variantName: string; sku: string;
  unitPricePaise: number; quantity: number; purchaseTypeApplied: CustomerType;
  taxRateBps: number; lineSubtotalPaise: number; taxPaise: number; lineTotalPaise: number;
}
export interface ShippingAddress {
  line1: string; line2?: string | null; city: string; state: string;
  pincode: string; country?: string;
}
export interface Order {
  id: string; tenantId: string; storeId: string; customerId: string | null;
  orderNumber: string; status: OrderStatus; paymentMethod: PaymentMethod;
  customer: { name: string; email: string | null; phone: string | null; gstin: string | null };
  shippingAddress: ShippingAddress; items: OrderItem[];
  subtotalPaise: number; taxPaise: number; totalPaise: number;
  reservationExpiresAt: string | null; confirmedAt: string | null;
  shippedAt: string | null; deliveredAt: string | null; cancelledAt: string | null;
  createdAt: string; updatedAt: string;
}
export interface PublicOrder {
  orderNumber: string; status: OrderStatus; paymentMethod: PaymentMethod;
  store: { name: string; slug: string }; items: OrderItem[];
  subtotalPaise: number; taxPaise: number; totalPaise: number; createdAt: string;
  confirmedAt: string | null; shippedAt: string | null;
  deliveredAt: string | null; cancelledAt: string | null;
}
export interface PaymentInitiation {
  id: string; status: string; provider: string; providerOrderId: string;
  amountPaise: number; currency: string; keyId: string;
}
export interface CheckoutResult {
  order: Order; trackingToken: string | null; payment?: PaymentInitiation;
}
export type PaymentConfig =
  | { configured: false }
  | { configured: true; provider: string; keyIdMasked: string;
      webhookPath: string | null; updatedAt: string };
export interface Refund {
  id: string; orderId: string; paymentId: string; providerRefundId: string;
  amountPaise: number; status: "PENDING" | "PROCESSED" | "FAILED";
  reason: string | null; createdAt: string;
}
