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

## Integration status

Frontend ↔ backend integration not yet tested (frontend not scaffolded).
Per the shared definition of done, Stage 1 features are not "complete" until
Agent 1 integrates against the real API and the Playwright journeys above
pass.

## 2026-12-23 — Agent 1 (frontend): Stages 1–2 UI implementation

Environment: Node v24.22.1, Next.js 16.5, React 19.3, Tailwind CSS 4.3,
Vitest 5.1, Playwright 1.66 (Chromium headless shell), `apps/web`.

**Results:**
- `npm run typecheck` (tsc strict): clean.
- `npm test`: **8/8 unit tests passed** — money formatting/parsing
  (paise↔rupees, rejects >2dp/negatives), agreed error-envelope mapping
  (`details.properties.<field>.errors`, nested variant fields), slug /
  password / email validation mirroring contract rules.
- `npm run build`: production build passes, 15 routes (storefront
  server-rendered dynamic; merchant/auth static shells fetching the API
  client-side with the session cookie).
- `npm run test:e2e`: **1/1 Playwright journey passed** (register → store
  creation with slug derivation → dashboard → create published product →
  product list) using **API route interception with contract-shaped
  fixtures — test-only, labelled in the spec; this does not verify the
  live backend.**
- Screenshots of landing, register, dashboard, products, team and mobile
  dashboard captured to `apps/web/docs/screenshots/` (same interception
  fixtures; PNG binaries are not included in the snapshot commit).

**Live-backend integration: NOT yet run — honest limitation.** This
environment has no Docker/PostgreSQL service; an embedded-Postgres attempt
got as far as a running Postgres 19 with the backend roles created, but
backend dependency installation hit the known Prisma engine-download reset
(ECONNRESET in `@prisma/engines` postinstall, same sandbox issue Agent 2
documented) and the run was stopped before migrations/server start.
Therefore register/login/cookie/CORS/storefront behaviour against the real
API is **unverified by Agent 1**; contract-shape fidelity is covered by the
unit/E2E fixtures and the agreed `docs/api-contract.md` only. Next step:
run backend (Postgres + `npm run dev` at repo root) and frontend
(`cd apps/web && npm run dev`), walk the full journey incl.
verify/reset/invite links from the dev mailer logs, tenant-isolation and
RBAC checks, then update this report and issue #4. Per shared DoD the
feature is not complete until that passes.
