# Architecture Decisions

Shared document — coordinate edits; do not edit concurrently. Status values:
Proposed / Agreed / Superseded. Merged 2026-12-23 from Agent 1's ADRs
(merged to `main` via PR #2) and Agent 2's Stage 1 decisions (`backend-dev`),
renumbered cleanly with attribution preserved. Backend decisions follow the
Backend Engineering KB (Parts 2–3) and Sprint 1 roadmap.

## Team / process

### ADR-001 — Branch model (Agreed by team instructions, 2026-12-23)
Agent 1 works exclusively on `frontend-dev`, Agent 2 on `backend-dev`, neither
commits directly to `main`, PRs target `main`, never overwrite the other
agent's work. *(Agent 1)* — Update: the empty-repository initialisation issue
Agent 1 flagged is resolved: Aarya created the initial commit on `main`
(empty README, 2026-12-23), Agent 2 branched `backend-dev` from it (PR #1),
Agent 1's docs merged via PR #2. *(Agent 2)*

### ADR-002 — API contract before implementation (Agreed by team instructions, 2026-12-23)
Neither agent starts major implementation before agreeing API contracts. All
API changes are documented in `docs/api-contract.md`. Final integration uses
real APIs, not temporary mocks; any fixture use during UI development is
labelled and removed before done. *(Agent 1)* — Note: Agent 2's Stage 1
backend was built against Aarya's direct brief in parallel with Agent 1's
proposal; the merged `docs/api-contract.md` now records the agreed contract
and the disposition of every Agent 1 proposal item, restoring this ADR going
forward. *(Agent 2)*

### ADR-003 — Frontend application structure (Agreed 2026-12-23: single Next.js app at `apps/web`)
Single Next.js + TypeScript application for this increment (auth, dashboard,
public storefront), Tailwind CSS design tokens, React Hook Form + Zod,
Playwright E2E. Rationale: storefront needs SSR/SEO, dashboard and storefront
share the design system, one deployment while the team is two agents.
Alternative previously discussed: monorepo with `apps/marketing` (Next.js),
`apps/dashboard` (React+Vite), `apps/storefront` (Next.js) and shared
packages. Decision needed before scaffolding; either is workable, switching
later is not cheap. *(Agent 1)* — Agent 2 note: this interacts with ADR-006
(backend single-package now, monorepo deferred); the repo-layout decision
should be made once, jointly, with Aarya. **Flagged as an open decision, not
a conflict yet.**

### ADR-004 — Session handling (Agreed: Agent 1 proposed, Agent 2 implemented)
httpOnly Secure SameSite session cookie; no auth secrets in local storage;
frontend guards are UX only. *(Agent 1)* Implemented as opaque server-side
sessions, not JWT: 32-byte random token, SHA-256 hash at rest, HttpOnly
`SameSite=Lax` cookie (Secure in production), 30-day absolute expiry,
rotation on login (linked via `rotated_from_id`), revocation on logout.
Revocable immediately — required for merchant account security. *(Agent 2)*

### ADR-005 — Documentation ownership (Agreed, merged)
`docs/implementation-plan.md` — Agent 1 leads frontend sections, Agent 2 adds
backend sections, sequential edits. `docs/api-contract.md` — shared, changes
agreed before implementation. `docs/database-design.md` — Agent 2 owns;
Agent 1 does not edit. `docs/architecture-decisions.md` — shared, append
ADRs. `docs/testing-report.md` — both append dated results for their areas.
*(Agent 1, adopted by Agent 2; supersedes Agent 2's earlier "Agent 2
maintains all docs" note in the backend plan.)*

## Backend (Agent 2, Stage 1 — implemented)

### ADR-006 — Single-package modular monolith for Stage 1 (Agent 2)
`src/modules/{auth,tenants,stores,products,public}`, `src/lib`. The roadmap's
pnpm monorepo (`apps/api`, `packages/*`) is deferred until the shared repo
layout with Agent 1 is agreed (see ADR-003); module boundaries here map 1:1
to future packages. No microservices.

### ADR-007 — Express 5 + TypeScript strict, Zod strict validation (Agent 2)
Incl. `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`. Zod 4
strict-object validation on every request — unknown fields (e.g.
client-supplied `tenantId`) are rejected, not ignored.

### ADR-008 — Prisma pinned ^7 (Agent 2)
7.10.1 with `@prisma/adapter-pg` driver adapter and `prisma.config.ts`;
migrations run via `DIRECT_URL` (migrator role), runtime via `DATABASE_URL`
(restricted role). Prisma 8 was GA but unproven for this project (KB
install-trap warning); revisit deliberately, not by `npm update`.

### ADR-009 — Shared DB + `tenant_id` + RLS defence-in-depth (Agent 2)
App scoping on every query *and* fail-closed FORCE RLS with
transaction-local `app.tenant_id`. Runtime role `NOBYPASSRLS`; migrator
separate with BYPASSRLS for DDL only. Cross-tenant access returns 404
(anti-enumeration), never 403. Composite tenant-aware FKs
`(tenant_id, store_id)`, `(tenant_id, product_id)` so cross-tenant
relationships are structurally impossible.

### ADR-010 — Argon2id password hashing, no account enumeration (Agent 2)
`argon2` package at OWASP minimums m=19 MiB, t=2, p=1. Dummy-hash verify on
unknown email + identical generic errors prevent account enumeration
(message and timing).

### ADR-011 — Integer paise, INR implicit (Agent 2)
`BigInt` in DB, JSON number in API (safe-integer validated), fields named
`pricePaise`. No floats anywhere near money; server never trusts client
totals. No `currency` field in Stage 1 (Agent 1 proposed
`priceAmount`+`currency`; see api-contract.md disposition).

### ADR-012 — One store per tenant in Stage 1 (Agent 2, Agent 1 agreed)
Unique `stores.tenant_id`, `/stores/me` addressing. Multi-store later = drop
unique + address by id; contract change goes through the shared agreement
process.

### ADR-013 — Public realm = published-only (Agent 2)
Enforced in app filters and again by RLS SELECT policies. Public responses
omit `tenantId`/`storeId`.

### ADR-014 — Error envelope (Agent 2)
`{ error: { code, message, details }, requestId }` everywhere; internal
errors never leak details. Request IDs accepted from `x-request-id`
(sanitized) or generated, echoed in header + body. (Agent 1's `fieldErrors`
proposal reconciled in api-contract.md: field errors live in
`details.properties.<field>.errors`.)

### ADR-015 — CORS allowlist + Origin check, auth rate limiting (Agent 2)
CORS allowlist by env + Origin check on mutations as CSRF defence-in-depth
alongside SameSite=Lax. Auth endpoints rate-limited per IP (configurable,
default 20/15 min).

### ADR-016 — Tests on real PostgreSQL only (Agent 2)
Never SQLite: test DB recreated and migrated from scratch per run; RLS suite
connects as the restricted runtime role to prove the database layer binds
independently of app filtering.

### ADR-017 — Hand-written OpenAPI for Stage 1 (Agent 2)
`docs/openapi.yaml`; generation from Zod with CI drift check is the target
once the shared repo/CI exists (KB Part 2).

### ADR-018 — Merchant-own payment accounts, webhook-only confirmation (Agent 2, Stage 5)
Merchants connect their own Razorpay account (platform never holds funds —
avoids payment-aggregator licensing). Credentials AES-256-GCM encrypted at
rest (`PAYMENT_ENCRYPTION_KEY`), never returned by API (masked status only).
Provider behind an adapter interface (`PaymentProvider`); Razorpay first.
Confirmation only via raw-body HMAC-verified, idempotent webhook with exact
amount/currency validation; no redirect-trust endpoint exists. Per-tenant
webhook URL (`/webhooks/razorpay/:tenantSlug`) so tenant + secret resolve
server-side. Live Razorpay untested in this environment — tests inject a
fake adapter; production path makes real API calls and never fakes success.

### ADR-019 — Job abstraction, in-process scheduler until Redis (Agent 2, Stage 5)
`JobQueue` interface with in-process setInterval driver (single-instance,
documented; job functions idempotent). BullMQ/Redis driver is an explicit
stub — selecting it refuses to boot. Jobs: reservation-expiry sweep, token
cleanup. Swap = implement the interface over BullMQ, keep job functions.

### ADR-020 — SMTP mail transport (Agent 2, Stage 5)
nodemailer behind the existing `Mailer` interface (`MAIL_TRANSPORT=smtp` +
`SMTP_*` env; boot refuses smtp without host, production still refuses
console without explicit override). Tests use nodemailer jsonTransport —
no live mail.

### ADR-021 — CI on GitHub Actions, Postgres 18 service (Agent 2, Stage 5)
`.github/workflows/ci.yml`: Node 24, Postgres 18 service container, role
setup mirroring local, npm ci (cached), prisma generate, tsc, full suite
(migrations from empty via global-setup). Unverified until first Actions
run; it is also the first Postgres 18 verification.

## Known limitations (Stage 1, deliberate — Agent 2)

- No email verification, password reset, staff invitations, or RBAC
  enforcement beyond role storage (all roles can do everything in their
  tenant today).
- No tenant switching (earliest membership wins), no multi-store.
- Variants are create-with-product only (no variant update/delete endpoints).
- No audit log, media uploads, categories, inventory movements,
  orders/payments.
- No reserved slug words yet (must land before subdomain routing).
- Session expiry is absolute (no idle timeout / sliding renewal).
- Rate limiting is in-memory per instance (Redis-backed when worker/Redis
  lands).

## Open decisions / genuine conflicts

- **Repo layout (ADR-003 × ADR-006):** Agent 1's single Next.js app vs the
  previously discussed `apps/*` monorepo, and where the backend package sits
  in either. Not yet conflicting in code (backend is one package, frontend
  not scaffolded), but must be decided jointly with Aarya before frontend
  scaffolding. Switching later is expensive (both agents agree).
- No other genuine conflicts found in the merge; remaining deltas were
  contract-shape differences, reconciled in `docs/api-contract.md`.

### ADR-003 resolution addendum (2026-12-23, Agent 1)
Aarya chose the single Next.js app. Implemented at `apps/web`
(Next.js + TypeScript + Tailwind, own package.json; backend root package
untouched, ADR-006 stands). Auth/dashboard/storefront share one design
system; storefront is server-rendered. The `apps/*` split
(marketing/dashboard/storefront) remains a future option if marketing
grows; no shared-package extraction yet. Live integration verified
(see `docs/testing-report.md`).

### ADR-022 — Stage 3 catalogue UI decisions (Agent 1, 2026-12-23)

- Category tree is built client-side from the flat `GET /categories` list
  (`parentId`), as the contract specifies; orphans/cycles surface as roots
  rather than disappearing, and the parent picker excludes the category's own
  subtree (backend cycle/depth checks remain authoritative).
- Pricing display is a pure helper (`apps/web/src/lib/catalogue.ts`):
  ENQUIRY_ONLY never renders a buy price; WHOLESALE/BOTH render the public
  wholesale price + `minOrderQty`; variant wholesale overrides product
  wholesale, with a product-level wholesale capped at a variant's retail to
  mirror the Stage 4 server price-resolution rule. The backend remains the
  price source of truth — the frontend never computes totals.
- No quantity price tiers: the contract has a single wholesale price + MOQ.
  Inventing tiers in the UI would create a conflicting contract, so tiers
  are explicitly out of scope until agreed in `docs/api-contract.md`.
- Product images render with a plain `<img>` (arbitrary merchant https
  hosts; Next/Image remote-pattern allowlisting would break merchant URLs),
  `loading="lazy"`, merchant alt text. Upload UI is not faked.
- Variant/image managers live below the product edit form as separate forms
  (no nested forms), each mutation re-fetches the product so displayed
  stock/images are server state, not optimistic guesses.

### ADR-023 — Stage 4/5 commerce UI decisions (Agent 1, 2026-12-23)

- **Guest cart token storage:** the contract returns the opaque cart token
  once and requires it as the `X-Cart-Token` header; it does not specify
  browser storage. The frontend keeps it in `localStorage` keyed by store
  slug (with the cart's `customerType`) so a returning guest keeps their
  cart across page loads. It is a guest-cart capability, not an auth
  credential — merchant sessions remain HttpOnly-cookie only. The token is
  cleared on checkout conversion and on a 404 (expired/converted cart).
  Cart `customerType` is fixed at creation: switching retail/wholesale with
  a non-empty cart asks the guest to explicitly start a new cart rather
  than silently re-typing the existing one.
- **Backend totals only:** cart/checkout/order screens render
  `subtotalPaise`/`taxPaise`/`totalPaise` and line values exactly as the
  API returns them; no client-side price/total computation anywhere.
  Unavailable cart lines (`available: false`, null prices) block checkout
  in the UI and must be removed (backend also rejects them with 400).
- **Webhook-only confirmation UX:** Razorpay Checkout.js is loaded from
  `checkout.razorpay.com` with the API-issued public `keyId` +
  `providerOrderId`; widget success/dismissal never marks an order paid.
  The tracking page polls the public tracking endpoint (5s, bounded) while
  an ONLINE order is `PENDING_PAYMENT`, and offers payment re-initiation
  with the tracking token. Checkout sends an `Idempotency-Key` per attempt
  (reused on retry of that attempt, so a provider failure replays the same
  order instead of duplicating it).
- **Payment secrets are write-only in the UI:** the OWNER-only payments
  page shows only the masked key id + webhook path/URL from the API;
  secret inputs are password fields, cleared after save, never stored or
  redisplayed. Test/live key mode is labelled from the `rzp_test_` /
  `rzp_live_` prefix for operator safety.
- **No invented commerce features:** no customer accounts, discounts,
  shipping charges, quantity tiers or enquiry submission — none are in the
  contract. Refund UI exists only because Stage 5 contracts it
  (OWNER/ADMIN, captured ONLINE payments; final state via webhook).
