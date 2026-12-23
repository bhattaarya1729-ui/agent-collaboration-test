# SaaS Backend — Stages 1–2 (Merchant Journey + Identity Hardening)

Backend for the multi-tenant e-commerce SaaS. Owner: Agent 2 (backend, database,
security, infrastructure). Branch: `backend-dev`. Frontend (Agent 1) integrates
against [docs/api-contract.md](docs/api-contract.md) / [docs/openapi.yaml](docs/openapi.yaml).

**Stack:** Node.js ≥20, TypeScript (strict), Express 5, PostgreSQL + Prisma 7
(driver adapter `@prisma/adapter-pg`), Zod 4, Argon2id, Vitest + Supertest.

**Scope:** merchant register/login/logout/me, email verification, password
reset, staff invitations, RBAC (OWNER/ADMIN/STAFF), one store per tenant
(create/get/update + slug availability/reserved words), product CRUD with
variants, public storefront retrieval (published only), health check.
Tenant isolation via app-level scoping **and** PostgreSQL Row-Level Security.
Mail uses a dev-only console transport (logs links, delivers nothing) — a
real provider must be configured before production (see `.env.example`).

## Local development

Prerequisites: Node ≥20, PostgreSQL (16+ locally; 18 in Docker/production).

```bash
# 1. Database (Docker option)
docker compose up -d            # Postgres 18 + roles from infrastructure/db-roles.sql
#    …or use an existing Postgres and create the roles manually:
#    psql -U postgres -f infrastructure/db-roles.sql
#    createdb -O saas_migrator saas_dev && createdb -O saas_migrator saas_test

# 2. Configure
cp .env.example .env            # adjust if your Postgres differs

# 3. Install, generate client, migrate, seed (demo data)
npm install
npm run prisma:generate
npm run prisma:migrate          # prisma migrate deploy (DIRECT_URL / migrator role)
npm run prisma:seed             # demo@example.com / demo-password-123 (demo only)

# 4. Run
npm run dev                     # http://localhost:4000, GET /health
```

## Tests

Integration tests run against a **real PostgreSQL** (`saas_test` database,
recreated + migrated by `tests/global-setup.ts`):

```bash
npm test          # Vitest + Supertest, 24 tests
npm run typecheck # tsc --noEmit (strict)
```

See [docs/testing-report.md](docs/testing-report.md) for coverage and results.

## Environment variables

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` / `test` / `production` (Secure cookie in production) |
| `PORT` | HTTP port (default 4000) |
| `DATABASE_URL` | Runtime DB connection — **restricted `saas_app` role, NOBYPASSRLS** |
| `DIRECT_URL` | Migration DB connection — `saas_migrator` owner role (Prisma CLI only) |
| `CORS_ORIGINS` | Comma-separated allowlisted browser origins |
| `SESSION_TTL_DAYS` | Absolute session lifetime (default 30) |
| `AUTH_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_WINDOW_MS` | Auth endpoint rate limit |

## Security model (summary)

- Tenant identity comes only from the session's server-side membership — client
  tenant ids are never read (strict schemas reject unknown fields).
- Every tenant-scoped query runs in `withTenantTx`, which sets transaction-local
  `app.tenant_id`; RLS policies (ENABLE + FORCE, fail-closed) enforce isolation
  again at the database layer. Runtime role is `NOBYPASSRLS`.
- Opaque session tokens (32 random bytes), only SHA-256 hashes stored; HttpOnly
  `SameSite=Lax` cookie, rotation on login, revocation on logout.
- Argon2id password hashing; generic auth errors (no account enumeration).
- Money is integer paise end to end; floats rejected at validation.
- Cross-tenant access returns 404, never 403 (no existence leak).

Details: [docs/database-design.md](docs/database-design.md),
[docs/architecture-decisions.md](docs/architecture-decisions.md),
[docs/implementation-plan.md](docs/implementation-plan.md).
