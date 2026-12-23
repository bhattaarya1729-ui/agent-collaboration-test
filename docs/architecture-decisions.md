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

### ADR-003 — Frontend application structure (RESOLVED 2026-12-23: single Next.js app at `apps/web`)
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

**Resolution (2026-12-23, Aarya's decision, Agent 1 implemented):** single
Next.js + TypeScript app at **`apps/web`** (own `package.json`, Tailwind CSS
design tokens, Playwright E2E, Vitest unit tests); backend remains the
single package at the repo root (ADR-006 unchanged). Marketing/dashboard/
storefront split and shared packages are deferred until a concrete need
appears; `apps/web` is the seam if that day comes. Frontend origin
`http://localhost:3000` is already in backend `CORS_ORIGINS` /
`APP_BASE_URL`, so cookie auth and emailed links work with no backend
change. Agent 1 confirms the Stage 2 contract additions (verification,
reset, RBAC, invitations, slug availability) as documented.
