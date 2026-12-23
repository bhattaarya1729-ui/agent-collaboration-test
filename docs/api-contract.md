# API Contract — Frontend Requirements (Agent 1 proposal)

Status: **PROPOSED by Agent 1, 2026-12-23. Not agreed. No endpoint, field or auth behaviour below may be implemented against until Agent 2 confirms or amends it.** Paths are illustrative; Agent 2 owns the final routes. All API changes must be documented here before either agent implements them.

## Cross-cutting requirements

- **Auth/session:** frontend preference is an httpOnly, Secure, SameSite session cookie set by the backend; no tokens in local storage. If Agent 2 chooses bearer tokens instead, document storage/refresh/revocation explicitly — frontend will not store auth secrets in local storage.
- **Tenant isolation:** merchant identity and store ownership derive from the session server-side. Frontend never sends a trusted merchant ID. Public storefront resolves the store from slug/subdomain server-side and returns published products only.
- **Errors:** one JSON shape for all failures, proposed:
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Human-readable summary",
               "fieldErrors": { "email": ["Email is already registered"] } } }
  ```
  Status codes: 400 malformed, 401 unauthenticated/session expired, 403 authenticated but not allowed, 404 not found (including other tenants' resources), 409 conflict (duplicate email, taken slug), 422 validation, 429 rate limited, 500 server error.
- **Validation:** shared Zod schemas where practical, so frontend messages match backend rules exactly (password policy, slug rules, price/stock bounds).
- **Pagination/filtering:** proposed `?page=1&pageSize=20&search=&status=` with response `{ "items": [], "page": 1, "pageSize": 20, "total": 0 }`. Agent 2 to confirm or replace with cursor pagination.
- **Money:** proposed integer minor units + ISO currency, e.g. `{ "priceAmount": 49900, "currency": "INR" }`, formatted by the frontend. Backend is source of truth for price; frontend never computes totals that matter.
- **IDs/timestamps:** opaque string IDs; ISO 8601 UTC timestamps (`createdAt`, `updatedAt`).

## Proposed endpoints

### Auth
| Capability | Proposed route | Request | Success response |
|---|---|---|---|
| Register merchant | `POST /auth/register` | `{ name, email, password }` | `201 { merchant, store: null }` + session cookie; or verification-pending state if required |
| Login | `POST /auth/login` | `{ email, password }` | `200 { merchant, store }` (`store` null until created) + session cookie |
| Logout | `POST /auth/logout` | — | `204`, session invalidated server-side |
| Current session | `GET /auth/me` | — | `200 { merchant, store }`; `401` when no/expired session |

`merchant`: `{ id, name, email, emailVerified, createdAt }`. Open questions: email verification required before store creation? Password policy? Login rate limiting / lockout response? Session lifetime and refresh behaviour?

### Store
| Capability | Proposed route | Request | Success response |
|---|---|---|---|
| Check slug availability | `GET /stores/slug-availability?slug=` | — | `{ slug, available, reason? }` |
| Create store | `POST /stores` | `{ name, slug, description?, currency? }` | `201 { store }`; `409` if slug taken; one store per merchant in this increment unless Agent 2 says otherwise |
| Get my store | `GET /stores/me` | — | `200 { store }`; `404` if none |
| Update store | `PATCH /stores/me` | `{ name?, description? }` | `200 { store }` |

`store`: `{ id, name, slug, description, currency, status, storefrontUrl, createdAt, updatedAt }`. Open questions: slug rules (length, characters, reserved words), can slug change after creation, store `status` values, subdomain URL format.

### Dashboard
| Capability | Proposed route | Success response |
|---|---|---|
| Overview summary | `GET /dashboard/summary` | `{ productCounts: { total, published, draft }, recentProducts: [productSummary] }` |

Alternative: frontend composes from product list endpoints — Agent 2 to choose; frontend will not invent metrics either way.

### Products (merchant, authenticated, own store only)
| Capability | Proposed route | Request | Success response |
|---|---|---|---|
| List | `GET /merchant/products?page&pageSize&search&status` | — | paginated `{ items: [product], ... }` |
| Create | `POST /merchant/products` | product input (below) | `201 { product }` |
| Get | `GET /merchant/products/{id}` | — | `200 { product }`; `404` for other tenants' products |
| Update | `PATCH /merchant/products/{id}` | partial product input | `200 { product }` |
| Delete | `DELETE /merchant/products/{id}` | — | `204`; hard vs soft delete is Agent 2's decision, documented here |
| Publish/unpublish | via `status` in PATCH, or `POST /merchant/products/{id}/publish` + `/unpublish` | — | `200 { product }`; Agent 2 to choose one mechanism |

Product input (proposed): `{ name, description?, priceAmount, currency?, sku?, stockQuantity?, status: "draft" | "published", imageUrl? }`.
Product (proposed): `{ id, name, slug, description, priceAmount, currency, sku, stockQuantity, status, imageUrl, createdAt, updatedAt }`.
Open questions: image upload endpoint (multipart, size/type limits, ordering, multiple images?) vs URL only; is `slug` auto-generated from name and unique per store; SKU uniqueness scope; stock required in this increment or later; price bounds; description format (plain text vs markdown)?

### Public storefront (unauthenticated)
| Capability | Proposed route | Success response |
|---|---|---|
| Store + published products | `GET /public/stores/{storeSlug}` and `GET /public/stores/{storeSlug}/products?page&pageSize&search` | `{ store: { name, slug, description, currency }, items: [productSummary], ... }`; `404` unknown store |
| Product detail | `GET /public/stores/{storeSlug}/products/{productSlug}` | `{ product }`; `404` for draft/archived/other-store products |

Public product fields must exclude merchant-internal data. Stock display (exact quantity vs in/out of stock) is a contract decision.

## Backend dependencies summary

Session mechanism and lifetime; email verification; password policy; slug rules/reserved words; one-store-per-merchant rule; product status model and publish mechanism; image handling; money representation and currency source; pagination style; error shape; rate limits. Frontend implementation of each feature starts only after its row here is marked agreed.
