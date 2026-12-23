# Database Design — Stages 1–3

PostgreSQL (16 verified locally; 18 in Docker/production), Prisma 7.10.1 schema in
`prisma/schema.prisma`, migrations `20261223000000_init/` (Stage 1) and
`20261223170000_stage2_identity/` (Stage 2: email verification, password
reset, invitations, slug function). RLS + checks + grants hand-written in
migration SQL.

## Entities

| Table | Key fields | Notes |
|---|---|---|
| `users` | `id` UUID PK, `email` unique (lowercase-normalized), `name`, `password_hash` (Argon2id), `email_verified_at` nullable (Stage 2) | Identity realm, no RLS |
| `tenants` | `id` UUID PK, `name` | RLS: visible only in own tenant context |
| `tenant_memberships` | `tenant_id`, `user_id`, `role` enum `OWNER/ADMIN/STAFF`, unique `(tenant_id, user_id)`, index `user_id` | RLS + own-user SELECT (session→tenant resolution) |
| `stores` | `tenant_id` **unique** (one store/tenant, stage 1), `name`, `slug` globally unique + indexed, `description`, `status` `DRAFT/PUBLISHED`, unique `(tenant_id, id)` | RLS + published SELECT |
| `products` | `tenant_id`, `store_id`, `name`, `sku`, `price_paise` BIGINT, `compare_at_price_paise` BIGINT null, `status`, `category_id` null (Stage 3), `purchase_type` enum default `BOTH`, `wholesale_price_paise` BIGINT null, `min_order_qty` INT default 1, unique `(tenant_id, sku)`, unique `(tenant_id, id)` | Composite FKs to stores + categories; CHECK wholesale ≤ retail, min_order_qty ≥ 1; pg_trgm GIN indexes on name/sku |
| `product_variants` | `tenant_id`, `product_id`, `name`, `sku`, `price_paise` BIGINT, `wholesale_price_paise` BIGINT null (Stage 3), `stock` INT, unique `(tenant_id, sku)`, unique `(tenant_id, id)` | Composite FK to products; CHECK stock ≥ 0, wholesale ≤ retail |
| `categories` (Stage 3) | `tenant_id`, `name`, `slug`, `parent_id` null, `sort_order`, `status` `DRAFT/PUBLISHED` default PUBLISHED, unique `(tenant_id, slug)`, unique `(tenant_id, id)` | Composite self-FK `(tenant_id, parent_id)` ON DELETE SET NULL (`parent_id`); app rejects cycles, max depth 5; RLS + published-of-published-store SELECT |
| `product_images` (Stage 3) | `tenant_id`, `product_id`, `url` (https, app-validated), `alt_text` null, `sort_order` | Metadata only — no binary upload/object storage yet; composite FK to products; RLS + published-product SELECT |
| `inventory_movements` (Stage 3) | `tenant_id`, `variant_id`, `delta` INT (signed), `reason` enum `INITIAL/ADJUSTMENT/RESTOCK/CORRECTION`, `created_by_id` FK SET NULL | Append-only ledger, written in same tx as every stock change; composite FK to variants; RLS tenant-only (no public policy) |
| `sessions` | `user_id`, `token_hash` unique (SHA-256 hex), `expires_at`, `revoked_at`, `rotated_from_id` self-FK | Identity realm, no RLS |
| `auth_tokens` (Stage 2) | `user_id`, `purpose` enum `EMAIL_VERIFICATION`/`PASSWORD_RESET`, `token_hash` unique, `expires_at` (24h/1h), `used_at` (consume or supersede) | Identity realm, no RLS; single-use hashed tokens |
| `invitations` (Stage 2) | `tenant_id`, `email` lowercase, `role` enum (CHECK `<> 'OWNER'`), `token_hash` unique, `expires_at` (7d), `accepted_at`, `revoked_at`, `invited_by_user_id` FK SET NULL, partial unique `(tenant_id, email)` WHERE pending | Tenant-owned, RLS fail-closed; token is `<tenantId>.<secret>` so accept sets RLS context from the server-issued token |

All tables: UUID PKs, `created_at`/`updated_at` (sessions: `created_at` only).
Money is integer paise with `CHECK >= 0`; `stock >= 0` checked too.
Cascades: tenant delete cascades memberships/store/products/variants;
product delete cascades variants/images/movements; category delete SET NULLs
`products.category_id` and child `categories.parent_id` only (column-list
SET NULL, PG15+ — plain SET NULL on a composite FK would also null
`tenant_id`); user delete cascades memberships/sessions.

**SKU uniqueness across products + variants** (per tenant) cannot be a single
unique index; it is enforced in-transaction by checking both tables under a
`pg_advisory_xact_lock(hashtext(tenant_id || ':' || sku))`, closing the
concurrent-insert race. Per-table unique indexes remain as backstop.
(Stage 3 found and fixed a gap: previously only per-table uniqueness held.)

**Search:** substring `ILIKE` over product name + SKU, accelerated by
`pg_trgm` GIN indexes (extension verified available, 1.6, in test DB;
migration `CREATE EXTENSION IF NOT EXISTS pg_trgm`). If a managed provider
forbids extension creation, search still works unindexed.

**Composite tenant-aware FKs** make cross-tenant relationships structurally
impossible: a product cannot reference another tenant's store even if app code
had a bug, because `(tenant_id, store_id)` must match a store row with the same
`tenant_id`.

## Row-Level Security

Enabled **and forced** on `tenants`, `tenant_memberships`, `stores`, `products`,
`product_variants`, `invitations` (Stage 2; no public SELECT policy — the
accept flow derives tenant context from the hash-verified invitation token). Fail-closed policies keyed on transaction-local settings:

```sql
NULLIF(current_setting('app.tenant_id', true), '')::uuid
```

- Writes (INSERT/UPDATE/DELETE): tenant context must match the row's `tenant_id`.
- SELECT: own tenant, **plus** published storefront rows (published store;
  published product of a published store; their variants) — public by definition,
  still re-filtered in app code. Memberships also selectable by
  `app.user_id` context so a session can resolve its tenant.
- `users`/`sessions`/`auth_tokens`: no RLS by design (identity realm; access
  is by exact email/token-hash lookup, then scoped by authenticated user id).
- `store_slug_taken(text)` (Stage 2): `SECURITY DEFINER` function owned by
  the migrator, `EXECUTE` granted to `saas_app`, `PUBLIC` revoked. Answers
  only slug existence (public identifier) across all stores incl. other
  tenants' drafts, which the stores SELECT policy would otherwise hide
  from slug-availability checks.

App code sets context inside `withTenantTx` / `withContextTx`
(`src/lib/db.ts`) via `set_config('app.tenant_id', $1, true)` — transaction-local,
so pooled connections cannot leak context between requests. App-level tenant
filtering is applied on every query regardless; RLS is the second layer.

## Roles (infrastructure/db-roles.sql)

| Role | Attributes | Used by |
|---|---|---|
| `saas_migrator` | LOGIN, **BYPASSRLS**, owns schema | Prisma migrations only (`DIRECT_URL`). Never app traffic. |
| `saas_app` | LOGIN, **NOBYPASSRLS**, DML grants only | Application runtime (`DATABASE_URL`). RLS always binds it. |

⚠️ If the app ever connects as table owner/superuser, RLS stops protecting
(FORCE binds the owner, but superusers and BYPASSRLS roles ignore policies).
Production must keep the split above; the migration grants `saas_app` DML +
schema USAGE if the role exists, and is a no-op for grants on single-role dev DBs
with that caveat.

## Migrations & seed

```bash
npm run prisma:migrate   # prisma migrate deploy via DIRECT_URL
npm run prisma:seed      # idempotent demo tenant/store/products (labelled demo)
```

Future schema changes: edit `schema.prisma`, generate migration SQL with
`prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script`,
review by hand (especially RLS for any new tenant-owned table — a new table
without policies is a release blocker), commit, deploy.

## Stage 4 commerce tables (2026-12-23)

Migration `20261223210000_stage4_commerce`. All tenant-owned, composite
tenant-aware FKs, fail-closed RLS with **no public SELECT policy** — guest
cart/checkout/tracking resolve the tenant server-side (store slug or
`"<tenantId>.<secret>"` token prefix) and run inside `withTenantTx`.

| Table | Notes |
|---|---|
| `customers` | Merchant record, no auth. Email unique per tenant when present (multiple NULLs allowed). `customer_type` RETAIL/WHOLESALE, `status` ACTIVE/BLOCKED, GSTIN format-checked in app. |
| `carts` / `cart_items` | Guest cart, token hash unique, 7-day expiry, status ACTIVE/CONVERTED/EXPIRED. Items reference variants; unique (cart, variant); quantity ≥ 1 CHECK. |
| `order_counters` | Per-tenant sequence for `ORD-000001`…, incremented atomically in the checkout transaction (upsert … RETURNING). |
| `orders` | Status/payment enums, customer + address snapshots (JSONB address), paise totals with CHECK `total = subtotal + tax`, tracking-token hash unique, unique (tenant, order_number), unique (tenant, idempotency_key). |
| `order_items` | Frozen snapshots (name/SKU/unit price/applied purchase type/tax). Product/variant FKs `ON DELETE SET NULL (col)` so snapshots survive catalogue deletion. CHECK line total = subtotal + tax. |
| `inventory_reservations` | ACTIVE/CONSUMED/RELEASED/EXPIRED, 30-min expiry. `product_variants.stock` is **available** stock: checkout conditional-decrements it, confirm consumes, cancel/expiry releases. Movement reasons extended: `RESERVATION` (−qty), `SALE` (0, conversion audit), `RESERVATION_RELEASE`/`RESTOCK` (+qty). |

GST: `stores.gstin` + `products.tax_rate_bps` (0–10000, default 0,
merchant-configured; per-line round-half-up). No hardcoded legal rates —
CA confirmation required before launch (rates, place of supply, invoicing).

`expired_reservation_orders()` SECURITY DEFINER function returns only
(tenant_id, order_id) pairs with expired ACTIVE reservations so the
cron-ready sweep (`releaseExpiredReservations()`) can process each order
inside its own tenant transaction under RLS. PUBLIC revoked; EXECUTE to
`saas_app` only. BullMQ worker scheduling is a later stage (no Redis yet).

## Stage 5 payment tables (2026-12-23)

Migration `20261223230000_stage5_payments`. `PaymentMethod` gains `ONLINE`;
`OrderStatus` gains terminal `REFUNDED`. All tables tenant-owned,
composite tenant-aware FKs, fail-closed RLS, no public SELECT.

| Table | Notes |
|---|---|
| `merchant_payment_configs` | One per tenant. `key_id` plaintext (public identifier); `key_secret_encrypted` / `webhook_secret_encrypted` AES-256-GCM envelope `v1:iv:tag:ciphertext`, master key `PAYMENT_ENCRYPTION_KEY` (base64 32 bytes, boot-validated). Secrets never selected into API responses. |
| `payments` | Provider order/payment ids unique, `amount_paise > 0` + `currency = 'INR'` CHECKs, status CREATED/CAPTURED/FAILED/PARTIALLY_REFUNDED/REFUNDED, `failure_reason` (e.g. `AMOUNT_MISMATCH`, `PAYMENT_FAILED`). |
| `refunds` | Provider refund id unique, amount > 0 CHECK, PENDING/PROCESSED/FAILED. Remaining-refundable computed from PENDING+PROCESSED sum inside the refund transaction. |
| `payment_webhook_events` | Idempotent inbox: unique (tenant, provider, provider_event_id); raw payload JSONB stored **only after** signature verification; status RECEIVED/PROCESSED/IGNORED/FLAGGED + processing note. |
