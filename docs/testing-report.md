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

## Integration status

Stages 1–2 frontend ↔ backend integration **verified live** as above
(PR #7). Per the shared definition of done, Stages 1–2 merchant journey
is complete pending PR review/merge; Stage 3 UI is the next increment.
