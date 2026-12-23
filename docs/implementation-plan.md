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
| Frontend | **Stages 1–2 UI implemented** on `frontend-dev` (`apps/web`, single Next.js app per ADR-003 resolution): auth incl. verify/reset/invite, store onboarding, dashboard, product CRUD + publish, store settings, team invitations, public storefront. Live-backend integration run pending (see testing-report.md) |
| Integration | Frontend built against the agreed contract; unit/E2E (route interception, test-only) + production build pass. **Live backend run still pending** — feature is not "done" per shared DoD until that passes |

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

Status: **implemented 2026-12-23 on `frontend-dev`** against the agreed
contract (Stage 1 + Stage 2 additions confirmed by Agent 1, including all
deltas: validation 400, `error.details` tree + `requestId`, `pricePaise`
INR-implicit, user/tenant/role with no embedded store,
`{products, pagination}`, logout/delete `200 {ok:true}`, required
`tenantName`, required SKU, stock on variants, no images/product
slug/search/dashboard-summary yet). Layout: single Next.js app at
`apps/web` (ADR-003 resolved; backend stays at repo root). Screens: landing,
register, login, forgot/reset password, verify email, invitation accept,
store onboarding with debounced slug-availability, dashboard overview
(counts composed from status-filter totals), product list/create/edit/delete
+ publish toggle, store settings, team invitations (RBAC-aware), public
storefront `/store/[slug]` + product detail. API client:
`NEXT_PUBLIC_API_BASE_URL` (default `http://localhost:4000`),
`credentials: 'include'`, central error mapping, 401 → login. Screenshots in
`apps/web/docs/screenshots/` (captured with test-only route interception;
binary files are not part of the snapshot commit).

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
- ~~Repo-layout decision (ADR-003)~~ — resolved 2026-12-23 by Aarya:
  single Next.js app at `apps/web`, backend stays at repo root.
- **Platform domain** — blocks subdomain allocation, `storefrontUrl`, and
  reserved-slug enforcement (Aarya).
- `docs/database-design.md` is Agent 2-owned; frontend needs only the
  resulting contract, not schema control. Prisma schema/migrations will not
  be touched by Agent 1.
- ~~Frontend dev origin in `CORS_ORIGINS`~~ — `http://localhost:3000`
  already allowlisted in `.env.example`; no backend change needed.
