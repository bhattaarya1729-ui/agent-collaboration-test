# API Contract — Stage 1 (AGREED, as implemented)

Status: **AGREED for Stage 1, 2026-12-23.** This document merges Agent 1's
frontend-requirements proposal (2026-12-23, explicitly "PROPOSED, not agreed;
Agent 2 confirms or amends") with Agent 2's implemented backend. Every Agent 1
open question and delta is answered explicitly below; the disposition record at
the end shows nothing from the proposal was dropped. Machine-readable spec:
[openapi.yaml](openapi.yaml). **Changes follow the shared agreement:
propose → agree → document → implement. All API changes are documented here
before either agent implements them.**

Base URL: `http://localhost:4000` locally. All business endpoints under `/api/v1`.

## Cross-cutting (agreed)

- **Auth/session:** Agent 1's preference adopted as-is. HttpOnly cookie named
  `session`, `SameSite=Lax`, `Secure` in production, `Path=/`, set by
  register/login, cleared by logout. No tokens in JS or local storage, no
  Authorization header in Stage 1. Frontend sends credentials
  (`fetch(..., { credentials: 'include' })` / axios `withCredentials: true`);
  its origin must be in backend `CORS_ORIGINS`. State-changing requests with a
  disallowed `Origin` header → 403 (CSRF defence-in-depth).
- **Tenant isolation:** merchant identity and store ownership derive from the
  session server-side; frontend never sends a tenant/merchant ID (unknown JSON
  fields, including a client-supplied `tenantId`, are rejected with 400).
  Public storefront resolves the store from the slug server-side and returns
  published products only. Cross-tenant resources return **404**, never 403.
- **Validation:** Zod strict-object schemas on every request server-side.
  Shared-schema package is deferred until the monorepo layout is agreed
  (see architecture-decisions.md); the rules below are the exact rules the
  frontend should mirror.
- **IDs/timestamps:** UUID strings; ISO 8601 UTC timestamps (`createdAt`,
  `updatedAt`). Adopted as proposed.
- **Success bodies** wrap the resource: `{ "store": {...} }`,
  `{ "product": {...} }`.

### Error shape — final (delta from Agent 1 proposal)

Agent 1 proposed `{ error: { code, message, fieldErrors } }`. **Implemented
final shape** (one shape for all failures, as proposed in spirit):

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Validation failed.",
             "details": { } },
  "requestId": "…" }
```

- `fieldErrors` is **not** a top-level key. Field errors appear inside
  `error.details`, which carries the Zod issue tree on validation errors:
  `details.properties.<field>.errors` is an array of messages for that field
  (nested fields nest under `properties`); `details.errors` holds form-level
  messages. Example:
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Validation failed.",
      "details": { "errors": [],
                   "properties": { "email": { "errors": ["Invalid email address"] } } } },
    "requestId": "…" }
  ```
  Frontend mapping: field error for `email` =
  `error.details?.properties?.email?.errors?.[0]`. Duplicate-email is a 409
  with a generic message (see below), not a field error, to prevent account
  enumeration.
- `details` is `null` on non-validation errors. Show `message` to users; log
  `requestId` for support (also echoed in the `x-request-id` response header).

### Status codes — final (delta from Agent 1 proposal)

Agent 1 proposed 422 for validation. **Implemented final: validation is 400**
(`VALIDATION_ERROR`), covering malformed JSON, unknown fields, and schema
violations alike — one code path, no 400/422 split for the frontend to handle.

| Code | `error.code` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Malformed body, unknown field, schema violation |
| 401 | `UNAUTHORIZED` | No/expired/revoked session; invalid credentials |
| 403 | `FORBIDDEN` | Authenticated but not allowed (Stage 1: disallowed Origin on mutations) |
| 404 | `NOT_FOUND` | Missing resource **or another tenant's resource** |
| 409 | `CONFLICT` | Duplicate email, taken slug, duplicate SKU, second store |
| 429 | `RATE_LIMITED` | Auth rate limit exceeded |
| 500 | `INTERNAL_ERROR` | Server error; no internal details leaked |

### Pagination — final

Agent 1 proposed `?page=1&pageSize=20&search=&status=` with
`{ items, page, pageSize, total }`. **Implemented:** offset pagination as
proposed (not cursor), `?page=1&pageSize=20` (page ≥ 1, pageSize 1–100,
default 20), response wraps the named list plus a pagination object:

```json
{ "products": [ ... ],
  "pagination": { "page": 1, "pageSize": 20, "total": 0, "totalPages": 1 } }
```

Deltas: list key is `products`, not `items`; pagination fields nest under
`pagination` and add `totalPages`. `status=DRAFT|PUBLISHED` filter exists on
the merchant product list. **`search` is not implemented in Stage 1** (see
"Proposed, not yet implemented"). Lists are newest-first.

### Money — final (delta from Agent 1 proposal)

Agent 1 proposed `{ priceAmount: 49900, currency: "INR" }`. **Implemented
final: integer paise fields named `pricePaise`** (`49900` = ₹499.00), plus
`compareAtPricePaise` (nullable). No `currency` field anywhere in Stage 1 —
currency is implicitly **INR** for every store (Indian-market wedge; a
per-store currency field arrives with multi-currency work, contract change
through the shared process). Floats/negatives → 400. Backend is source of
truth for price; frontend formats for display and never computes totals that
matter (no totals exist in this slice).

### Naming — merchant vs user/tenant (delta from Agent 1 proposal)

Agent 1 proposed a `merchant` object and `{ merchant, store }` auth
responses. **Implemented final:** the domain model is **user + tenant +
role** (a user belongs to a tenant via membership; staff/multi-tenant later).
Auth responses are `{ user, tenant, role }` and do **not** embed `store` —
the frontend calls `GET /stores/me` after auth (404 → route to store
creation). `user`: `{ id, email, name, createdAt }` (no `emailVerified` —
verification not yet implemented, see below). `tenant`: `{ id, name }`.
`role`: `OWNER | ADMIN | STAFF` (stored; not yet enforced — Stage 2).

## Auth

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/auth/register` | `{ name, email, password, tenantName }` | `201 { user, tenant, role: "OWNER" }` + cookie | Creates user+tenant+membership atomically. Note `tenantName` (business name) is required — delta from Agent 1's `{ name, email, password }`. Duplicate email → generic 409. |
| `POST /api/v1/auth/login` | `{ email, password }` | `200 { user, tenant, role }` + cookie | Rotates session (previous session revoked). Unknown email / wrong password → identical 401 `Invalid email or password.` |
| `POST /api/v1/auth/logout` | — | `200 { ok: true }`, cookie cleared | Delta: 200 with body, not 204. Idempotent; session revoked server-side. |
| `GET /api/v1/auth/me` | — | `200 { user, tenant, role }` | 401 if no/expired/revoked session. Use on app load to restore auth state. |

Answers to Agent 1's auth open questions:

- **Email verification:** **not implemented in Stage 1** — no verification
  state, no `emailVerified` field, store creation is not gated on it.
  Planned Stage 2 (identity hardening); contract change will be proposed
  before implementation.
- **Password policy:** 10–128 characters (register). No composition rules.
  Login accepts 1–128 (policy checked at register only). Argon2id hashing.
- **Login rate limiting:** auth endpoints limited per IP, default
  **20 attempts / 15 minutes** (configurable server-side). Exceeded →
  `429 { error: { code: "RATE_LIMITED", message: "Too many attempts. Try again later.", details: null }, requestId }`.
  No account lockout in Stage 1 (rate limit only, avoids lockout-DoS).
- **Session lifetime/refresh:** **30-day absolute expiry** (configurable),
  no sliding renewal / idle timeout in Stage 1, no refresh token. Rotation
  happens on login; logout revokes immediately. Expired session → 401 on
  `/auth/me`; frontend redirects to login.

## Stores (authenticated; one store per tenant in Stage 1)

One store per merchant/tenant confirmed for this increment (unique
`tenant_id`); second create → 409.

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/stores` | `{ name, slug?, description?, status? }` | `201 { store }` | Slug auto-derived from name if omitted. Slug taken → 409. No `currency` input (INR implicit). |
| `GET /api/v1/stores/me` | — | `200 { store }` | 404 if tenant has no store yet. |
| `PATCH /api/v1/stores/me` | any of `{ name, slug, description (nullable), status }` | `200 { store }` | Empty body → 400. |

`store`: `{ id, tenantId, name, slug, description, status, createdAt, updatedAt }`.
Deltas from Agent 1's proposed shape: no `currency`, no `storefrontUrl`
(frontend composes the public path from `slug` until the platform domain /
subdomain scheme lands — Stage 2 dependency).

Answers to Agent 1's store open questions:

- **Slug rules:** 3–63 chars, lowercase letters/numbers separated by single
  hyphens (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), globally unique. Auto-derived from
  the store name when omitted (diacritics stripped, `-store` suffix if the
  result would be under 3 chars). **Reserved words: none enforced in
  Stage 1** — a reserved list (`admin`, `api`, `www`, …) must land before
  subdomain routing (Stage 2); flagged as a known gap, not silently assumed.
- **Slug change after creation:** allowed via `PATCH /stores/me` in Stage 1
  (uniqueness still enforced → 409). No redirect from the old slug; policy
  may tighten once public URLs are live — contract change process applies.
- **Store `status` values:** `DRAFT | PUBLISHED` (uppercase enums
  throughout the API). Default `DRAFT`. Only `PUBLISHED` stores are visible
  publicly.
- **Subdomain URL format:** not yet decided (needs platform domain);
  Stage 1 public access is by slug path under `/api/v1/public/stores/:slug`.

## Dashboard

No `/dashboard/summary` endpoint in Stage 1 — see "Proposed, not yet
implemented". Stage 1 dashboard data = `/auth/me` + `/stores/me` +
`/products` list (use `pagination.total` and the `status` filter for
published/draft counts; `pageSize=5` newest-first for recent products).
No invented metrics: every number comes from the API (agreed).

## Products (authenticated, own tenant only)

Routes are `/api/v1/products`, not Agent 1's proposed `/merchant/products`
(tenant comes from the session; no realm prefix needed). Publish/unpublish
mechanism: **`status` in PATCH** (Agent 1 offered either; no separate
publish endpoints).

| Method & path | Body / query | Success | Notes |
|---|---|---|---|
| `POST /api/v1/products` | `{ name, sku, pricePaise, description?, compareAtPricePaise?, status?, variants?: [{ name, sku, pricePaise, stock? }] }` | `201 { product }` | 404 if no store yet. Duplicate SKU (product or variant, per tenant) → 409. |
| `GET /api/v1/products` | `?page&pageSize&status=DRAFT\|PUBLISHED` | `200 { products, pagination }` | Newest first. No `search` yet. |
| `GET /api/v1/products/:id` | — | `200 { product }` | Other tenant's id → 404. |
| `PATCH /api/v1/products/:id` | any of `{ name, description (nullable), sku, pricePaise, compareAtPricePaise (nullable), status }` | `200 { product }` | Variants are create-only in Stage 1. |
| `DELETE /api/v1/products/:id` | — | `200 { ok: true }` | Delta: 200 with body, not 204. **Hard delete** (variants cascade) — Agent 2 decision, documented here as Agent 1 requested. |

`product`: `{ id, tenantId, storeId, name, description, sku, pricePaise,
compareAtPricePaise, status, variants: [{ id, name, sku, pricePaise, stock }],
createdAt, updatedAt }`.

Answers to Agent 1's product open questions:

- **Product input deltas:** `sku` is **required** (not optional);
  `pricePaise` replaces `priceAmount`+`currency`; no `imageUrl` (see below);
  `status` is `DRAFT | PUBLISHED` (uppercase), default `DRAFT`; stock lives
  on **variants** (`stock`, integer ≥ 0, default 0), there is no product-level
  `stockQuantity` in Stage 1.
- **Images:** no upload endpoint and no `imageUrl` field in Stage 1.
  Deferred to catalogue-depth stage (object storage + presigned URLs);
  frontend renders no product image / placeholder until then.
- **Product slug:** none — products are addressed by UUID `id` everywhere,
  including public detail. A per-store product slug for SEO URLs is a future
  contract proposal, not silently assumed.
- **SKU uniqueness scope:** per tenant, across products **and** variants.
- **Price bounds:** integer paise, 0 to `Number.MAX_SAFE_INTEGER`;
  `compareAtPricePaise` same bounds, nullable. Name 1–200 chars, SKU 1–64,
  description ≤ 5000 chars **plain text** (no markdown rendering contract;
  frontend must escape).
- **Stock required?** Only on variants, optional at create (defaults 0).

## Public storefront (unauthenticated, PUBLISHED only)

| Method & path | Success | Notes |
|---|---|---|
| `GET /api/v1/public/stores/:slug` | `200 { store }` (no `tenantId`) | Draft/unknown store → 404. |
| `GET /api/v1/public/stores/:slug/products?page&pageSize` | `200 { products, pagination }` | Published products of a published store only. No `search` yet. |
| `GET /api/v1/public/stores/:slug/products/:productId` | `200 { product }` | Draft product → 404. Addressed by product UUID, not slug. |

Delta from Agent 1's proposal: store and product list are separate calls
(not one combined payload). Public product fields exclude `tenantId`/`storeId`
(merchant-internal data excluded, as proposed); `sku` **is** exposed, and
variant `stock` is the **exact quantity** (contract decision for Stage 1:
frontend may display exact stock or derive in/out-of-stock; revisit if
merchants object).

## Health

`GET /health` → `200 { status: "ok", database: "ok" }` (includes DB check).

## Merchant journey mapping

Register → cookie set → `GET /stores/me` 404 → `POST /stores` →
`POST /products` → publish store+product (`status: "PUBLISHED"`) → public
endpoints serve storefront.

## Proposed, not yet implemented

Agent 1 proposals **not** in Stage 1, with Agent 2 disposition. Frontend must
not implement against these until they move into the agreed sections above.

| Proposal | Agent 2 disposition |
|---|---|
| `GET /stores/slug-availability?slug=` → `{ slug, available, reason? }` | **Accept, deferred.** Useful for the store-creation UX Agent 1 specified (debounced live check). Not implemented in Stage 1; until it lands, frontend relies on create/update 409. Note: availability checks leak slug existence by design (slugs are public), so no enumeration concern. Schedule with Stage 2 store work; reserved-word list should land with it. |
| `GET /dashboard/summary` → counts + recent products | **Defer.** Stage 1 composes from `/products` + `status` filter + `pagination.total` (Agent 1's stated alternative). Revisit when dashboard needs aggregates the list endpoints can't express (orders/revenue). |
| `search` query param on product lists | **Accept, deferred** to catalogue-depth stage (Postgres FTS + trigram per KB). |
| Product `imageUrl` / image upload | **Defer** to catalogue-depth stage (object storage, presigned upload, ordering/multiple images to be contracted then). |
| Product slug + public detail by slug | **Defer**; UUID addressing in Stage 1. Revisit with storefront SEO work. |
| Shared Zod schema package | **Defer** until monorepo layout agreed; rules documented above meanwhile. |
| `storefrontUrl` / subdomain format | **Blocked** on platform domain decision (Aarya). |
| Email verification gating store creation | **Deferred to Stage 2**; not required in Stage 1. |

## Agent 1 proposal (2026-12-23) — disposition record

Preserved so nothing is lost. **Adopted as proposed:** httpOnly cookie
session, no local-storage secrets; tenant/store ownership from session,
frontend never sends trusted IDs; public storefront published-only;
one error shape for all failures; status-code semantics (400/401/403/404/
409/429/500); offset pagination `page`/`pageSize`; integer minor units,
backend price source of truth; opaque IDs, ISO 8601 UTC; one store per
merchant this increment; `GET /stores/me` 404 when none; publish via
`status`; no invented dashboard metrics; public fields exclude
merchant-internal data. **Amended (final above):** error `fieldErrors` →
`details` issue tree + `requestId`; validation 422 → 400; pagination
`{items,…}` → `{products, pagination{…,totalPages}}`; `priceAmount`+`currency`
→ `pricePaise`, INR implicit; `merchant`/`{merchant, store}` →
`user`+`tenant`+`role`, store fetched separately; register gains required
`tenantName`; logout/delete 204 → `200 { ok: true }`; product routes
`/merchant/products` → `/products`; product `sku` required, stock on
variants only, no `imageUrl`/product slug; public detail by UUID;
combined store+products payload → separate calls. **Deferred:** slug
availability, dashboard summary, search, images, product slug, shared
schemas, storefront URL, email verification (table above).
