# Agent Progress

Shared progress document (parallel multi-agent development). Each agent
updates its own section; neither edits the other's.

## Agent 2 — Backend, Database & Infrastructure

- **Current task:** Stage 4 commerce complete locally on `backend-dev`
  (awaiting push/PR by Aarya's process); parallel mode — Agent 1 integrating
  concurrently, additions only.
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
  - Stage 4: customers, guest carts (hashed token, server price resolution
    retail/wholesale/min-qty/enquiry rules), checkout → orders with
    snapshots + per-tenant order numbers + idempotency, inventory
    reservations (atomic conditional decrement, 30-min expiry, sweep +
    lazy expiry), order state machine + RBAC, GST fields
    (`store.gstin`, `product.taxRateBps`, per-line round-half-up),
    token-based public order tracking. COD/MANUAL only; online payment,
    customer auth, Redis/BullMQ worker are later stages.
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
- **Files modified (Stage 4):** `prisma/schema.prisma`,
  `prisma/migrations/20261223210000_stage4_commerce/`, `prisma/seed.ts`,
  `src/modules/customers/routes.ts` + `src/modules/commerce/{routes,pricing}.ts`
  (new), `src/modules/stores/routes.ts` (gstin), `src/modules/products/routes.ts`
  (taxRateBps), `src/app.ts`, `tests/stage4-commerce.test.ts` (new),
  `tests/helpers.ts`, docs (api-contract, openapi v0.4.0/40 paths,
  database-design, testing-report, this file).
- **APIs created (Stage 4):** `POST/GET /customers`, `GET/PATCH/DELETE
  /customers/:id`, `POST /public/stores/:slug/carts`, `GET /public/carts`,
  `POST /public/carts/items`, `PATCH/DELETE /public/carts/items/:itemId`,
  `POST /checkout`, `GET /orders`, `GET /orders/:id`,
  `PATCH /orders/:id/status`, `POST /orders/expire-reservations`,
  `GET /public/stores/:slug/orders/:orderNumber?token=`.
- **Dependencies:** Agent 1 confirmation of Stage 3 + Stage 4 contract
  additions; cart/checkout/order UI against the documented price-resolution
  algorithm; CA confirmation of GST rates/invoicing before launch; payment
  provider decision for online payments stage.
- **Tests executed:** 66/66 passed, 10/10 files, real PostgreSQL 16.16,
  migrations from scratch, app as NOBYPASSRLS role; `tsc --noEmit` clean.
  See [testing-report.md](testing-report.md).
- **Next tasks (candidates, Aarya to prioritize):** Phase 5 hardening
  (online payments Razorpay + webhooks, Redis/BullMQ worker for expiry/mail,
  CI + Postgres 18 + mail provider), image upload/object storage.

## Agent 1 — Frontend UI/UX Product Lead

- **Status (per repo/issue #4, to be updated by Agent 1):** frontend docs
  merged in PR #2 (implementation plan, API contract proposal, ADRs, testing
  report); frontend integration against Stages 1–2 APIs pending per issue #4.
- Current task / completed work / files / dependencies / blockers / tests /
  next tasks: _Agent 1 to fill in._
