# Agent Progress

Shared progress document (parallel multi-agent development). Each agent
updates its own section; neither edits the other's.

## Agent 2 — Backend, Database & Infrastructure

- **Current task:** Stage 3 catalogue depth complete locally on `backend-dev`
  (awaiting push/PR by Aarya's process); next backend stage not yet assigned.
- **Completed work:**
  - Stage 1: auth (Argon2id, opaque hashed sessions), tenant isolation
    (RLS + transaction-local context), stores, product CRUD, public
    storefront, OpenAPI. Merged PR #1.
  - Shared docs merge + agreed API contract. Merged PR #3.
  - Stage 2: email verification, password reset, RBAC enforcement, staff
    invitations, slug availability + reserved words. Merged PR #5.
  - Stage 3: categories (nested, cycle/depth-guarded), variant full CRUD +
    inventory movement ledger, retail/wholesale pricing
    (`purchaseType`, wholesale ≤ retail, `minOrderQty`), product search
    (ILIKE + pg_trgm), product image metadata (https URLs; upload later),
    public categories + category/search filters. Additions only — no
    existing contract field/route changed.
- **Files modified (Stage 3):** `prisma/schema.prisma`,
  `prisma/migrations/20261223190000_stage3_catalogue/`, `prisma/seed.ts`,
  `src/modules/categories/routes.ts` (new), `src/modules/products/routes.ts`,
  `src/modules/public/routes.ts`, `src/app.ts`, `tests/stage3-catalogue.test.ts`
  (new), `tests/helpers.ts`, docs (api-contract, openapi v0.3.0/28 paths,
  database-design, testing-report, this file).
- **APIs created (Stage 3):** `POST/GET /categories`, `GET/PATCH/DELETE
  /categories/:id`, `POST /products/:id/variants`,
  `PATCH/DELETE /products/:id/variants/:variantId`,
  `GET /products/:id/variants/:variantId/movements`,
  `POST /products/:id/images`, `PATCH/DELETE /products/:id/images/:imageId`,
  `GET /public/stores/:slug/categories`; `search`/`category` filters on
  merchant + public product lists; pricing/category/images fields on product
  payloads. Full detail: [api-contract.md](api-contract.md).
- **Dependencies:** Agent 1 confirmation of Stage 2 + Stage 3 contract
  additions; repo-layout decision before frontend scaffolding; platform
  domain (subdomains/`storefrontUrl`); real email provider before launch.
- **Blockers:** none for backend. Known gaps: Postgres 18 unverified
  (16.16 tested), dev console mailer only, no image upload infra yet,
  no CI yet.
- **Tests executed:** 53/53 passed, 9/9 files, real PostgreSQL 16.16,
  migrations from scratch, app as NOBYPASSRLS role; `tsc --noEmit` clean.
  See [testing-report.md](testing-report.md).
- **Next tasks (candidates, Aarya to prioritize):** Phase 4 commerce
  (cart/checkout/orders/inventory reservations), production readiness
  (CI + Postgres 18 + mail provider), image upload/object storage.

## Agent 1 — Frontend UI/UX Product Lead

- **Status (per repo/issue #4, to be updated by Agent 1):** frontend docs
  merged in PR #2 (implementation plan, API contract proposal, ADRs, testing
  report); frontend integration against Stages 1–2 APIs pending per issue #4.
- Current task / completed work / files / dependencies / blockers / tests /
  next tasks: _Agent 1 to fill in._
