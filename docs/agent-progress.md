# Agent Progress

Shared progress document (parallel multi-agent development). Each agent
updates its own section; neither edits the other's.

## Agent 2 — Backend, Database & Infrastructure

- **Current task:** Stage 5 hardening complete locally on `backend-dev`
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
  locally (CI service container is first PG18 run), no image upload infra
  yet.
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

- **Completed work (Stage 5):** GitHub Actions CI (`.github/workflows/ci.yml`,
  Node 24 + Postgres 18 service, migrations from empty — **unverified until
  first Actions run**); Razorpay payments with merchant-own accounts
  (AES-256-GCM encrypted config, OWNER-only masked API, ONLINE checkout,
  raw-body HMAC webhook + idempotent inbox + amount validation, refunds;
  **live Razorpay untested**, fake adapter in tests); job abstraction with
  in-process scheduler (reservation expiry + token cleanup; BullMQ/Redis
  stub refuses to boot); SMTP mail transport via nodemailer. 81/81 tests.
- **APIs created (Stage 5):** `PUT/GET/DELETE /payments/config`,
  `POST /orders/:id/refund`,
  `POST /public/stores/:slug/orders/:orderNumber/payments`,
  `POST /webhooks/razorpay/:tenantSlug`; checkout `paymentMethod: "ONLINE"`
  + `payment` in response; order status `REFUNDED`. Frontend: never mark
  ONLINE orders paid from widget success — poll order/tracking status;
  webhook confirmation is the only truth. Full detail:
  [api-contract.md](api-contract.md) Payments section.
- **Dependencies (Stage 5):** Agent 1 confirmation of payments contract +
  checkout.js integration; merchant Razorpay test account for live
  verification; platform domain for webhook URL in production; Redis when
  BullMQ driver is implemented; SMTP credentials for real mail.

## Agent 1 — Frontend UI/UX Product Lead

- **Current task:** Stage 3 catalogue UI complete on `frontend-dev`
  (PR to `main` opened; see issue #4). PR #7 (Stages 1–2) merged at
  `e1604b6`. Backend Stage 4 (PR #8) and Stage 5 hardening (PR #9, merged during
  this increment) noticed on `main`, read for compatibility; Stage 4/5 UI
  not in this increment. Docs rebased onto Stage 5 `main` (Agent 1
  sections restored where the Stage 5 merge had reverted them).
- **Completed work:** Stages 1–2 single Next.js app at `apps/web`
  (auth/verify/reset/invite, store onboarding, dashboard, products, team,
  storefront), live-verified. Stage 3: categories tree CRUD + product
  assignment + storefront browsing/filter, variant CRUD + stock adjustment
  + inventory ledger, retail/wholesale pricing + MOQ + enquiry-only display,
  merchant + public search, image metadata management/display, dashboard
  categories count. No quantity tiers (not in contract), no faked upload.
- **Tests executed:** typecheck clean; unit 19/19; production build passes;
  intercepted journey 1/1; live journeys 2/2 against real backend
  (Stages 1–2: 19 step groups; Stage 3: 13 step groups incl. RBAC +
  tenant isolation). See `docs/testing-report.md`.
- **Dependencies:** Agent 2 confirmation of Stage 3 UI behaviour if any
  display choice is disputed (wholesale prices public, enquiry CTA);
  contract change if quantity tiers or enquiry submission are wanted;
  image upload/object storage + platform domain from backend/Aarya.
- **Blockers:** none for Stage 3. Known gaps: no image upload, no enquiry
  endpoint, Stage 4 UI pending prioritisation.
- **Next tasks (candidates, Aarya to prioritize):** Stage 4 commerce UI
  (customers, guest cart with `X-Cart-Token`, checkout, orders, public
  tracking) against the agreed Stage 4 contract.
