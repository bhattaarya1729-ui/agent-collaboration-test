# Database Design — Stages 1–2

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
| `products` | `tenant_id`, `store_id`, `name`, `sku`, `price_paise` BIGINT, `compare_at_price_paise` BIGINT null, `status`, unique `(tenant_id, sku)`, unique `(tenant_id, id)`, index `(tenant_id, status)` | Composite FK `(tenant_id, store_id) → stores(tenant_id, id)` |
| `product_variants` | `tenant_id`, `product_id`, `name`, `sku`, `price_paise` BIGINT, `stock` INT, unique `(tenant_id, sku)` | Composite FK `(tenant_id, product_id) → products(tenant_id, id)` |
| `sessions` | `user_id`, `token_hash` unique (SHA-256 hex), `expires_at`, `revoked_at`, `rotated_from_id` self-FK | Identity realm, no RLS |
| `auth_tokens` (Stage 2) | `user_id`, `purpose` enum `EMAIL_VERIFICATION`/`PASSWORD_RESET`, `token_hash` unique, `expires_at` (24h/1h), `used_at` (consume or supersede) | Identity realm, no RLS; single-use hashed tokens |
| `invitations` (Stage 2) | `tenant_id`, `email` lowercase, `role` enum (CHECK `<> 'OWNER'`), `token_hash` unique, `expires_at` (7d), `accepted_at`, `revoked_at`, `invited_by_user_id` FK SET NULL, partial unique `(tenant_id, email)` WHERE pending | Tenant-owned, RLS fail-closed; token is `<tenantId>.<secret>` so accept sets RLS context from the server-issued token |

All tables: UUID PKs, `created_at`/`updated_at` (sessions: `created_at` only).
Money is integer paise with `CHECK >= 0`; `stock >= 0` checked too.
Cascades: tenant delete cascades memberships/store/products/variants; product
delete cascades variants; user delete cascades memberships/sessions.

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
