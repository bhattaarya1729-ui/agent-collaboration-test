# API Contract — Stages 1–4 (AGREED, as implemented)

Status: **AGREED, 2026-12-23; Stage 2 identity hardening added 2026-12-23**
(email verification, password reset, RBAC enforcement, staff invitations,
slug availability + reserved words; Agent 1 to confirm additions through
the shared process). **Stage 3 catalogue depth added 2026-12-23** (categories,
variant full CRUD + inventory movements, retail/wholesale pricing, search,
product image metadata — additions only, no existing field/route changed;
Agent 1 to confirm). **Stage 4 commerce added 2026-12-23** (customers,
guest carts, checkout/orders, inventory reservations, GST fields, public
order tracking — additions only; Agent 1 to confirm). This document merges Agent 1's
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
| 403 | `FORBIDDEN` | Authenticated but not allowed: RBAC role lacks the capability (Stage 2), or disallowed Origin on mutations. Cross-tenant resources are still 404, never 403 |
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
creation). `user`: `{ id, email, name, emailVerified, createdAt }` (`emailVerified`
boolean, Stage 2). `tenant`: `{ id, name }`.
`role`: `OWNER | ADMIN | STAFF` (**enforced server-side since Stage 2** —
see RBAC matrix below).

## Auth

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/auth/register` | `{ name, email, password, tenantName }` | `201 { user, tenant, role: "OWNER" }` + cookie | Creates user+tenant+membership atomically. Note `tenantName` (business name) is required — delta from Agent 1's `{ name, email, password }`. Duplicate email → generic 409. |
| `POST /api/v1/auth/login` | `{ email, password }` | `200 { user, tenant, role }` + cookie | Rotates session (previous session revoked). Unknown email / wrong password → identical 401 `Invalid email or password.` |
| `POST /api/v1/auth/logout` | — | `200 { ok: true }`, cookie cleared | Delta: 200 with body, not 204. Idempotent; session revoked server-side. |
| `GET /api/v1/auth/me` | — | `200 { user, tenant, role }` | 401 if no/expired/revoked session. Use on app load to restore auth state. |
| `POST /api/v1/auth/verify-email` | `{ token }` | `200 { ok: true, emailVerified: true }` | Stage 2. Token from the emailed link (`{APP_BASE_URL}/verify-email?token=…`), 24h, single-use. Invalid/expired/used → generic 400. |
| `POST /api/v1/auth/resend-verification` | `{ email }` | `200 { ok: true, message }` | Stage 2. **Generic response** whether the account exists / is already verified (no enumeration); mail sent only if unverified. Supersedes previous verification tokens. Rate-limited. |
| `POST /api/v1/auth/forgot-password` | `{ email }` | `200 { ok: true, message }` | Stage 2. Generic response (no enumeration); reset mail sent only if account exists. Rate-limited. |
| `POST /api/v1/auth/reset-password` | `{ token, password }` | `200 { ok: true }` | Stage 2. Token from `{APP_BASE_URL}/reset-password?token=…`, 1h, single-use; password 10–128. **Revokes all existing sessions**; no auto-login (redirect to login). Invalid/expired/used → generic 400. |

Answers to Agent 1's auth open questions:

- **Email verification (Stage 2):** implemented. Register sends a
  verification email (24h single-use hashed token); `user.emailVerified`
  is exposed in every auth response. Verification does **not** gate store
  creation or any endpoint yet (frontend may show a banner + resend).
  Completing a password reset or accepting an invitation also marks the
  email verified (mailbox control proven). Mail delivery: backend has a
  mailer abstraction with a **dev-only console transport** (logs links,
  delivers nothing); a real provider must be configured before production
  — frontend link routes are `/verify-email`, `/reset-password`,
  `/invitations/accept` on `APP_BASE_URL`.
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

## RBAC permission matrix (Stage 2, enforced server-side)

Role comes from the session membership, never the client. Authenticated but
not allowed → **403 `FORBIDDEN`**. Cross-tenant resources remain **404**.

| Capability | OWNER | ADMIN | STAFF |
|---|---|---|---|
| Read store / products; slug-availability check | ✅ | ✅ | ✅ |
| Create / update products | ✅ | ✅ | ✅ |
| Delete products | ✅ | ✅ | ❌ 403 |
| Create store / update store settings | ✅ | ✅ | ❌ 403 |
| List invitations | ✅ | ✅ | ❌ 403 |
| Create / revoke invitations | ✅ | ❌ 403 | ❌ 403 |
| Read categories; create/update variants & images; adjust stock | ✅ | ✅ | ✅ |
| Create / update / delete categories | ✅ | ✅ | ❌ 403 |
| Delete variants / images | ✅ | ✅ | ❌ 403 |

Frontend should hide/disable actions the role cannot perform, but the
backend enforces regardless (frontend guards are UX only).

## Staff invitations (Stage 2)

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/invitations` | `{ email, role: "ADMIN" \| "STAFF" }` | `201 { invitation }` | OWNER only (else 403). Invitations never grant OWNER (`role:"OWNER"` → 400). Sends invite mail (7-day single-use token, link `{APP_BASE_URL}/invitations/accept?token=…`). |
| `GET /api/v1/invitations` | — | `200 { invitations: [...] }` | OWNER/ADMIN. Pending (unaccepted, unrevoked) invitations of own tenant, newest first; expired ones included with `status:"EXPIRED"`. |
| `DELETE /api/v1/invitations/:id` | — | `200 { ok: true }` | OWNER only. Revokes a pending invitation. Other tenant's id → 404. |
| `POST /api/v1/invitations/accept` | `{ token, name?, password? }` | `201 { user, tenant, role }` + session cookie | Unauthenticated, rate-limited. New email: `name`+`password` (10–128) required, account created. Existing account: name/password ignored, credentials unchanged. Tenant/role come from the invitation, never the client. Invalid/expired/revoked/used → generic 400. |

`invitation`: `{ id, email, role, status: PENDING|EXPIRED|ACCEPTED|REVOKED,
expiresAt, createdAt }` (list only returns PENDING/EXPIRED).
Duplicate handling: one pending invitation per (tenant, email) — a second
create while one is live → **409** (revoke to re-issue); an expired pending
invitation is auto-revoked on re-invite; inviting an existing member's
email → 409. Accepting marks the email verified. Note: a user in several
tenants still resolves to their earliest membership on `/auth/me` (tenant
switching is a later stage); the accept response returns the invited
tenant explicitly.

## Stores (authenticated; one store per tenant in Stage 1)

One store per merchant/tenant confirmed for this increment (unique
`tenant_id`); second create → 409.

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `GET /api/v1/stores/slug-availability?slug=` | — | `200 { slug, available, reason? }` | Stage 2 (Agent 1 proposal). Any authenticated role. `reason`: `invalid` \| `reserved` \| `taken` when unavailable; own current slug counts as available. Missing `slug` param → 400. Debounced live check as Agent 1 specified. |
| `POST /api/v1/stores` | `{ name, slug?, description?, status? }` | `201 { store }` | OWNER/ADMIN only (STAFF → 403). Slug auto-derived from name if omitted. Slug taken → 409; reserved slug → 400. No `currency` input (INR implicit). |
| `GET /api/v1/stores/me` | — | `200 { store }` | 404 if tenant has no store yet. |
| `PATCH /api/v1/stores/me` | any of `{ name, slug, description (nullable), status }` | `200 { store }` | OWNER/ADMIN only (STAFF → 403). Empty body → 400. Reserved slug → 400. |

`store`: `{ id, tenantId, name, slug, description, status, createdAt, updatedAt }`.
Deltas from Agent 1's proposed shape: no `currency`, no `storefrontUrl`
(frontend composes the public path from `slug` until the platform domain /
subdomain scheme lands — Stage 2 dependency).

Answers to Agent 1's store open questions:

- **Slug rules:** 3–63 chars, lowercase letters/numbers separated by single
  hyphens (`^[a-z0-9]+(?:-[a-z0-9]+)*$`), globally unique. Auto-derived from
  the store name when omitted (diacritics stripped, `-store` suffix if the
  result would be under 3 chars or would be a reserved word).
  **Reserved words (Stage 2, enforced on create/update + availability):**
  `www api admin app dashboard login register logout signup signin auth
  account settings support help blog about contact pricing terms privacy
  legal store stores shop cart checkout orders products public static
  assets cdn mail email platform root system internal health status docs
  developers merchant merchants seller sellers vendor vendors billing
  payments webhook webhooks oauth callback verify reset invite invitations
  onboarding home index test demo null undefined`.
  Explicit reserved slug → 400 `VALIDATION_ERROR`.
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

## Categories (Stage 3, authenticated, own tenant only)

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/categories` | `{ name, slug?, parentId?, sortOrder?, status? }` | `201 { category }` | OWNER/ADMIN. Slug auto-derived from name if omitted; duplicate slug per tenant → 409. `status` default `PUBLISHED`. |
| `GET /api/v1/categories` | — | `200 { categories }` | All roles. Ordered `sortOrder`, then name. Flat list; frontend builds the tree from `parentId`. |
| `GET /api/v1/categories/:id` | — | `200 { category }` | Other tenant's id → 404. |
| `PATCH /api/v1/categories/:id` | any of `{ name, slug, parentId (nullable), sortOrder, status }` | `200 { category }` | OWNER/ADMIN. |
| `DELETE /api/v1/categories/:id` | — | `200 { ok: true }` | OWNER/ADMIN. Products become uncategorized (`categoryId: null`); child categories become roots. |

`category`: `{ id, tenantId, name, slug, parentId, sortOrder, status,
createdAt, updatedAt }`. Slug rules same as store slug (3–63, lowercase,
single hyphens), unique **per tenant**. Nesting: **max depth 5** (root =
depth 1); parent cycles (including self-parent) → 400; parent from another
tenant → 404.

## Products (authenticated, own tenant only)

Routes are `/api/v1/products`, not Agent 1's proposed `/merchant/products`
(tenant comes from the session; no realm prefix needed). Publish/unpublish
mechanism: **`status` in PATCH** (Agent 1 offered either; no separate
publish endpoints).

| Method & path | Body / query | Success | Notes |
|---|---|---|---|
| `POST /api/v1/products` | `{ name, sku, pricePaise, description?, compareAtPricePaise?, status?, categoryId?, purchaseType?, wholesalePricePaise?, minOrderQty?, variants?: [{ name, sku, pricePaise, wholesalePricePaise?, stock? }] }` | `201 { product }` | 404 if no store yet or `categoryId` not in tenant. Duplicate SKU (product or variant, per tenant) → 409. |
| `GET /api/v1/products` | `?page&pageSize&status&search&categoryId&category=<slug>` | `200 { products, pagination }` | Newest first. `search` = case-insensitive substring over name + SKU (Stage 3). Unknown category slug → empty list. |
| `GET /api/v1/products/:id` | — | `200 { product }` | Other tenant's id → 404. |
| `PATCH /api/v1/products/:id` | any of `{ name, description (nullable), sku, pricePaise, compareAtPricePaise (nullable), status, categoryId (nullable), purchaseType, wholesalePricePaise (nullable), minOrderQty }` | `200 { product }` | Pricing rule validated against merged state (see below). |
| `DELETE /api/v1/products/:id` | — | `200 { ok: true }` | OWNER/ADMIN only (STAFF → 403). Delta: 200 with body, not 204. **Hard delete** (variants/images/movements cascade). |

`product`: `{ id, tenantId, storeId, name, description, sku, pricePaise,
compareAtPricePaise, status, categoryId, category: { id, name, slug } | null,
purchaseType, wholesalePricePaise, minOrderQty,
variants: [{ id, name, sku, pricePaise, wholesalePricePaise, stock }],
images: [{ id, url, altText, sortOrder }], createdAt, updatedAt }`.
Images ordered by `sortOrder` then creation. (Stage 3 additions are additive;
no Stage 1–2 field changed or removed.)

### Retail / wholesale pricing (Stage 3)

- `purchaseType`: `RETAIL | WHOLESALE | BOTH | ENQUIRY_ONLY`, **default
  `BOTH`** (existing products migrated to `BOTH`).
- `wholesalePricePaise`: nullable; null = no wholesale price set (frontend
  falls back to retail for `BOTH`, or hides wholesale pricing). Variant-level
  `wholesalePricePaise` overrides the product-level one for that variant.
- **Rule: wholesale ≤ retail** whenever both are set (product and variant
  independently), enforced on create and on the merged state after PATCH;
  violation → 400. Also DB CHECK constraints.
- `minOrderQty`: integer ≥ 1, default 1 (bulk/wholesale minimum).
- `ENQUIRY_ONLY`: price fields are still returned (merchant data), but the
  storefront must not present the product as directly purchasable — show
  enquiry CTA instead. The flag is the contract; fields are not stripped.

### Variants (Stage 3 full CRUD)

| Method & path | Body / query | Success | Notes |
|---|---|---|---|
| `POST /api/v1/products/:id/variants` | `{ name, sku, pricePaise, wholesalePricePaise?, stock? }` | `201 { variant }` | All roles. SKU unique per tenant across products + variants → 409. |
| `PATCH /api/v1/products/:id/variants/:variantId` | any of `{ name, sku, pricePaise, wholesalePricePaise (nullable), stock, stockReason? }` | `200 { variant }` | All roles. `stock` is the new absolute quantity (≥ 0). |
| `DELETE /api/v1/products/:id/variants/:variantId` | — | `200 { ok: true }` | OWNER/ADMIN. Movements cascade. |
| `GET /api/v1/products/:id/variants/:variantId/movements?page&pageSize` | — | `200 { movements, pagination }` | Newest first. `movement`: `{ id, variantId, delta, reason, createdById, createdAt }`. |

**Inventory ledger:** every stock change writes an append-only
`inventory_movements` row in the same transaction — variant creation
(`reason: "INITIAL"`, delta = initial stock, including 0) and any PATCH that
actually changes `stock` (delta = new − old; `stockReason` one of
`ADJUSTMENT` (default) | `RESTOCK` | `CORRECTION`; `INITIAL` also accepted).
No-op stock PATCH writes no movement. Stock can never go negative
(validation + DB CHECK).

### Product images (Stage 3 — metadata only)

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/products/:id/images` | `{ url, altText?, sortOrder? }` | `201 { image }` | All roles. `url` must be **https** (else 400), ≤ 2048 chars. |
| `PATCH /api/v1/products/:id/images/:imageId` | any of `{ url, altText (nullable), sortOrder }` | `200 { image }` | All roles. |
| `DELETE /api/v1/products/:id/images/:imageId` | — | `200 { ok: true }` | OWNER/ADMIN. |

This stage stores **metadata for merchant-supplied https URLs only**. There
is no binary upload endpoint and no object storage yet — that is a later
stage (presigned uploads); nothing here fakes uploads. Frontend renders
`images[0]` as primary, ordered by `sortOrder`.

Answers to Agent 1's product open questions:

- **Product input deltas:** `sku` is **required** (not optional);
  `pricePaise` replaces `priceAmount`+`currency`; `status` is
  `DRAFT | PUBLISHED` (uppercase), default `DRAFT`; stock lives on
  **variants** (`stock`, integer ≥ 0, default 0), there is no product-level
  `stockQuantity`.
- **Images:** metadata CRUD implemented Stage 3 (above); upload deferred.
- **Product slug:** none — products are addressed by UUID `id` everywhere,
  including public detail. A per-store product slug for SEO URLs is a future
  contract proposal, not silently assumed.
- **SKU uniqueness scope:** per tenant, across products **and** variants
  (enforced in-transaction with an advisory lock; Stage 3 fixed a gap where
  only per-table uniqueness was enforced).
- **Price bounds:** integer paise, 0 to `Number.MAX_SAFE_INTEGER`;
  `compareAtPricePaise`/`wholesalePricePaise` same bounds, nullable. Name
  1–200 chars, SKU 1–64, description ≤ 5000 chars **plain text** (no markdown
  rendering contract; frontend must escape).
- **Stock required?** Only on variants, optional at create (defaults 0).

## Public storefront (unauthenticated, PUBLISHED only)

| Method & path | Success | Notes |
|---|---|---|
| `GET /api/v1/public/stores/:slug` | `200 { store }` (no `tenantId`) | Draft/unknown store → 404. |
| `GET /api/v1/public/stores/:slug/categories` | `200 { categories }` | Stage 3. PUBLISHED categories only, `{ id, name, slug, parentId, sortOrder }`, ordered `sortOrder` then name. |
| `GET /api/v1/public/stores/:slug/products?page&pageSize&search&category=<slug>` | `200 { products, pagination }` | Published products of a published store only. `search` substring over name + SKU; `category` filters by category slug — unknown/DRAFT category slug → empty list. |
| `GET /api/v1/public/stores/:slug/products/:productId` | `200 { product }` | Draft product → 404. Addressed by product UUID, not slug. |

Delta from Agent 1's proposal: store and product list are separate calls
(not one combined payload). Public product fields exclude `tenantId`/`storeId`/
`categoryId` (merchant-internal; `category: { id, name, slug } | null` is
included instead); `sku` **is** exposed, variant `stock` is the **exact
quantity**, and Stage 3 pricing fields (`purchaseType`,
`wholesalePricePaise`, `minOrderQty`, variant `wholesalePricePaise`) and
`images` are included. For `ENQUIRY_ONLY` products the frontend must show an
enquiry CTA, not a buy price (see pricing section).

## Commerce (Stage 4)

Additions only — no Stage 1–3 route/field changed. Additive fields:
`store.gstin` (nullable, GSTIN format-validated, settable via store
create/PATCH) and `product.taxRateBps` (integer 0–10000, default 0; GST
rate in basis points, 1800 = 18%). Tax config is merchant-set and flexible;
**no legal rate is hardcoded — merchant/CA must confirm applicable rates,
place-of-supply and invoice rules before launch.** No customer
auth/passwords this stage (guest checkout by details). Online payment is a
later stage: `paymentMethod` is `COD | MANUAL` only.

### Customers (authenticated, own tenant only)

| Method & path | Body / query | Success | Notes |
|---|---|---|---|
| `POST /api/v1/customers` | `{ name, email?, phone?, gstin?, customerType?, status? }` | `201 { customer }` | All roles. Email lowercase-normalized, unique per tenant when present → duplicate 409. GSTIN format-validated → 400. `customerType` `RETAIL|WHOLESALE` default `RETAIL`; `status` `ACTIVE|BLOCKED` default `ACTIVE`. |
| `GET /api/v1/customers` | `?page&pageSize&status&customerType&search` | `200 { customers, pagination }` | Search = substring over name/email/phone. |
| `GET /api/v1/customers/:id` | — | `200 { customer }` | Other tenant → 404. |
| `PATCH /api/v1/customers/:id` | any customer field (nullable email/phone/gstin) | `200 { customer }` | All roles. |
| `DELETE /api/v1/customers/:id` | — | `200 { ok: true }` | OWNER/ADMIN (STAFF → 403). Orders keep snapshots; link nulls. |

### Guest cart (public, published store only)

Cart token: opaque `"<tenantId>.<secret>"`, returned **once** at creation,
stored hashed, sent as **`X-Cart-Token` header** on every cart/checkout
call. Cart expires after **7 days** (then 404). `customerType` is declared
at creation or taken from a linked `customerId` (must belong to the store's
tenant; BLOCKED → 403). Wholesale prices are already public in catalogue
payloads; merchant order confirmation is the B2B gate this stage.

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `POST /api/v1/public/stores/:slug/carts` | `{ customerType?, customerId? }` | `201 { cart, cartToken }` | Draft/unknown store → 404. Rate-limited. |
| `GET /api/v1/public/carts` | — (header token) | `200 { cart }` | Prices/totals re-resolved server-side on every read. |
| `POST /api/v1/public/carts/items` | `{ variantId, quantity }` | `201 { cart }` | Adds/merges line. Draft product / other store → 404. Pricing-rule violation → 400. Client-sent prices rejected (unknown field). |
| `PATCH /api/v1/public/carts/items/:itemId` | `{ quantity }` | `200 { cart }` | Absolute quantity ≥ 1. |
| `DELETE /api/v1/public/carts/items/:itemId` | — | `200 { cart }` | |

`cart`: `{ id, storeId, customerId, customerType, status, expiresAt,
items: [{ itemId, variantId, productId, productName, variantName, sku,
quantity, available, unitPricePaise, purchaseTypeApplied, taxRateBps,
lineSubtotalPaise, taxPaise, lineTotalPaise }], subtotalPaise, taxPaise,
totalPaise, createdAt }`. Lines whose product was unpublished or whose
pricing rule no longer holds return `available: false` with null prices,
excluded from totals; checkout rejects them with 400. Cart items reference
**variants** — products without variants cannot be carted.

**Price resolution algorithm (exact):** variant `pricePaise` is the retail
unit price. (1) `ENQUIRY_ONLY` → 400, never cartable. (2) `WHOLESALE`
product + `RETAIL` customer → 400. (3) `WHOLESALE` customer +
(`WHOLESALE`|`BOTH`) product + `quantity >= minOrderQty` → wholesale unit
price = variant `wholesalePricePaise` ?? min(product
`wholesalePricePaise`, variant retail) ?? variant retail;
`purchaseTypeApplied: "WHOLESALE"`. (4) `WHOLESALE` product below
`minOrderQty` → 400. (5) Otherwise → retail price, applied `RETAIL`
(includes `BOTH` below min qty and `RETAIL`-only products for wholesale
customers). **Tax per line:** `round-half-up(lineSubtotal × taxRateBps /
10000)` in integer paise; order/cart tax = sum of line taxes; total =
subtotal + tax.

### Checkout

`POST /api/v1/checkout` (header `X-Cart-Token`; optional
`Idempotency-Key` header ≤ 128 chars; rate-limited). Body:
`{ customer: { name, email?, phone?, gstin?, customerType? },
shippingAddress: { line1, line2?, city, state, pincode (6-digit Indian),
country? = "IN" }, paymentMethod: "COD" | "MANUAL" | "ONLINE" }`.
`customer.customerType`, if sent, must match the cart's (else 400).

- `201 { order, trackingToken }` — order `PENDING_PAYMENT`, per-tenant
  `orderNumber` `ORD-000001`…, line snapshots (product/variant name, SKU,
  unit price, applied purchase type, tax rate/amounts frozen at checkout;
  never rebuilt from the catalogue). Customer record linked (cart customer,
  else upsert by email, else created). Cart becomes `CONVERTED` (reuse →
  404). Empty cart → 400; insufficient stock → **409** with nothing
  reserved.
- **Inventory:** `stock` is available stock; checkout atomically decrements
  per line (conditional update — oversell impossible under concurrency)
  and creates reservations expiring in **30 minutes**
  (`order.reservationExpiresAt`), `RESERVATION` movements recorded.
- **Idempotency:** same `Idempotency-Key` + tenant returns the original
  order with `200` and `trackingToken: null` (token returned once only;
  only its hash is stored). Stock is deducted once.
- BLOCKED customer → 403.

### Orders (authenticated, own tenant only)

| Method & path | Body / query | Success | Notes |
|---|---|---|---|
| `GET /api/v1/orders` | `?page&pageSize&status` | `200 { orders, pagination }` | Newest first, items included. |
| `GET /api/v1/orders/:id` | — | `200 { order }` | Other tenant → 404. Lazy reservation expiry applied. |
| `PATCH /api/v1/orders/:id/status` | `{ status: CONFIRMED|SHIPPED|DELIVERED|CANCELLED }` | `200 { order }` | State machine below; invalid → **409 `INVALID_TRANSITION`**. |
| `POST /api/v1/orders/expire-reservations` | — | `200 { expired }` | OWNER/ADMIN. Merchant trigger for the expiry sweep (cron-ready job function exists server-side; BullMQ worker later). |

State machine: `PENDING_PAYMENT → CONFIRMED → SHIPPED → DELIVERED`;
`CANCELLED` from `PENDING_PAYMENT` (reservation released, stock back) or
`CONFIRMED` (restock). Confirm consumes reservations (`SALE` movements,
delta 0 — stock was deducted at checkout). **Reservation expiry
auto-cancels** a still-`PENDING_PAYMENT` order and releases stock (sweep
endpoint, lazy on read/transition/tracking). RBAC: STAFF read + confirm +
ship; OWNER/ADMIN additionally deliver + cancel + expiry sweep (STAFF →
403). `order`: `{ id, tenantId, storeId, customerId, orderNumber, status,
paymentMethod, customer: { name, email, phone, gstin }, shippingAddress,
items: [snapshot lines], subtotalPaise, taxPaise, totalPaise,
reservationExpiresAt, confirmedAt, shippedAt, deliveredAt, cancelledAt,
createdAt, updatedAt }`.

### Public order tracking

`GET /api/v1/public/stores/:slug/orders/:orderNumber?token=<trackingToken>`
→ `200 { order }` (status, items snapshot, totals, store name/slug,
timestamps; no tenant/customer internals). Token-based (unguessable, hashed
at rest) instead of email lookup to prevent enumeration: wrong/missing
token → 404/400, order existence is never revealed without the token.


## Payments (Stage 5 — Razorpay, merchant-own accounts)

**Stage 5 added 2026-12-23** (Agent 1 to confirm). Each merchant connects
their **own** Razorpay account; the platform never holds merchant funds.
Secrets are AES-256-GCM encrypted at rest and **never returned** by any
API. Order confirmation for ONLINE orders happens **only** via the signed
webhook — there is no browser-redirect/callback endpoint, and the frontend
must not mark an order paid from checkout-widget success alone (poll
tracking/order status instead).

| Method & path | Body | Success | Notes |
|---|---|---|---|
| `PUT /api/v1/payments/config` | `{ provider: "RAZORPAY", keyId, keySecret, webhookSecret }` | `200 { config }` | **OWNER only** (ADMIN/STAFF 403). Upsert. |
| `GET /api/v1/payments/config` | — | `200 { config }` | OWNER only. `config`: `{ configured: false }` or `{ configured: true, provider, keyIdMasked: "••••5678", webhookPath, updatedAt }`. |
| `DELETE /api/v1/payments/config` | — | `200 { ok: true }` | OWNER only. |
| `POST /api/v1/orders/:id/refund` | `{ amountPaise?, reason? }` | `201 { refund }` | OWNER/ADMIN. Default = full remaining. Over-refund → 400; no captured payment → 409; cross-tenant → 404. |
| `POST /api/v1/public/stores/:slug/orders/:orderNumber/payments` | `{ token }` (tracking token) | `201 { payment }` | Guest re-initiation after a failed payment. Wrong token → 404. |
| `POST /api/v1/webhooks/razorpay/:tenantSlug` | raw Razorpay event JSON | `200 { received, duplicate, note }` | Server-to-server. Merchant sets this URL + webhook secret in their Razorpay dashboard. |

- **Checkout `paymentMethod: "ONLINE"`:** store must have gateway config
  (else **409 `PAYMENT_NOT_CONFIGURED`**, no order created). Response adds
  `payment: { id, status: "CREATED", provider, providerOrderId,
  amountPaise, currency: "INR", keyId }` — `keyId` is the merchant's
  public key id for Razorpay Checkout.js. Provider failure → **502
  `PAYMENT_PROVIDER_ERROR`** (order exists `PENDING_PAYMENT`, payment
  `FAILED`, guest may re-initiate until reservation expiry).
- **Webhook:** raw-body HMAC-SHA256 (`X-Razorpay-Signature`) verified
  against the merchant's webhook secret; invalid → **400
  `INVALID_SIGNATURE`**, payload not stored. Idempotent inbox keyed by
  `X-Razorpay-Event-Id` (redelivery → `duplicate: true`, no reprocessing).
  `payment.captured`/`order.paid`: amount + currency must equal the
  server-side order total exactly — mismatch is **flagged**
  (`AMOUNT_MISMATCH`) and the order is **not** confirmed. Match → payment
  `CAPTURED`, order `CONFIRMED`, reservations consumed.
  `payment.failed` → payment `FAILED`, order stays `PENDING_PAYMENT`.
  `refund.processed` → refund/payment/order refund state updated
  (full refund → order `REFUNDED`, new terminal status).
- **Refund:** `refund`: `{ id, orderId, paymentId, providerRefundId,
  amountPaise, status: PENDING|PROCESSED|FAILED, reason, createdAt }`.
  Provider `pending` refunds settle via webhook.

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
| ~~`GET /stores/slug-availability?slug=`~~ | **Implemented Stage 2** (see Stores) with the reserved-word list. Availability leaks slug existence by design (slugs are public), no enumeration concern. |
| `GET /dashboard/summary` → counts + recent products | **Defer.** Stage 1 composes from `/products` + `status` filter + `pagination.total` (Agent 1's stated alternative). Revisit when dashboard needs aggregates the list endpoints can't express (orders/revenue). |
| ~~`search` query param on product lists~~ | **Implemented Stage 3**: substring ILIKE over name + SKU, pg_trgm GIN indexes. FTS ranking still future work. |
| Product `imageUrl` / image upload | **Metadata implemented Stage 3** (multiple images, ordering, https URLs). Binary upload / object storage / presigned URLs still **deferred** to a later stage. |
| Product slug + public detail by slug | **Defer**; UUID addressing in Stage 1. Revisit with storefront SEO work. |
| Shared Zod schema package | **Defer** until monorepo layout agreed; rules documented above meanwhile. |
| `storefrontUrl` / subdomain format | **Blocked** on platform domain decision (Aarya). |
| Email verification gating store creation | Verification implemented Stage 2; **gating still deferred** (banner + resend UX only) until Agent 1/Aarya decide to enforce. |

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
schemas, storefront URL (table above). **Stage 2 (2026-12-23):** email
verification + password reset + RBAC enforcement + staff invitations +
slug availability/reserved words implemented per the sections above;
Agent 1 to confirm.
