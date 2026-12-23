# Implementation Plan — Backend

Owner: Agent 2. Shared docs ownership: Agent 2 maintains `api-contract.md`,
`database-design.md`, `architecture-decisions.md`, `testing-report.md` and this
file; Agent 1 reviews contract changes before they land (shared agreement §4).

## Stage 1 — Merchant journey slice ✅ (this delivery)

Feature: merchant can register, log in, create a store, manage products, and the
public can browse the published storefront.

- [x] Repo inspection (GitHub repo empty; built locally on `backend-dev`, not pushed)
- [x] Architecture plan, DB schema proposal, API contract, auth + isolation strategy (docs/)
- [x] Express 5 + TS strict + Zod + error envelope + request IDs + helmet + CORS allowlist
- [x] PostgreSQL + Prisma 7 schema, migration with RLS, roles script, demo seed
- [x] Auth: register (atomic user+tenant+OWNER), login (rotation), logout (revocation),
      `/auth/me`, Argon2id, opaque hashed sessions, rate limiting, no enumeration
- [x] Stores: create / get own / update own (one per tenant)
- [x] Products: CRUD + variants, pagination, status filter, integer paise
- [x] Public: published store/products/detail only
- [x] OpenAPI + API contract for Agent 1
- [x] Tests: 24 integration tests on real PostgreSQL incl. RLS-as-runtime-role suite
- [ ] Push `backend-dev` + open PR to `main` (awaiting go-ahead; local-only per instruction)
- [ ] Frontend integration test with Agent 1 against real API (definition of done)

## Stage 2 — Identity & tenancy hardening (next)

Email verification, password reset, staff invitations, RBAC permission enforcement
(OWNER/ADMIN/STAFF), tenant switching, audit log skeleton, session idle timeout,
subdomain allocation + hostname tenant resolution (needs platform domain).

## Stage 3 — Catalogue depth

Categories/collections, media uploads (object storage + presigned URLs), variant
update/delete, inventory stock + movements, retail/wholesale pricing model
(price breaks, MOQ, customer groups) per KB Part 4.

## Stage 4 — Commerce

Customers, carts, checkout with server-side totals, orders with snapshots,
idempotency keys, transactional outbox, Razorpay adapter + webhook verification,
refunds, shipping. (Never trust client prices/totals; never trust redirects.)

## Stage 5 — SaaS operations

Plans/subscriptions/entitlements, trial→paid, platform admin, analytics,
notifications (email/WhatsApp), Redis/BullMQ worker, CI/CD, production deployment
(VPS + managed Postgres/Redis + Nginx + wildcard TLS), backups/restore drills.

Roadmap context: `~/workspace/ecommerce-saas/backend-roadmap-sprint1.md`
(coding MVP 15–19 weeks; Phase 0 validation/legal recommendation still open).
