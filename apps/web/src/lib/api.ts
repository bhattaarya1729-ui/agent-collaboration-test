import type {
  AuthResponse, Cart, Category, CheckoutResult, Customer, CustomerStatus,
  CustomerType, InventoryMovement, Invitation, Order, OrderStatus, Pagination,
  PaymentConfig, PaymentInitiation, Product, ProductImage, ProductList,
  PublicCategory, PublicOrder, Refund, Status, Store, Variant,
} from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:4000";

interface ZodTree {
  errors?: string[];
  properties?: Record<string, ZodTree>;
}
interface ErrorBody {
  error?: { code?: string; message?: string; details?: ZodTree | null };
  requestId?: string;
}

export class ApiError extends Error {
  status: number;
  code: string;
  requestId?: string;
  fieldErrors: Record<string, string>;
  constructor(status: number, body: ErrorBody) {
    super(body.error?.message ?? `Request failed (${status}).`);
    this.status = status;
    this.code = body.error?.code ?? "UNKNOWN";
    this.requestId = body.requestId;
    this.fieldErrors = extractFieldErrors(body.error?.details ?? null);
  }
}

/** Map Zod issue tree: details.properties.<field>.errors[0]; nested variants.0.sku etc. */
export function extractFieldErrors(details: ZodTree | null): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (node: ZodTree, prefix: string) => {
    if (node.errors?.length && prefix) out[prefix] = node.errors[0]!;
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      walk(child, prefix ? `${prefix}.${key}` : key);
    }
  };
  if (details) walk(details, "");
  return out;
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();
export function onUnauthorized(fn: Listener): () => void {
  unauthorizedListeners.add(fn);
  return () => unauthorizedListeners.delete(fn);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v1${path}`, {
      ...init,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(0, {
      error: { code: "NETWORK", message: "Could not reach the server. Check that the backend is running." },
    });
  }
  const body = (await res.json().catch(() => ({}))) as T & ErrorBody;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/login")) {
      unauthorizedListeners.forEach((fn) => fn());
    }
    throw new ApiError(res.status, body);
  }
  return body;
}
const post = <T,>(path: string, data?: unknown) =>
  request<T>(path, { method: "POST", body: data === undefined ? undefined : JSON.stringify(data) });
const patch = <T,>(path: string, data: unknown) =>
  request<T>(path, { method: "PATCH", body: JSON.stringify(data) });

export const api = {
  register: (data: { name: string; email: string; password: string; tenantName: string }) =>
    post<AuthResponse>("/auth/register", data),
  login: (data: { email: string; password: string }) => post<AuthResponse>("/auth/login", data),
  logout: () => post<{ ok: true }>("/auth/logout"),
  me: () => request<AuthResponse>("/auth/me"),
  verifyEmail: (token: string) => post<{ ok: true; emailVerified: true }>("/auth/verify-email", { token }),
  resendVerification: (email: string) =>
    post<{ ok: true; message: string }>("/auth/resend-verification", { email }),
  forgotPassword: (email: string) =>
    post<{ ok: true; message: string }>("/auth/forgot-password", { email }),
  resetPassword: (token: string, password: string) =>
    post<{ ok: true }>("/auth/reset-password", { token, password }),

  slugAvailability: (slug: string) =>
    request<{ slug: string; available: boolean; reason?: string }>(
      `/stores/slug-availability?slug=${encodeURIComponent(slug)}`,
    ),
  createStore: (data: { name: string; slug?: string; description?: string; status?: Status; gstin?: string }) =>
    post<{ store: Store }>("/stores", data),
  myStore: () => request<{ store: Store }>("/stores/me"),
  updateStore: (data: Partial<{ name: string; slug: string; description: string | null; status: Status; gstin: string | null }>) =>
    patch<{ store: Store }>("/stores/me", data),

  listProducts: (params: {
    page?: number; pageSize?: number; status?: Status;
    search?: string; categoryId?: string; category?: string;
  } = {}) => {
    const q = new URLSearchParams();
    if (params.page) q.set("page", String(params.page));
    if (params.pageSize) q.set("pageSize", String(params.pageSize));
    if (params.status) q.set("status", params.status);
    if (params.search?.trim()) q.set("search", params.search.trim().slice(0, 200));
    if (params.categoryId) q.set("categoryId", params.categoryId);
    if (params.category) q.set("category", params.category);
    const qs = q.toString();
    return request<ProductList>(`/products${qs ? `?${qs}` : ""}`);
  },
  getProduct: (id: string) => request<{ product: Product }>(`/products/${id}`),
  createProduct: (data: unknown) => post<{ product: Product }>("/products", data),
  updateProduct: (id: string, data: unknown) => patch<{ product: Product }>(`/products/${id}`, data),
  deleteProduct: (id: string) => request<{ ok: true }>(`/products/${id}`, { method: "DELETE" }),

  listInvitations: () => request<{ invitations: Invitation[] }>("/invitations"),
  createInvitation: (email: string, role: "ADMIN" | "STAFF") =>
    post<{ invitation: Invitation }>("/invitations", { email, role }),
  revokeInvitation: (id: string) => request<{ ok: true }>(`/invitations/${id}`, { method: "DELETE" }),
  acceptInvitation: (data: { token: string; name?: string; password?: string }) =>
    post<AuthResponse>("/invitations/accept", data),

  // --- Stage 3 categories (OWNER/ADMIN write, all roles read) ---
  listCategories: () => request<{ categories: Category[] }>("/categories"),
  getCategory: (id: string) => request<{ category: Category }>(`/categories/${id}`),
  createCategory: (data: unknown) => post<{ category: Category }>("/categories", data),
  updateCategory: (id: string, data: unknown) =>
    patch<{ category: Category }>(`/categories/${id}`, data),
  deleteCategory: (id: string) => request<{ ok: true }>(`/categories/${id}`, { method: "DELETE" }),

  // --- Stage 3 variants + inventory ledger (delete: OWNER/ADMIN) ---
  createVariant: (productId: string, data: unknown) =>
    post<{ variant: Variant }>(`/products/${productId}/variants`, data),
  updateVariant: (productId: string, variantId: string, data: unknown) =>
    patch<{ variant: Variant }>(`/products/${productId}/variants/${variantId}`, data),
  deleteVariant: (productId: string, variantId: string) =>
    request<{ ok: true }>(`/products/${productId}/variants/${variantId}`, { method: "DELETE" }),
  listMovements: (productId: string, variantId: string, page = 1, pageSize = 20) =>
    request<{ movements: InventoryMovement[]; pagination: Pagination }>(
      `/products/${productId}/variants/${variantId}/movements?page=${page}&pageSize=${pageSize}`,
    ),

  // --- Stage 3 product image metadata (https URL only; delete: OWNER/ADMIN) ---
  createImage: (productId: string, data: unknown) =>
    post<{ image: ProductImage }>(`/products/${productId}/images`, data),
  updateImage: (productId: string, imageId: string, data: unknown) =>
    patch<{ image: ProductImage }>(`/products/${productId}/images/${imageId}`, data),
  deleteImage: (productId: string, imageId: string) =>
    request<{ ok: true }>(`/products/${productId}/images/${imageId}`, { method: "DELETE" }),

  publicStore: (slug: string) => request<{ store: Store }>(`/public/stores/${encodeURIComponent(slug)}`),
  publicCategories: (slug: string) =>
    request<{ categories: PublicCategory[] }>(
      `/public/stores/${encodeURIComponent(slug)}/categories`,
    ),
  publicProducts: (
    slug: string,
    params: { page?: number; pageSize?: number; search?: string; category?: string } = {},
  ) => {
    const q = new URLSearchParams();
    q.set("page", String(params.page ?? 1));
    q.set("pageSize", String(params.pageSize ?? 20));
    if (params.search?.trim()) q.set("search", params.search.trim().slice(0, 200));
    if (params.category) q.set("category", params.category);
    return request<ProductList>(
      `/public/stores/${encodeURIComponent(slug)}/products?${q.toString()}`,
    );
  },
  publicProduct: (slug: string, productId: string) =>
    request<{ product: Product }>(
      `/public/stores/${encodeURIComponent(slug)}/products/${productId}`,
    ),
  // --- Stage 4 customers (all roles write; delete OWNER/ADMIN) ---
  listCustomers: (params: {
    page?: number; pageSize?: number; status?: CustomerStatus;
    customerType?: CustomerType; search?: string;
  } = {}) => {
    const q = new URLSearchParams();
    q.set("page", String(params.page ?? 1));
    q.set("pageSize", String(params.pageSize ?? 20));
    if (params.status) q.set("status", params.status);
    if (params.customerType) q.set("customerType", params.customerType);
    if (params.search?.trim()) q.set("search", params.search.trim().slice(0, 200));
    return request<{ customers: Customer[]; pagination: Pagination }>(
      `/customers?${q.toString()}`);
  },
  getCustomer: (id: string) => request<{ customer: Customer }>(`/customers/${id}`),
  createCustomer: (data: unknown) => post<{ customer: Customer }>("/customers", data),
  updateCustomer: (id: string, data: unknown) =>
    patch<{ customer: Customer }>(`/customers/${id}`, data),
  deleteCustomer: (id: string) =>
    request<{ ok: true }>(`/customers/${id}`, { method: "DELETE" }),

  // --- Stage 4 merchant orders (STAFF confirm/ship; OWNER/ADMIN deliver/cancel) ---
  listOrders: (params: { page?: number; pageSize?: number; status?: OrderStatus } = {}) => {
    const q = new URLSearchParams();
    q.set("page", String(params.page ?? 1));
    q.set("pageSize", String(params.pageSize ?? 20));
    if (params.status) q.set("status", params.status);
    return request<{ orders: Order[]; pagination: Pagination }>(`/orders?${q.toString()}`);
  },
  getOrder: (id: string) => request<{ order: Order }>(`/orders/${id}`),
  transitionOrder: (id: string, status: OrderStatus) =>
    patch<{ order: Order }>(`/orders/${id}/status`, { status }),
  expireReservations: () => post<{ expired: number }>("/orders/expire-reservations"),
  refundOrder: (id: string, data: { amountPaise?: number; reason?: string }) =>
    post<{ refund: Refund }>(`/orders/${id}/refund`, data),

  // --- Stage 5 payments config (OWNER only; secrets never returned) ---
  getPaymentConfig: () => request<{ config: PaymentConfig }>("/payments/config"),
  putPaymentConfig: (data: { provider: "RAZORPAY"; keyId: string; keySecret: string; webhookSecret: string }) =>
    request<{ config: PaymentConfig }>("/payments/config", {
      method: "PUT", body: JSON.stringify(data),
    }),
  deletePaymentConfig: () =>
    request<{ ok: true }>("/payments/config", { method: "DELETE" }),

  // --- Stage 4 guest cart + checkout (X-Cart-Token header; backend totals only) ---
  createCart: (slug: string, customerType: CustomerType) =>
    post<{ cart: Cart; cartToken: string }>(
      `/public/stores/${encodeURIComponent(slug)}/carts`, { customerType }),
  getCart: (token: string) =>
    request<{ cart: Cart }>("/public/carts", { headers: { "X-Cart-Token": token } }),
  addCartItem: (token: string, variantId: string, quantity: number) =>
    request<{ cart: Cart }>("/public/carts/items", {
      method: "POST", headers: { "X-Cart-Token": token },
      body: JSON.stringify({ variantId, quantity }),
    }),
  updateCartItem: (token: string, itemId: string, quantity: number) =>
    request<{ cart: Cart }>(`/public/carts/items/${itemId}`, {
      method: "PATCH", headers: { "X-Cart-Token": token },
      body: JSON.stringify({ quantity }),
    }),
  removeCartItem: (token: string, itemId: string) =>
    request<{ cart: Cart }>(`/public/carts/items/${itemId}`, {
      method: "DELETE", headers: { "X-Cart-Token": token },
    }),
  checkout: (token: string, idempotencyKey: string, data: unknown) =>
    request<CheckoutResult>("/checkout", {
      method: "POST",
      headers: { "X-Cart-Token": token, "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(data),
    }),
  trackOrder: (slug: string, orderNumber: string, token: string) =>
    request<{ order: PublicOrder }>(
      `/public/stores/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderNumber)}?token=${encodeURIComponent(token)}`),
  initiatePublicPayment: (slug: string, orderNumber: string, token: string) =>
    post<{ payment: PaymentInitiation }>(
      `/public/stores/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderNumber)}/payments`,
      { token }),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return err.requestId ? `${err.message} (ref: ${err.requestId})` : err.message;
  }
  return "Something went wrong. Please try again.";
}
