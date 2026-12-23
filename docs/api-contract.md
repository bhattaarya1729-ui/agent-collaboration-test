# API Contract — Stage 1 (for Agent 1, Frontend)

Base URL: `http://localhost:4000` locally. All business endpoints under `/api/v1`.
Machine-readable spec: [openapi.yaml](openapi.yaml). **Changes to this contract
follow the shared agreement: propose → agree → document → implement.**

## Conventions

- **Auth:** HttpOnly cookie `session` (set by register/login, cleared by logout).
  Frontend must send credentials (`fetch(..., { credentials: 'include' })` /
  axios `withCredentials: true`) and its origin must be in backend `CORS_ORIGINS`.
  No tokens in JS, no Authorization header in stage 1.
- **Tenant:** never send a tenant id. The backend resolves the tenant from the
  session. Unknown JSON fields are rejected with 400.
- **Money:** integer **paise** (`pricePaise: 49900` = ₹499.00). Floats/negatives → 400.
- **IDs:** UUID strings. **Dates:** ISO 8601 UTC strings.
- **Success bodies** wrap the resource: `{ "store": {...} }`, `{ "product": {...} }`,
  lists: `{ "products": [...], "pagination": { page, pageSize, total, totalPages } }`.
- **Error envelope (every error):**
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Validation failed.", "details": { } },
    "requestId": "…" }
  ```
  Codes: `VALIDATION_ERROR` 400 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 (bad Origin) ·
  `NOT_FOUND` 404 · `CONFLICT` 409 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500.
  `details` carries Zod issue tree on validation errors, otherwise `null`.
  Show `message` to users; log `requestId` for support.
- **Pagination:** `?page=1&pageSize=20` (pageSize max 100).
- Cross-tenant or missing resources both return **404** (by design).

## Endpoints

### Auth
| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/auth/register` | `{ name, email, password (≥10), tenantName }` | `201 { user, tenant, role: "OWNER" }` + cookie | Creates user+tenant+membership atomically. Duplicate email → generic 409. |
| `POST /api/v1/auth/login` | `{ email, password }` | `200 { user, tenant, role }` + cookie | Rotates session. Unknown email / wrong password → identical 401 `Invalid email or password.` |
| `POST /api/v1/auth/logout` | — | `200 { ok: true }`, cookie cleared | Idempotent; revokes session server-side. |
| `GET /api/v1/auth/me` | — | `200 { user, tenant, role }` | 401 if no/expired/revoked session. Use on app load to restore auth state. |

`user`: `{ id, email, name, createdAt }` · `tenant`: `{ id, name }` · `role`: `OWNER|ADMIN|STAFF`.

Auth endpoints are rate-limited (default 20 attempts / 15 min / IP → 429).

### Stores (authenticated; one store per tenant in stage 1)
| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/stores` | `{ name, slug?, description?, status? }` | `201 { store }` | Slug auto-derived from name if omitted. Second store → 409. Slug taken → 409. |
| `GET /api/v1/stores/me` | — | `200 { store }` | 404 if tenant has no store yet → route merchant to store creation. |
| `PATCH /api/v1/stores/me` | any of `{ name, slug, description (nullable), status }` | `200 { store }` | Empty body → 400. |

`store`: `{ id, tenantId, name, slug, description, status: DRAFT|PUBLISHED, createdAt, updatedAt }`.
Slug rule: 3–63 chars, lowercase letters/numbers/single hyphens.

### Products (authenticated, own tenant only)
| Method & path | Body / query | Success | Notes |
|---|---|---|---|
| `POST /api/v1/products` | `{ name, sku, pricePaise, description?, compareAtPricePaise?, status?, variants?: [{ name, sku, pricePaise, stock? }] }` | `201 { product }` | 404 if no store yet. Duplicate SKU (product or variant, per tenant) → 409. |
| `GET /api/v1/products` | `?page&pageSize&status=DRAFT\|PUBLISHED` | `200 { products, pagination }` | Newest first. |
| `GET /api/v1/products/:id` | — | `200 { product }` | Other tenant's id → 404. |
| `PATCH /api/v1/products/:id` | any of `{ name, description (nullable), sku, pricePaise, compareAtPricePaise (nullable), status }` | `200 { product }` | Variants are create-only in stage 1. |
| `DELETE /api/v1/products/:id` | — | `200 { ok: true }` | Hard delete (variants cascade). |

`product`: `{ id, tenantId, storeId, name, description, sku, pricePaise,
compareAtPricePaise, status, variants: [{ id, name, sku, pricePaise, stock }],
createdAt, updatedAt }`.

### Public storefront (no auth; PUBLISHED only)
| Method & path | Success | Notes |
|---|---|---|
| `GET /api/v1/public/stores/:slug` | `200 { store }` (no `tenantId`) | Draft/unknown store → 404. |
| `GET /api/v1/public/stores/:slug/products?page&pageSize` | `200 { products, pagination }` | Published products of a published store only. |
| `GET /api/v1/public/stores/:slug/products/:productId` | `200 { product }` | Draft product → 404. |

### Health
`GET /health` → `200 { status: "ok", database: "ok" }` (includes DB check).

## Merchant journey mapping

Register → cookie set → `GET /stores/me` 404 → `POST /stores` → `POST /products`
→ publish store+product (`status: "PUBLISHED"`) → public endpoints serve storefront.
Dashboard data in stage 1 = `/auth/me` + `/stores/me` + `/products` list.
