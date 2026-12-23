import type {
  AuthResponse, Invitation, Product, ProductList, Status, Store,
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
  createStore: (data: { name: string; slug?: string; description?: string; status?: Status }) =>
    post<{ store: Store }>("/stores", data),
  myStore: () => request<{ store: Store }>("/stores/me"),
  updateStore: (data: Partial<{ name: string; slug: string; description: string | null; status: Status }>) =>
    patch<{ store: Store }>("/stores/me", data),

  listProducts: (params: { page?: number; pageSize?: number; status?: Status } = {}) => {
    const q = new URLSearchParams();
    if (params.page) q.set("page", String(params.page));
    if (params.pageSize) q.set("pageSize", String(params.pageSize));
    if (params.status) q.set("status", params.status);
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

  publicStore: (slug: string) => request<{ store: Store }>(`/public/stores/${encodeURIComponent(slug)}`),
  publicProducts: (slug: string, page = 1, pageSize = 20) =>
    request<ProductList>(
      `/public/stores/${encodeURIComponent(slug)}/products?page=${page}&pageSize=${pageSize}`,
    ),
  publicProduct: (slug: string, productId: string) =>
    request<{ product: Product }>(
      `/public/stores/${encodeURIComponent(slug)}/products/${productId}`,
    ),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return err.requestId ? `${err.message} (ref: ${err.requestId})` : err.message;
  }
  return "Something went wrong. Please try again.";
}
