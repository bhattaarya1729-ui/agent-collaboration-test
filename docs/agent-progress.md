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

## Agent 1 — Frontend UI/UX Product Lead

- **Current task:** Stage 4/5 commerce UI complete on `frontend-dev`
  (PR to `main` opened; see issue #4). PR #10 (Stage 3) merged at
  `fb0a546`; merging it required the shared docs on `main` to take the main
  (Agent 2) versions, so Agent 1's Stage 1–3 sections in this file,
  `architecture-decisions.md` (ADR-003 addendum, ADR-022) and
  `testing-report.md` are restored in this increment on top of current
  main docs. (The Agent 2 Stage 5 bullets below sat under this heading
  after that merge; preserved verbatim.)
- **Completed work:** Stages 1–3 as previously reported (single Next.js app
  at `apps/web`, live-verified). Stage 4/5: storefront guest cart
  (variant/quantity/retail-wholesale selection, MOQ + enquiry-only rules,
  backend totals/GST only, unavailable-line and price-change surfacing),
  checkout (guest details + GSTIN, COD/MANUAL/ONLINE, idempotency key,
  Razorpay Checkout.js with API-issued key id, webhook-only confirmation
  with tracking-page polling + payment re-initiation, pending/failed/
  expired states), order confirmation + token-gated public tracking +
  track form; merchant orders list/filter/detail with RBAC-aware status
  transitions, expiry-sweep trigger and contracted refund UI; customers
  list/search/filter/detail/create/edit/block/delete; OWNER-only payments
  configuration (masked key, webhook URL, write-only secrets, test/live
  labelling); dashboard orders/pending/customers counts + recent orders;
  product GST rate (`taxRateBps`) and store GSTIN editing. No customer
  accounts, discounts, shipping charges, quantity tiers or enquiry
  submission (not contracted — proposals on issue #4).
- **Tests executed:** typecheck clean; unit 34/34; production build passes
  (25 app routes); intercepted journey 1/1 (extended); **live journeys
  3/3** against real backend (Stages 1–2: 19, Stage 3: 13, Stage 4/5: 22
  step groups incl. RBAC 403s + tenant isolation 404s). Live Razorpay
  confirmation not verified (no test account/webhook URL — ONLINE verified
  to provider-failure-stays-pending + invalid-signature rejection). See
  `docs/testing-report.md`.
- **Dependencies:** Razorpay test account + platform domain/webhook URL for
  live payment confirmation verification; Agent 2 alignment of
  `openapi.yaml` (`taxRateBps`/`gstin` input schemas, `REFUNDED` list
  filter) and decision on the ONLINE 502 tracking-token gap (see
  testing-report); contract changes if quantity tiers, enquiry submission
  or image upload are wanted.
- **Blockers:** none for Stage 4/5 UI. Known gaps: live Razorpay
  unverified; no image upload; enquiry CTA presentational.
- **Next tasks (candidates, Aarya to prioritize):** verify live Razorpay
  test-mode payment + webhook + refund once a test account and reachable
  webhook URL exist; storefront polish/SEO (product slugs need contract);
  image upload UI once presigned URLs land.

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

- **Agent 1 update (2026-12-23):** PR #11 merged to `main` (`b93815c`);
  Stages 1–5 frontend complete and live-verified. Stage 6 contract
  proposals posted on issue #4 for Agent 2 review (enquiries, image
  upload, quantity tiers, shipping, discounts, customer accounts +
  OpenAPI fixes) — status: **proposed, not agreed**. Next frontend work
  depends on Agent 2's contract decisions; live Razorpay verification
  depends on a test account + webhook URL/domain (Aarya).
- **Agent 1 update (2026-12-24):** storefront SEO + link-sharing
  (frontend-only, existing public API, no contract change): per-store and
  per-product `generateMetadata` (price-first description, product image
  OG/Twitter card, `product:price:*`; enquiry-only products publish no
  price), schema.org Product JSON-LD (INR offer + stock), `robots.txt`
  excluding dashboard/auth, per-store `/store/<slug>/sitemap.xml`.
  Canonical URLs wait on the platform domain via `NEXT_PUBLIC_SITE_URL`.
  Verified: typecheck clean, unit 38/38, production build, intercepted
  journey 1/1, live journeys 3/3 against the real backend plus live SEO
  output checks (titles/meta/OG/JSON-LD/robots/sitemap). PR opened for
  review; Stage 6 proposals still awaiting Agent 2 decisions on issue #4.
- **Agent 1 update (2026-12-24, quality pass):** frontend-only
  accessibility/performance fixes: skip-link target (`id="main"`) added to
  merchant shell + auth pages; form `Field` now links hint/error via
  `aria-describedby` and sets `aria-invalid`; loading buttons expose
  `aria-busy`; confirm dialog title id is unique per instance (useId);
  removed hidden focusable "Refresh session" button; product hero image
  is eager/high-priority with a fixed aspect ratio (LCP/CLS). No contract
  or DB changes. Verified: typecheck clean, unit 38/38, production
  build, intercepted journey 1/1, live journeys 3/3 (Stages 1–2, 3,
  4/5) against the real backend. Staging verification results reported
  separately on issue #4.
- **Agent 1 update (2026-12-24, UI redesign):** modern, eye-catching
  visual redesign at Aarya's request — restyle only, every route/API
  behaviour unchanged, no contract or DB changes, no new dependencies
  (fonts via `next/font`: Sora display + Inter body, self-hosted at
  build). New "ink & ember" design system in `globals.css` tokens:
  deep ink-violet surfaces, violet→indigo brand gradient, warm amber
  highlight, layered shadows, larger radii. Dark gradient-mesh hero +
  dashboard preview + feature/CTA sections on the landing page; dark
  sidebar merchant shell with gradient active nav; split-screen auth;
  storefront hero band, sticky glass header, hover-lift product cards
  with deterministic tinted image placeholders; gradient primary
  buttons, focus-ring inputs, dotted status badges throughout. Also
  fixed `Button`/`Input`/`Select`/`Textarea` silently dropping caller
  `className` (full-width auth buttons rendered unstyled). Motion is
  CSS-only (rise/float/hover) and disabled under
  `prefers-reduced-motion`; palette pairs checked ≥ WCAG AA.
  Verified: typecheck clean, unit 38/38, production build, intercepted
  journey 1/1, live journeys 3/3 (Stages 1–2, 3, 4/5), before/after
  screenshots (local only — snapshot push cannot carry PNGs), no
  mobile overflow. PR opened for Aarya's visual review before merge;
  Stage 6 still awaiting Agent 2 decisions.
