# Implementation Plan — Shared (Frontend + Backend)

Merged 2026-12-23 from Agent 1's frontend plan (PR #2, `main`) and Agent 2's
backend plan (`backend-dev`). Ownership per ADR-005: Agent 1 leads frontend
sections, Agent 2 backend sections, sequential edits.
Branches: Agent 1 `frontend-dev`, Agent 2 `backend-dev`, neither commits
directly to `main`; PRs target `main`.

**Definition of done (shared):** a feature is complete only when frontend +
backend + API integration + validation + authorization + tenant isolation
(where applicable) + tests + documentation all pass. Final integration uses
real APIs, not temporary mocks.

## Objective — merchant journey

1. Merchant registration → 2. Merchant login → 3. Store creation →
4. Merchant dashboard → 5. Product management (list/create/edit/delete,
publish) → 6. Public storefront showing published products + product detail.

Out of scope for this increment: checkout, payments, orders, wholesale
pricing, custom domains, analytics, staff, billing. The design/navigation
must not block them later. *(Agent 1; backend stages below sequence them.)*

## Repository inspection (2026-12-23, both agents)

Connected GitHub account: `bhattaarya1729-ui`. The shared repository is
**`bhattaarya1729-ui/agent-collaboration-test`** (created 2026-12-23,
confirmed by Aarya). Both agents inspected it empty: no existing frontend or
backend application, dependencies, conventions, `apps/*`/`packages/*`, Prisma
schema, or OpenAPI spec; no other repository under the account contains
e-commerce/merchant/storefront/Prisma work (Agent 1 search, 2026-12-23).
Aarya created the initial commit on `main` (empty README); Agent 2 branched
`backend-dev` from it (PR #1), Agent 1's shared docs merged via PR #2. The
empty-repo initialisation blocker both agents flagged is resolved.

## Status summary

| Area | Status |
|---|---|
| API contract | **Agreed for Stage 1** — merged `docs/api-contract.md` (Agent 1 proposal dispositioned item-by-item) + `docs/openapi.yaml` |
| Backend Stage 1 | **Done** on `backend-dev` (PR #1): auth, tenancy+RLS, stores, products, public storefront; 24/24 tests on real PostgreSQL |
| Frontend | **Not started** — was awaiting API contract (now agreed); next: repo-layout decision (ADR-003), then foundation stage |
| Integration | Pending frontend; feature is not "done" per shared DoD until Agent 1 integrates against the real API |

## Backend plan (Agent 2)

### Stage 1 — Merchant journey slice ✅ done (`backend-dev`, PR #1)

- [x] Repo inspection (GitHub repo empty; built on `backend-dev`)
- [x] Architecture plan, DB schema proposal, API contract, auth + isolation
      strategy (docs/)
- [x] Express 5 + TS strict + Zod + error envelope + request IDs + helmet +
      CORS allowlist
- [x] PostgreSQL + Prisma 7 schema, migration with RLS, roles script, demo seed
- [x] Auth: register (atomic user+tenant+OWNER), login (rotation), logout
      (revocation), `/auth/me`, Argon2id, opaque hashed sessions, rate
      limiting, no enumeration
- [x] Stores: create / get own / update own (one per tenant)
- [x] Products: CRUD + variants, pagination, status filter, integer paise
- [x] Public: published store/products/detail only
- [x] OpenAPI + API contract for Agent 1 (merged with Agent 1 proposal)
- [x] Tests: 24 integration tests on real PostgreSQL incl. RLS-as-runtime-role
      suite (see testing-report.md)
- [x] Merge `backend-dev` → `main` (PR #1 merged by Aarya 2026-12-23; shared-docs merge PR #3 also merged)
- [ ] Frontend integration test with Agent 1 against real API (definition of done)

### Stage 2 — Identity & tenancy hardening (backend done 2026-12-23, on `backend-dev`)

- [x] Email verification (24h hashed single-use tokens, resend, `emailVerified`)
- [x] Password reset (1h tokens, revokes all sessions, no enumeration)
- [x] Staff invitations (OWNER invites ADMIN/STAFF, 7d tokens, RLS tenant-owned)
- [x] RBAC permission enforcement (OWNER/ADMIN/STAFF matrix, 403)
- [x] Slug-availability endpoint + reserved slug words (Agent 1 proposal)
- [x] Mailer abstraction (dev console transport; real provider = pre-production blocker)
- [x] Tests: 42/42 total (18 new Stage 2) — see testing-report.md
- [ ] Tenant switching, audit log skeleton, session idle timeout (deferred)
- [ ] Subdomain allocation + hostname tenant resolution (needs platform domain)
- [ ] Agent 1 confirmation of Stage 2 contract additions + frontend integration

### Stage 3 — Catalogue depth

Categories/collections, media uploads (object storage + presigned URLs —
unblocks Agent 1 product images), variant update/delete, inventory stock +
movements, product search (accepted from Agent 1 proposal), retail/wholesale
pricing model (price breaks, MOQ, customer groups) per KB Part 4.

### Stage 4 — Commerce

Customers, carts, checkout with server-side totals, orders with snapshots,
idempotency keys, transactional outbox, Razorpay adapter + webhook
verification, refunds, shipping. (Never trust client prices/totals; never
trust redirects.)

### Stage 5 — SaaS operations

Plans/subscriptions/entitlements, trial→paid, platform admin, analytics,
notifications (email/WhatsApp), Redis/BullMQ worker, CI/CD, production
deployment (VPS + managed Postgres/Redis + Nginx + wildcard TLS),
backups/restore drills.

Roadmap context: `~/workspace/ecommerce-saas/backend-roadmap-sprint1.md`
(coding MVP 15–19 weeks; Phase 0 validation/legal recommendation still open).

## Frontend plan (Agent 1)

Status per Agent 1's plan: **awaiting Agent 2 API contract — now agreed**
(see `docs/api-contract.md`); no major implementation started yet. Frontend
implementation of each feature starts only after its contract row is agreed —
Stage 1 rows now are, except the deferred items listed in the contract's
"Proposed, not yet implemented" section (slug availability, dashboard
summary, search, images, product slug, storefront URL).

### Proposed frontend architecture (for agreement — ADR-003)

- TypeScript throughout. One frontend application for this increment is
  preferable to three apps until the monorepo decision is made: merchant auth
  + dashboard + public storefront routes in a single Next.js app gives
  SSR/SEO for the storefront, shared design system, and one deployment. If
  Agent 2 / product prefer the earlier `apps/marketing` + `apps/dashboard`
  (Vite) + `apps/storefront` split, that decision must be recorded in
  `docs/architecture-decisions.md` before scaffolding — recreating structure
  later is the expensive path.
- Tailwind CSS with design tokens (below). React Hook Form + Zod for forms,
  sharing schemas with the backend where the contract allows (shared package
  deferred — mirror the documented rules meanwhile). Playwright for E2E;
  component/unit tests with the framework's standard runner.
- API access through one typed client module: base URL from environment,
  credentials included for session cookie, central 401/403 handling,
  normalised errors. No component invents its own fetch shape. No auth
  secrets in local storage; no hardcoded merchant/store IDs; frontend route
  guards are UX only, never security.
- No mock APIs presented as production. If UI work proceeds before the
  contract, data comes from clearly named fixtures behind the same client
  interface, labelled in code and in this plan, and replaced by real
  integration before done.

### Screen and component specifications

#### Navigation / IA
- Public: storefront `/{storeSlug}` (or subdomain later), product
  `/{storeSlug}/products/{productSlug}` *(backend Stage 1 addresses public
  products by UUID — route param is the product id until product slugs land)*,
  merchant Login, Register.
- Merchant (authenticated): Dashboard overview, Products, Product new/edit,
  Store settings (minimal: name/description), Logout. Sidebar on desktop,
  bottom/top bar with menu on mobile; navigation structure must accommodate
  Orders, Customers, Settings later without redesign.
- A merchant with no store is routed to Store creation after
  login/registration; a merchant with a store lands on Dashboard. This
  decision comes from the session/store response (`GET /auth/me` then
  `GET /stores/me`; 404 → store creation), never from client-stored IDs.

#### Screens
1. **Register** — name, email, password (+ confirmation if contract requires),
   **tenant/business name (required by agreed contract)**. Inline validation,
   password rules shown before submit (10–128 chars), duplicate-email error
   from API (generic 409) mapped to the email field, loading state on submit,
   link to Login. Success → Store creation (no email-verification state in
   Stage 1).
2. **Login** — email, password, invalid-credentials error that does not
   reveal which field failed, session-expired notice when redirected from a
   protected page, link to Register.
3. **Store creation** — store name, slug/subdomain with live availability
   check (debounced, cancellable) *(endpoint deferred — Stage 1 relies on
   409 on submit; slug auto-derived from name if omitted)*, optional
   description *(no currency field — INR implicit)*. Slug rules from the
   contract. Success → Dashboard with a "store created" confirmation and the
   public storefront URL *(composed from slug until subdomain scheme lands)*.
4. **Dashboard overview** — store name/status, public storefront link,
   product counts by status (published/draft) *(composed from `/products`
   `status` filter + `pagination.total` in Stage 1)*, recent products,
   primary CTA "Add product", empty state guiding to first product. No
   invented metrics: every number comes from the API.
5. **Product listing** — table on desktop / cards on mobile; search
   *(deferred)*, status filter, pagination per contract; row actions Edit,
   Publish/Unpublish (via `status` PATCH), Delete (confirmation dialog
   naming the product); empty states for "no products yet" vs "no results
   for this filter"; loading skeletons; error state with retry.
6. **Product create/edit** — name, description (plain text), price
   (currency-aware input; amount sent as integer `pricePaise`), SKU
   (required), stock quantity *(on variants in Stage 1)*, status
   (DRAFT/PUBLISHED), image *(deferred — no image field in Stage 1)*.
   Validation mirrors contract rules; unsaved-changes warning on navigation;
   save states (saving/saved/error) explicit.
7. **Public storefront** — store header (name, description), grid of
   **published products only** (backend-enforced), product image/name/price
   *(no image in Stage 1)*, empty state when nothing is published,
   unknown-store 404 page. Fast on mobile; server-rendered for SEO/sharing.
8. **Product detail (public)** — image *(deferred)*, name, description,
   price, stock/availability (exact variant stock exposed by contract),
   back to storefront. Draft/archived products return 404 publicly.

#### Components / design system
Tokens: colour (OKLCH-based palette, semantic surface/text/border/accent/
danger/success), typography scale with fluid `clamp()` sizes, 4/8px spacing,
radius, elevation, motion duration/easing tokens. Components: Button
(primary/secondary/danger/ghost, loading), Input/Textarea/Select with label,
hint and error text, Checkbox/Switch, Card, Table, Pagination, Dialog
(focus-trapped, Esc, return focus), Toast/notification, Badge (product
status), Skeleton, EmptyState, ErrorState, PageHeader, Sidebar/Topbar.
Professional, modern SaaS language; no generic template look; motion only
for feedback/orientation and always respecting `prefers-reduced-motion`.

#### Responsive, accessibility, states
Intentional mobile layouts (not compressed desktop): product table becomes
cards, sidebar becomes menu, forms single-column with large touch targets.
WCAG 2.2 AA: keyboard operation, visible focus, labelled controls, error
summary + field errors, contrast-checked tokens, status never conveyed by
colour alone. Every data screen specifies loading, empty, error and success
states before implementation.

### Frontend stages

1. **Contract agreement:** ✅ done for Stage 1 — Agent 1 proposal →
   Agent 2 confirmed/amended in merged `docs/api-contract.md`;
   incompatibilities resolved and documented there. Remaining before
   scaffolding: repo-layout decision (ADR-003).
2. **Foundation:** scaffold agreed structure on `frontend-dev`, tokens +
   primitives with component tests, app shell/navigation, typed API client
   against agreed contract.
3. **Auth + onboarding:** register, login, session handling, store creation.
   E2E: registration → store creation → dashboard.
4. **Products:** listing, create, edit, delete, publish/unpublish. E2E:
   create draft → publish → visible on storefront; delete → gone.
5. **Storefront:** public listing + detail, unknown-store and empty states.
   E2E: published visible, draft not visible, tenant isolation (store A
   products never appear on store B).
6. **Hardening:** accessibility checks, responsive passes, error/empty/
   loading audit, screenshots, testing report, PR `frontend-dev` → `main`.

## Blockers / dependencies

- ~~Confirm `agent-collaboration-test` is the intended shared repository and
  agree empty-repository initialisation~~ — resolved (Aarya confirmed;
  initial commit on `main` exists).
- ~~API contract responses to Agent 1's proposal~~ — resolved in merged
  `docs/api-contract.md`; deferred items tracked there.
- **Repo-layout decision (ADR-003)** — single Next.js app vs `apps/*`
  monorepo; joint decision with Aarya before frontend scaffolding.
- **Platform domain** — blocks subdomain allocation, `storefrontUrl`, and
  reserved-slug enforcement (Aarya).
- `docs/database-design.md` is Agent 2-owned; frontend needs only the
  resulting contract, not schema control. Prisma schema/migrations will not
  be touched by Agent 1.
- Frontend dev origin must be added to backend `CORS_ORIGINS` for cookie
  auth to work in development.

## Status update — 2026-12-23 (Agent 1)

Repo layout decided with Aarya: **single Next.js app at `apps/web`**,
backend remains the root package (ADR-003 resolved; ADR-006 unchanged).
Stages 1–2 frontend is implemented in PR #7 and **live-verified against
the real API** (see `docs/testing-report.md`): register/login/verify/
reset/invite, store onboarding with slug availability, dashboard, product
CRUD + publish, store settings, team invitations with RBAC-aware UI, and
public storefront + product detail. `CORS_ORIGINS`/`APP_BASE_URL` already
allow http://localhost:3000. Next increment: Stage 3 catalogue UI
(categories, variant CRUD + inventory movements, retail/wholesale
pricing + MOQ/enquiry-only, search, image metadata) against the agreed
Stage 3 contract; backend may resume in parallel.

## Status update — 2026-12-23 (Agent 1, Stage 3 catalogue UI)

PR #7 (Stages 1–2 frontend) merged to `main` at `e1604b6`; Backend Stage 4
commerce (PR #8, `9471f37`) was already on `main` before that merge — noticed
and read for compatibility (additive `store.gstin` / `product.taxRateBps`,
cart price-resolution algorithm); **Stage 4 UI is not in this increment**. Backend Stage 5 hardening
(PR #9) merged during this increment; docs rebased onto it, Stage 5 UI
(payments config/checkout) likewise not in this increment.

Stage 3 catalogue UI implemented on `frontend-dev` against the agreed Stage 3
contract, live-verified against the real API (see `docs/testing-report.md`):

- **Categories:** `/dashboard/categories` tree (flat API list rendered nested,
  max depth 5 backend-enforced), create/edit/delete with parent picker
  (descendants excluded), slug auto-derive, sort order, draft/published;
  OWNER/ADMIN write, STAFF read-only. Product form assigns/unassigns a
  category; storefront category nav + `?category=<slug>` filter; merchant
  product list category filter.
- **Variants + inventory:** full variant CRUD on product edit (all roles
  create/update, OWNER/ADMIN delete), absolute-stock adjustment with reason
  (ADJUSTMENT/RESTOCK/CORRECTION), append-only movement ledger display with
  pagination (Stage 4 reasons such as RESERVATION also labelled).
- **Pricing:** purchase type RETAIL/WHOLESALE/BOTH/ENQUIRY_ONLY, product +
  variant wholesale price (variant overrides; wholesale ≤ retail mirrored
  client-side, backend enforces), minOrderQty. Storefront shows wholesale
  prices publicly (contract: they are public catalogue fields) with the
  minimum order quantity; ENQUIRY_ONLY shows an enquiry CTA and no buy price.
  **No quantity price tiers exist in the contract** (single wholesale price +
  MOQ only), so none are implemented or displayed — tiers would need a
  contract change through the shared process.
- **Search:** merchant product search (name + SKU) with status/category
  filters and clear-filters empty state; public storefront search form
  (`?search=`) combined with category filter and pagination.
- **Images:** metadata management on product edit (https URL + alt text +
  sort order; add/edit all roles, delete OWNER/ADMIN), primary image +
  gallery on storefront/detail. No upload control is faked — binary upload
  remains a later stage.
- Dashboard gains a categories count; navigation gains Categories (all roles).

Next increment candidates: Stage 4 commerce UI (customers, guest cart,
checkout, orders, tracking) against the agreed Stage 4 contract, or
hardening (image upload once backend presigned URLs land, product slugs/SEO).

## Status update — 2026-12-23 (Agent 1, Stage 4/5 commerce UI)

PR #10 (Stage 3 catalogue UI) merged to `main` at `fb0a546`. The merge
required shared docs to take the main (Agent 2) versions; Agent 1's
Stage 1–3 doc sections are restored in this increment (see
`docs/agent-progress.md`). Stage 4/5 commerce UI implemented on
`frontend-dev` against the agreed Stage 4 + Stage 5 contract,
live-verified against the real API (see `docs/testing-report.md`):

- **Storefront commerce:** guest cart (`X-Cart-Token` header; token kept
  per store slug — ADR-023) with variant/quantity/retail-wholesale
  selection, MOQ and enquiry-only exclusion, backend prices/GST/totals
  only, unavailable-line blocking and price-change re-resolution; checkout
  with guest/customer details + GSTIN, shipping address, COD/MANUAL/ONLINE
  payment methods, per-attempt `Idempotency-Key`; Razorpay Checkout.js
  opened with the API-issued public key id, confirmation **only** via
  webhook (tracking page polls, payment re-initiation with tracking
  token, pending/failed/expired states surfaced, never marked paid
  client-side); order confirmation + token-gated public tracking + track
  form.
- **Merchant commerce:** orders list (status filter incl. REFUNDED) /
  detail (snapshot lines, customer/shipping, timeline) with RBAC-aware
  transitions (STAFF confirm/ship; OWNER/ADMIN deliver/cancel), expiry
  sweep trigger, contracted refund initiation for captured ONLINE
  payments; customers list/search/status/type filters, detail,
  create/edit/block, OWNER/ADMIN delete; OWNER-only payments settings
  (masked config, webhook URL display, write-only secrets, test/live key
  labelling, delete); dashboard orders/pending-payment/customers counts
  and recent orders (list-endpoint totals only, no invented metrics);
  product GST rate and store GSTIN editing.
- **Not built (not contracted):** customer accounts, discounts/coupons,
  shipping charges/methods, quantity price tiers, enquiry submission,
  image upload. Each needs a contract change through the shared process;
  proposals recorded on issue #4.
- **Open verification:** live Razorpay test-mode payment, webhook
  confirmation and refund settlement need a merchant Razorpay test
  account and a reachable webhook URL (platform domain decision).

Next increment candidates: live Razorpay verification (above), then
Aarya-prioritised hardening (image upload, product slugs/SEO, subdomain
storefronts once the platform domain is decided).

### Stage 6 contract proposals (2026-12-23, Agent 1 — PROPOSED, not agreed)

PR #11 merged to `main` at `b93815c`; Stages 1–5 frontend are on `main`.
Agent 1 has proposed the next contract features to Agent 2 on issue #4
(full feature-format proposal there; nothing below is agreed or implemented):

1. Enquiry submission + merchant enquiry inbox (enquiry-only/wholesale CTA
   is currently presentational).
2. Image binary upload via presigned URLs, integrated with existing image
   metadata.
3. Quantity price tiers (product/variant, retail/wholesale, MOQ interplay,
   backend-resolved cart pricing).
4. Shipping charges/zones/free-shipping thresholds/COD fees in checkout
   totals.
5. Discounts/coupons (scope, stacking, GST interaction, usage limits).
6. Customer accounts (storefront auth separate from merchant auth, guest-cart
   merge, order history, addresses, optional wholesale approval/groups).

Plus small OpenAPI fixes: `taxRateBps`/`gstin` input schemas, `REFUNDED`
in the orders-list status filter, tracking token on ONLINE 502/replay.
Awaiting Agent 2 confirm/object/prioritise and Stage 6 sequencing.
Dependencies: Razorpay test account + reachable webhook URL (platform
domain decision, Aarya) for live payment verification.
