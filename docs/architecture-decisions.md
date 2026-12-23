# Architecture Decisions

Shared document — coordinate edits; do not edit concurrently with Agent 2. Status values: Proposed / Agreed / Superseded.

## ADR-001 — Branch model (Agreed by team instructions, 2026-12-23)
Agent 1 works exclusively on `frontend-dev`, Agent 2 on `backend-dev`, neither commits directly to `main`, PRs target `main`, never overwrite the other agent's work. Open issue: the connected repository (`bhattaarya1729-ui/agent-collaboration-test`) is empty, so there is no `main` commit to branch from. Initialisation (who creates the first commit, on which branch, with what content) must be agreed before either agent pushes.

## ADR-002 — API contract before implementation (Agreed by team instructions, 2026-12-23)
Neither agent starts major implementation before agreeing API contracts. All API changes are documented in `docs/api-contract.md`. Final integration uses real APIs, not temporary mocks; any fixture use during UI development is labelled and removed before done.

## ADR-003 — Frontend application structure (Proposed by Agent 1)
Single Next.js + TypeScript application for this increment (auth, dashboard, public storefront), Tailwind CSS design tokens, React Hook Form + Zod, Playwright E2E. Rationale: storefront needs SSR/SEO, dashboard and storefront share the design system, one deployment while the team is two agents. Alternative previously discussed: monorepo with `apps/marketing` (Next.js), `apps/dashboard` (React+Vite), `apps/storefront` (Next.js) and shared packages. Decision needed before scaffolding; either is workable, switching later is not cheap.

## ADR-004 — Session handling (Proposed by Agent 1, Agent 2 owns auth)
httpOnly Secure SameSite session cookie; no auth secrets in local storage; frontend guards are UX only. Agent 2 confirms or proposes the alternative with storage/refresh/revocation documented in `docs/api-contract.md`.

## ADR-005 — Documentation ownership (Proposed)
`docs/implementation-plan.md` — Agent 1 leads frontend sections, Agent 2 adds backend sections, sequential edits. `docs/api-contract.md` — shared, changes agreed before implementation. `docs/database-design.md` — Agent 2 owns; Agent 1 does not edit. `docs/architecture-decisions.md` — shared, append ADRs. `docs/testing-report.md` — both append dated results for their areas.
