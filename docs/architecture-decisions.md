# Architecture Decisions — Stage 1

Decisions follow the Backend Engineering KB (Parts 2–3) and Sprint 1 roadmap.
Format: decision · why · consequence.

1. **Single-package modular monolith for stage 1** (`src/modules/{auth,tenants,stores,products,public}`,
   `src/lib`). The roadmap's pnpm monorepo (`apps/api`, `packages/*`) is deferred until
   the shared repo layout with Agent 1 is agreed; module boundaries here map 1:1 to
   future packages. No microservices.
2. **Express 5 + TypeScript strict** (incl. `noUncheckedIndexedAccess`,
   `exactOptionalPropertyTypes`). Zod 4 strict-object validation on every request —
   unknown fields (e.g. client-supplied `tenantId`) are rejected, not ignored.
3. **Prisma pinned ^7** (7.10.1) with `@prisma/adapter-pg` driver adapter and
   `prisma.config.ts`; migrations run via `DIRECT_URL` (migrator role), runtime via
   `DATABASE_URL` (restricted role). Prisma 8 was GA but unproven for this project
   (KB install-trap warning); revisit deliberately, not by `npm update`.
4. **Shared DB + `tenant_id` + RLS defence-in-depth.** App scoping on every query
   *and* fail-closed FORCE RLS with transaction-local `app.tenant_id`. Runtime role
   `NOBYPASSRLS`; migrator separate with BYPASSRLS for DDL only. Cross-tenant access
   returns 404 (anti-enumeration), never 403.
5. **Composite tenant-aware FKs** `(tenant_id, store_id)`, `(tenant_id, product_id)`
   so cross-tenant relationships are structurally impossible.
6. **Opaque server-side sessions**, not JWT: 32-byte random token, SHA-256 hash at
   rest, HttpOnly `SameSite=Lax` cookie (Secure in production), 30-day absolute
   expiry, rotation on login (linked via `rotated_from_id`), revocation on logout.
   Revocable immediately — required for merchant account security.
7. **Argon2id** (`argon2` package, native prebuilds worked) at OWASP minimums
   m=19 MiB, t=2, p=1. Dummy-hash verify on unknown email + identical generic
   errors prevent account enumeration (message and timing).
8. **Integer paise** (`BigInt` in DB, JSON number in API, safe-integer validated).
   No floats anywhere near money; server never trusts client totals (no totals in
   this slice).
9. **One store per tenant in stage 1** (unique `stores.tenant_id`, `/stores/me`
   addressing). Multi-store later = drop unique + address by id; contract change
   goes through the shared agreement process.
10. **Public realm = published-only**, enforced in app filters and again by RLS
    SELECT policies. Public responses omit `tenantId`/`storeId`.
11. **Error envelope** `{ error: { code, message, details }, requestId }` everywhere;
    internal errors never leak details. Request IDs accepted from `x-request-id`
    (sanitized) or generated, echoed in header + body.
12. **CORS allowlist by env + Origin check on mutations** as CSRF defence-in-depth
    alongside SameSite=Lax. Auth endpoints rate-limited per IP (configurable).
13. **Tests on real PostgreSQL only** (never SQLite): test DB recreated and migrated
    from scratch per run; RLS suite connects as the restricted runtime role to prove
    the database layer binds independently of app filtering.
14. **Hand-written OpenAPI** (`docs/openapi.yaml`) for stage 1; generation from Zod
    with CI drift check is the target once the shared repo/CI exists (KB Part 2).

## Known limitations (stage 1, deliberate)

- No email verification, password reset, staff invitations, or RBAC enforcement
  beyond role storage (all roles can do everything in their tenant today).
- No tenant switching (earliest membership wins), no multi-store.
- Variants are create-with-product only (no variant update/delete endpoints).
- No audit log, media uploads, categories, inventory movements, orders/payments.
- Session expiry is absolute (no idle timeout / sliding renewal).
- Rate limiting is in-memory per instance (Redis-backed when worker/Redis lands).
