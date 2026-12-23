# Testing Report

Both agents append dated results. A feature is complete only when frontend +
backend + integration + validation + authorization + tenant isolation (where
applicable) + tests + documentation all pass.

## 2026-12-23 — Agent 1 (frontend): repository inspection

- Verified GitHub connection (account `bhattaarya1729-ui`) and searched the
  account's repositories: 15 public, 0 private visible; no
  e-commerce/merchant/storefront/Prisma repository found.
- `bhattaarya1729-ui/agent-collaboration-test` (created 2026-12-23) inspected
  via GitHub API: repository is empty (default-branch ref lookup returns
  "Git Repository is empty"), size 0, no code, dependencies or docs.
  *(Since resolved: Aarya confirmed the repo and created the initial commit
  on `main`; backend Stage 1 is on `backend-dev` / PR #1.)*
- No frontend code exists yet; no unit/E2E tests to run. Test plan is defined
  in `docs/implementation-plan.md` (component tests for primitives/forms,
  Playwright journeys: register → store creation → dashboard; product draft →
  publish → storefront visibility; delete; tenant isolation between stores;
  draft product not publicly visible).
- Blockers at time of writing: repository identity/initialisation agreement;
  Agent 2 API contract. *(Both since resolved — see implementation-plan.md.)*

## 2026-12-23 — Agent 2 (backend): Stage 1 test run

Run date: 23 Dec 2026. Environment: Node v24.22.1, PostgreSQL 16.16
(apt-installed locally; Docker absent in this environment —
`docker-compose.yml` targets Postgres 18 for Aarya's machine/production),
Prisma 7.10.1, Vitest 5 + Supertest.

**Result: 24/24 tests passed, 5/5 files. `tsc --noEmit` clean (strict).**
Duration ~11s. Test DB (`saas_test`) is dropped/recreated and migrated from
scratch by `tests/global-setup.ts` on every run — migrations are exercised,
not assumed. The app under test connects as `saas_app` (NOBYPASSRLS), so RLS
binds during API tests too, not only in the dedicated RLS suite.

### Coverage by requirement

| Requirement | Tests | Result |
|---|---|---|
| Registration (atomic user+tenant+OWNER, cookie, hashed secrets) | auth.test.ts | ✅ |
| Login + session rotation (`rotated_from_id`, old revoked) | auth.test.ts | ✅ |
| Logout revocation; expired/revoked/garbage session → 401 | auth.test.ts | ✅ |
| No account enumeration (identical 401 unknown email vs wrong password; generic 409 duplicate) | auth.test.ts | ✅ |
| Invalid input → 400 envelope; unknown fields (client `tenantId`) rejected | auth/store/product tests | ✅ |
| Store create/get/update, slug derivation, one-per-tenant, slug uniqueness | stores-products.test.ts | ✅ |
| Product CRUD + variants, integer paise (float/negative → 400), SKU conflict 409, pagination | stores-products.test.ts | ✅ |
| Unauthorized access → 401 on all private endpoints | stores-products.test.ts | ✅ |
| Cross-tenant: B cannot read/update/delete A's product (404), own-store isolation, tenant-scoped SKU | isolation-public.test.ts | ✅ |
| Public visibility: published visible, draft product/store hidden, no tenantId leak | isolation-public.test.ts | ✅ |
| Health endpoint with DB check | isolation-public.test.ts | ✅ |
| RLS at DB layer as runtime role: no-context invisible + insert rejected; wrong-tenant read/update/delete = 0 rows; right-tenant works; published-only without context | rls.test.ts | ✅ |
| Auth rate limiting → 429 | rate-limit.test.ts | ✅ |

Also verified manually: server boot + curl smoke (health, register, me, store
create, public store) against dev DB; seed idempotency (second run skips);
OpenAPI YAML parses (12 paths).

### Environment notes / unverified (Agent 2)

- **Postgres 18 not tested** (16.16 used; no Docker here). Schema/RLS use no
  version-specific features beyond PG 13+, risk low, but CI should run 18.
- **Prisma engine download**: this sandbox's proxy resets Prisma's Node-based
  engine download (`ECONNRESET` in `@prisma/engines` postinstall). Workaround
  used locally: fetched `schema-engine` via curl into `node_modules` and set
  `PRISMA_SCHEMA_ENGINE_BINARY`. On a normal network `npm install` works
  as-is; nothing in the committed code depends on the workaround (test
  global-setup only uses the env var if the binary file exists).
- Not covered yet: concurrency/oversell (no checkout in stage 1), load,
  frontend integration (Agent 1), production deployment, email flows.
- Rate-limit test uses a fresh app instance with `AUTH_RATE_LIMIT_MAX=3`.

## 2026-12-23 — Agent 2 (backend): Stage 2 identity hardening test run

Run date: 23 Dec 2026, same environment as Stage 1 (Node v24.22.1,
PostgreSQL 16.16, Prisma 7.10.1, Vitest 5 + Supertest, app as `saas_app`
NOBYPASSRLS; test DB dropped/recreated + both migrations applied from
scratch by global-setup).

**Result: 42/42 tests passed, 8/8 files (24 Stage 1 + 18 new Stage 2).
`tsc --noEmit` clean (strict).** OpenAPI YAML parses (20 paths).

| Requirement | Tests | Result |
|---|---|---|
| Email verification: mail on register, unverified→verified, single-use, expired/garbage generic 400, resend supersedes + generic/no-enumeration, hash-only storage | stage2-identity.test.ts | ✅ |
| Password reset: generic forgot (no enumeration), reset rehashes + **revokes all sessions** + marks verified, token single-use, expired/weak rejected, old password dead | stage2-identity.test.ts | ✅ |
| Invitations: lifecycle new user + existing user, name/password required for new, duplicate pending 409, already-member 409, OWNER role 400, expired re-invite, revoked/garbage generic 400 | stage2-rbac-invitations.test.ts | ✅ |
| Invitation cross-tenant: B list empty, B revoke 404, accept joins only inviting tenant | stage2-rbac-invitations.test.ts | ✅ |
| RBAC: STAFF read/product create+update ✅, delete/store-write/invitations 403; ADMIN store update/delete/list ✅, invite/revoke 403; unauthenticated 401 | stage2-rbac-invitations.test.ts | ✅ |
| Slug availability: free/taken (incl. other tenant's DRAFT)/reserved/invalid/own-slug; reserved rejected on create+update; auto-derived reserved → `-store` suffix | stage2-slug.test.ts | ✅ |

Not covered / honest caveats: real email delivery (dev console transport
only — provider integration untested by definition), Postgres 18 (16.16
used, as Stage 1), frontend integration of the new flows (Agent 1),
rate-limit behaviour of the new endpoints beyond sharing the auth limiter
configuration (limiter itself covered by rate-limit.test.ts).

## 2026-12-23 — Agent 2 (backend): Stage 3 catalogue depth test run

Run date: 23 Dec 2026, same environment (Node v24.22.1, PostgreSQL 16.16,
Prisma 7.10.1, Vitest 5 + Supertest, app as `saas_app` NOBYPASSRLS; test DB
dropped/recreated + all three migrations applied from scratch).

**Result: 53/53 tests passed, 9/9 files (42 previous + 11 new Stage 3).
`tsc --noEmit` clean (strict).** OpenAPI YAML parses (28 paths, v0.3.0).

| Requirement | Tests | Result |
|---|---|---|
| Categories: CRUD, slug auto-derive, duplicate 409, delete unassigns products, cycle/self-parent 400, depth 5 ok / 6 rejected | stage3-catalogue.test.ts | ✅ |
| Category cross-tenant: get/patch/delete 404, list empty, cross-tenant assignment + parent 404; STAFF read ✅ write 403 | stage3-catalogue.test.ts | ✅ |
| Variants: create/patch/delete, INITIAL + RESTOCK movements with correct deltas, no-op stock patch writes none, negative stock 400 | stage3-catalogue.test.ts | ✅ |
| SKU uniqueness across products+variants on variant create + patch (found per-table-only gap, fixed with advisory-lock in-tx check) | stage3-catalogue.test.ts | ✅ |
| Variant cross-tenant patch/movements 404; STAFF delete 403, stock patch ✅ | stage3-catalogue.test.ts | ✅ |
| Pricing: defaults BOTH/1/null, wholesale > retail 400 (product + variant), merged-state PATCH check, ENQUIRY_ONLY | stage3-catalogue.test.ts | ✅ |
| Search/filters: name + SKU substring, status, category slug + id, LIKE wildcards literal | stage3-catalogue.test.ts | ✅ |
| Images: https-only 400, ordering by sortOrder, patch, cross-tenant delete 404 | stage3-catalogue.test.ts | ✅ |
| Public: published categories only, category filter, draft category/product hidden incl. via search, ENQUIRY_ONLY + wholesale fields exposed, tenantId/categoryId excluded | stage3-catalogue.test.ts | ✅ |

## Stage 4 commerce (2026-12-23)

Real PostgreSQL 16.16, schema dropped/recreated, all 4 migrations applied
from scratch, app as `saas_app` (NOBYPASSRLS). **66/66 tests passed, 10/10
files** (53 previous + 13 new in `tests/stage4-commerce.test.ts`),
`tsc --noEmit` clean.

| Requirement | Result |
|---|---|
| Customers CRUD, GSTIN normalize/400, duplicate email 409, multiple null emails, cross-tenant 404, STAFF create ✅ delete 403 | ✅ |
| Cart pricing: retail vs wholesale (min-qty boundary), variant wholesale override, product fallback, ENQUIRY_ONLY 400, WHOLESALE-only retail 400 + below-min 400, server totals + 18% tax | ✅ |
| Client-sent price rejected 400; bogus/expired cart token 404; item remove | ✅ |
| Checkout snapshots + totals + ORD-000001 + reservation movement + stock drop; snapshot survives rename/reprice; tracking token ok/wrong 404; converted cart reuse 404 | ✅ |
| Idempotency replay: same order, 200, trackingToken null, stock deducted once | ✅ |
| Oversell concurrency: 3 parallel checkouts for last unit → exactly one 201, two 409, stock 0, one order | ✅ |
| State machine invalid transitions 409; confirm SALE movement; cancel-from-CONFIRMED restock; happy path to DELIVERED; order numbers increment | ✅ |
| Cancel-from-PENDING release; expiry sweep releases + auto-cancels, idempotent second run; merchant expire endpoint; cross-tenant order 404/list empty | ✅ |
| Order RBAC: STAFF confirm/ship ✅, cancel/deliver 403 | ✅ |
| Tax round-half-up per line (999 paise @ 5% → 50); store GSTIN set/400; product taxRateBps | ✅ |

Not covered / honest caveats: Postgres 18 still untested (16.16; composite
FK column-list SET NULL needs PG15+, satisfied by both); pg_trgm extension
creation on managed providers unverified (search degrades to unindexed
ILIKE); image binary upload does not exist yet (metadata only, by design);
frontend integration pending (Agent 1, parallel workstream).

## Stage 5 hardening (2026-12-23)

Real PostgreSQL 16.16, schema dropped/recreated, all 5 migrations applied
from scratch, app as `saas_app` (NOBYPASSRLS). **81/81 tests passed, 11/11
files** (66 previous + 15 new in `tests/stage5-hardening.test.ts`),
`tsc --noEmit` clean. Payments tests inject a **fake provider adapter** —
no live Razorpay calls.

| Requirement | Result |
|---|---|
| Config OWNER save; secrets encrypted at rest (verified in DB + decrypt), never in responses, masked keyId; delete | ✅ |
| Cross-tenant config isolation (other merchant unconfigured; foreign delete no-op) | ✅ |
| Crypto roundtrip + GCM tamper detection | ✅ |
| ONLINE checkout without config → 409, no order | ✅ |
| Captured webhook → order CONFIRMED + reservation CONSUMED; duplicate event idempotent (1 inbox row) | ✅ |
| Invalid signature → 400, payload not stored, order unconfirmed | ✅ |
| Amount mismatch → FLAGGED + AMOUNT_MISMATCH, order NOT confirmed | ✅ |
| payment.failed → payment FAILED, order PENDING_PAYMENT; guest re-initiation creates new provider order | ✅ |
| Provider order failure → 502, payment FAILED, order pending | ✅ |
| Full refund → payment + order REFUNDED; second refund 409 | ✅ |
| Partial refund PENDING → refund.processed webhook → PARTIALLY_REFUNDED; over-refund 400 | ✅ |
| Cross-tenant refund → 404 | ✅ |
| Reservation-expiry job expires + cancels, idempotent; token cleanup deletes dead sessions | ✅ |
| In-process scheduler runNow + interval start/stop | ✅ |
| SMTP mailer via nodemailer jsonTransport (no live mail) | ✅ |

Not covered / honest caveats: **CI workflow unrun** (no GitHub Actions in
this environment; YAML syntax validated locally, steps mirror local
commands); **Razorpay live/test account untested** (adapter implements real
HTTPS calls; only the fake adapter is exercised); **Redis/BullMQ absent**
(in-process scheduler single-instance only); Postgres 18 still untested
locally (16.16 — CI service container is the first PG18 run); SMTP against
a real server untested.

## Integration status

Frontend ↔ backend integration not yet tested (frontend not scaffolded).
Per the shared definition of done, Stage 1 features are not "complete" until
Agent 1 integrates against the real API and the Playwright journeys above
pass.

## 2026-12-23 — Agent 1 (frontend): Stages 1–2 UI + live integration

Environment: Node v24.22.1, Next.js 16.5, React 19.3, Tailwind CSS 4.3,
Vitest 5.1, Playwright 1.66 (Chromium headless shell), `apps/web` on
http://localhost:3000; backend (main, incl. Stage 3) on
http://localhost:4000 against embedded PostgreSQL 19 (local sandbox only;
migrations applied with `prisma migrate deploy`, roles per
`infrastructure/db-roles.sql`, app as `saas_app` NOBYPASSRLS; Prisma engines
fetched via npmmirror after binaries.prisma.sh ECONNRESET; local
`AUTH_RATE_LIMIT_MAX` raised for the journey, dev console mailer).

**Unit/build:** typecheck clean (strict); `npm test` **8/8 passed** (money
paise↔rupees, error-envelope mapping incl. nested variant fields,
slug/password/email rules); production build passes, 15 routes.
Intercepted-API Playwright journey **1/1 passed** (test-only fixtures,
labelled in spec).

**Live journey (`apps/web/e2e/live-journey.spec.ts`, no route
interception): 1/1 passed, 19 step groups** — register → onboarding;
slug reserved/invalid/available; store created DRAFT + verification
banner; draft store public 404; resend + verify via logged mail link;
session restore, logout, bad-login rejection, login; product create DRAFT
with variant; edit + publish; store publish → public storefront list +
detail; dashboard counts; pagination (22 products, page 2) + status
filter; own-slug availability; invitations create/list/revoke; accept as
STAFF; STAFF RBAC (no delete/store-settings/team UI; API delete/store
PATCH/invite/list 403); ADMIN cannot invite (UI notice + API 403);
tenant isolation (second merchant product GET/PATCH/DELETE 404, empty
list, slug taken); unpublish → public product 404; delete product;
forgot/reset via logged link, old password rejected, relogin with new
password.

**Mismatches found:** no frontend/backend contract mismatches in Stages
1–2 flows. Test-selector issues in the new live spec were fixed during
the run (strict-mode locators, token extraction per recipient). One
docs-merge issue was found and fixed before pushing: the first PR #7 doc
versions predated Stage 3 and would have reverted Agent 2's Stage 3
sections; docs were rebased onto current main and Agent 1 sections
reapplied on top.

**Limitations:** Stage 3 catalogue UI (categories, variant CRUD/inventory,
wholesale pricing, search, image metadata) is not built yet — next
increment. Screenshots exist locally (`apps/web/docs/screenshots/`) but
PNG binaries are not in the snapshot commit. Live run used embedded
Postgres 19 + console mailer locally; production mail/Postgres versions
remain Agent 2 caveats above.

## 2026-12-23 — Agent 1 (frontend): Stage 3 catalogue UI + live integration

Base: `main` at `e1604b6` (PR #7 merge; includes Backend Stage 4 commerce
PR #8 — read for compatibility, Stage 4 UI not in this increment). Backend
Stage 5 hardening (PR #9) merged to `main` during this increment; docs were
rebased onto it before pushing (Stage 5 sections preserved, Agent 1
sections restored where that merge had reverted them, our ADR renumbered
to ADR-022). Live run below was against the e1604b6 backend (4 migrations).
Environment: Node v24.22.1, Next.js 16.5, React 19.3, Tailwind CSS 4.3,
Vitest 5.1, Playwright 1.66 (Chromium), `apps/web` production build on
http://localhost:3000; backend (current `main`) on http://localhost:4000
against embedded PostgreSQL 19 (local sandbox only; fresh `saas_stage3`
database, roles per `infrastructure/db-roles.sql`, all 4 migrations applied
with `prisma migrate deploy`, app as `saas_app` NOBYPASSRLS, dev console
mailer, local `AUTH_RATE_LIMIT_MAX` raised for the journey).

**Unit/build:** typecheck clean (strict); `npm test` **19/19 passed**
(8 previous + 11 new catalogue tests: category tree/orphans/cycles/
descendants/path, pricing display for RETAIL/WHOLESALE/BOTH/ENQUIRY_ONLY,
variant wholesale override + cap, wholesale ≤ retail, MOQ, https-only image
URLs, movement labels/deltas); production build passes (17 app routes excl. `_not-found`, incl.
`/dashboard/categories`). Intercepted-API Playwright journey **1/1 passed**,
extended with category create + assignment, wholesale/MOQ display and
merchant search match/no-match/clear (test-only fixtures, labelled in spec).

**Live journeys (`apps/web/e2e/live-journey.spec.ts`, no route
interception): 2/2 passed** — the Stages 1–2 journey still passes
(**19 step groups**, unchanged) plus the new Stage 3 catalogue journey
(**13 step groups**): register + published store; category create
root/child/draft + edit (nested tree, level/slug shown); product create with
category assignment + wholesale/MOQ + variant wholesale; enquiry-only
product create; merchant search + category filter; wholesale > retail
blocked client-side; variant create/edit/delete + stock adjustment
7 → 12 (RESTOCK) + ledger showing INITIAL +7 and RESTOCK +5; image metadata
add/edit-alt/delete + http URL rejected; storefront category browse/filter
(draft category hidden), public search, wholesale/MOQ display, enquiry-only
with no buy price, primary image alt; public draft/unknown category filter
returns empty; category delete via UI + delete-unassigns-products verified
via API; RBAC STAFF (categories read-only UI, create/patch/delete category
403, variant/image delete 403, stock adjustment allowed); tenant isolation
(second merchant category/variant/movements/image access and cross-tenant
category assignment/parent all 404).

**Mismatches found:** no frontend/backend contract mismatches in Stage 3
flows. Test-selector strict-mode issues in the new live spec were fixed
during the run (exact labels/cell role). One scope clarification, not a
mismatch: **the contract has no quantity price tiers** — only a single
wholesale price + `minOrderQty` — so no tier UI was built; adding tiers
needs a contract change through the shared process.

**Limitations:** image binary upload does not exist (metadata/https URLs
only, by contract); enquiry CTA is presentational (no enquiry submission
endpoint in the contract); Stage 4 commerce UI (cart/checkout/orders) not
built in this increment; screenshots exist locally
(`apps/web/docs/screenshots/07–08`) but PNG binaries are not in the snapshot
commit; live run used embedded Postgres 19 + console mailer locally.

## Integration status

Stages 1–2 frontend ↔ backend integration **verified live** (PR #7, merged
`e1604b6`). Stage 3 catalogue UI **verified live** as above on
`frontend-dev`, pending PR review/merge. Stage 4/5 backend is on `main`;
their UI is the next candidate increment.

## 2026-12-23 — Agent 1 (frontend): Stage 4/5 commerce UI + live integration

Base: `main` at `fb0a546` (PR #10 merge; backend Stages 4+5 included).
Note on docs: merging PR #10 required the shared docs on `main` to take the
main (Agent 2) versions, dropping Agent 1's Stage 1–3 sections from
`agent-progress.md`, `architecture-decisions.md` and this report; those
sections are restored in this increment on top of the current main docs
(ADR-003 resolution addendum + ADR-022, Stages 1–2 and Stage 3 sections
above), plus the Stage 4/5 results below. Environment: Node v24.22.1,
Next.js 16.5, React 19.3, Tailwind CSS 4.3, Vitest 5.1, Playwright 1.66
(Chromium), `apps/web` production build on http://localhost:3000; backend
(current `main`) on http://localhost:4000 against embedded PostgreSQL 19
(local sandbox only; fresh `saas_stage45` database, roles per
`infrastructure/db-roles.sql`, all 5 migrations applied with
`prisma migrate deploy`, app as `saas_app` NOBYPASSRLS, dev console
mailer, local `AUTH_RATE_LIMIT_MAX` raised, local
`PAYMENT_ENCRYPTION_KEY` generated for the run; no local `.env`/secrets
committed).

**Unit/build:** typecheck clean (strict); `npm test` **34/34 passed**
(19 previous + 15 new commerce tests: order state machine + RBAC
transitions, webhook-polling rule, add-to-cart pricing-rule mirror
(enquiry/wholesale/MOQ), GSTIN/pincode/phone mirrors, GST percent↔bps,
Razorpay key-mode + config validation); production build passes (25 app
routes excl. `_not-found`, incl. cart/checkout/track/tracking, dashboard
orders/customers/payments). Intercepted-API Playwright journey **1/1
passed**, extended with guest cart → COD checkout → tracking, merchant
order confirm, customer create, and payments config save (masked key +
webhook URL, secret never rendered) — test-only fixtures, labelled in spec.

**Live journeys (`apps/web/e2e/live-journey.spec.ts`, no route
interception): 3/3 passed** — Stages 1–2 (**19 step groups**) and Stage 3
(**13 step groups**) regressions still pass, plus the new Stage 4/5
commerce journey (**22 step groups**): register + published store;
catalogue setup incl. GST `taxRateBps` (BOTH/WHOLESALE/ENQUIRY_ONLY/
RETAIL); retail add-to-cart with backend GST totals (2 × ₹999 + 18% =
₹2,357.64); cart quantity update re-resolving totals; ONLINE checkout
without gateway config surfacing `PAYMENT_NOT_CONFIGURED`; COD checkout →
confirmation/tracking pending with backend total; tracking token-gated
(wrong token 404, track form works); wholesale MOQ/type enforced in UI
with backend wholesale price; enquiry-only excluded from cart + stock
shortage surfaced; API pricing rules 400, oversell checkout 409,
idempotent replay 200 with null tracking token; wholesale MANUAL checkout
with GSTIN; merchant orders list/filter/detail/confirm + invalid
transition 409; customers list/search/create/detail-edit/block +
duplicate email 409 (checkout-created customer visible); payments config
save (masked key, webhook URL, secret never shown) + delete + re-save;
webhook invalid signature 400; ONLINE order with fake test keys stays
`PENDING_PAYMENT` (provider failure surfaced, never marked paid
client-side); refund with no captured payment 409; cart re-pricing from
backend + unpublished line unavailable/excluded from totals; dashboard
orders/customers/pending counts + expiry sweep trigger; STAFF RBAC (ship
allowed; payments config, customer delete, sweep, cancel, deliver 403;
no Payments nav); ADMIN RBAC (payments config 403 — OWNER only; deliver
allowed); tenant isolation (cross-tenant order/customer/refund 404, empty
lists).

**Mismatches / gaps found (reported, not silently changed):**
(1) `product.taxRateBps` and `store.gstin` are settable in the backend and
documented as Stage 4 additive fields in `api-contract.md`, but
`openapi.yaml` create/update schemas omit them — frontend sends them per
the contract text; Agent 2 to align OpenAPI. (2) ONLINE checkout provider
failure returns 502 with no order/tracking token in the body: the order
exists `PENDING_PAYMENT`, but the guest cannot reach the tracking page or
payment re-initiation until they retry checkout with the same
idempotency key (which replays the order with `trackingToken: null`).
Frontend surfaces this and retries with the same key; a contract addition
(order + tracking token on the 502, or token re-issue) would close the
gap. (3) Orders list `status` filter enum in OpenAPI omits `REFUNDED`
although it is a valid order status; frontend offers it and the backend
accepts it (verified live via filter use for other statuses; REFUNDED
filter itself untested as no captured payment exists locally).

**Limitations:** live Razorpay payment + webhook confirmation **not**
verified — no merchant Razorpay test account is available in this
environment, so ONLINE was verified up to provider-order initiation
failure with fake test keys (order correctly stays pending) and invalid
webhook signature rejection. Checkout.js widget rendering against a real
provider order, `payment.captured` confirmation, and refund settlement
remain to verify with a Razorpay test account + a reachable webhook URL
(platform domain). No customer accounts/discounts/shipping/quantity
tiers/enquiry submission (not contracted). Screenshots remain local only.

## Integration status (updated 2026-12-23, Agent 1)

Frontend ↔ backend integration is live-verified for Stages 1–5 UI against
the real API (3 live journeys, 19 + 13 + 22 step groups, above), except
live Razorpay confirmation as noted. The Stage 1 note above ("frontend not
scaffolded") is historical.
