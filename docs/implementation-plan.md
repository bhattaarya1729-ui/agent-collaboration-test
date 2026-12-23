# Implementation Plan — Frontend (Agent 1)

Status: **awaiting Agent 2 API contract. No major implementation started.**
Branch: `frontend-dev` (Agent 1). Agent 2: `backend-dev`. Neither commits to `main`.

## Repository inspection (2026-12-23)

Connected GitHub account: `bhattaarya1729-ui`. The only repository created for this collaboration and matching the connected SaaS repository description is **`bhattaarya1729-ui/agent-collaboration-test`**, created 2026-12-23, public, size 0.

Inspection result: **the repository is empty** — GitHub returns "Git Repository is empty" for the default branch reference. There is no existing frontend application, no dependencies, no conventions, no `apps/*` or `packages/*`, no Prisma schema, no OpenAPI spec, and no Agent 2 backend code to inspect yet. No other repository under the account contains e-commerce/merchant/storefront/Prisma work (searched 2026-12-23).

Consequences:
- Nothing exists to recreate or overwrite; equally, no architecture has been agreed in code yet.
- `frontend-dev` cannot be branched from `main` until the repository has an initial commit. Initialisation approach needs agreement (see Blockers) because "never commit directly to `main`" conflicts with an empty repository.
- Frontend stack and structure below are **proposals for agreement**, not existing conventions.

## Objective — merchant journey

1. Merchant registration → 2. Merchant login → 3. Store creation → 4. Merchant dashboard → 5. Product management (list/create/edit/delete, publish) → 6. Public storefront showing published products + product detail.

Out of scope for this increment: checkout, payments, orders, wholesale pricing, custom domains, analytics, staff, billing. The design/navigation must not block them later.

## Proposed frontend architecture (for agreement)

- TypeScript throughout. One frontend application for this increment is preferable to three apps until the monorepo decision is made: merchant auth + dashboard + public storefront routes in a single Next.js app gives SSR/SEO for the storefront, shared design system, and one deployment. If Agent 2 / product prefer the earlier `apps/marketing` + `apps/dashboard` (Vite) + `apps/storefront` split, that decision must be recorded in `docs/architecture-decisions.md` before scaffolding — recreating structure later is the expensive path.
- Tailwind CSS with design tokens (below). React Hook Form + Zod for forms, sharing schemas with the backend where the contract allows. Playwright for E2E; component/unit tests with the framework's standard runner.
- API access through one typed client module: base URL from environment, credentials included for session cookie, central 401/403 handling, normalised errors. No component invents its own fetch shape. No auth secrets in local storage; no hardcoded merchant/store IDs; frontend route guards are UX only, never security.
- No mock APIs presented as production. If UI work proceeds before the contract, data comes from clearly named fixtures behind the same client interface, labelled in code and in this plan, and replaced by real integration before done.

## Screen and component specifications

### Navigation / IA
- Public: storefront `/{storeSlug}` (or subdomain later), product `/{storeSlug}/products/{productSlug}`, merchant Login, Register.
- Merchant (authenticated): Dashboard overview, Products, Product new/edit, Store settings (minimal: name/description), Logout. Sidebar on desktop, bottom/top bar with menu on mobile; navigation structure must accommodate Orders, Customers, Settings later without redesign.
- A merchant with no store is routed to Store creation after login/registration; a merchant with a store lands on Dashboard. This decision comes from the session/store response, never from client-stored IDs.

### Screens
1. **Register** — name, email, password (+ confirmation if contract requires). Inline validation, password rules shown before submit, duplicate-email error from API mapped to the email field, loading state on submit, link to Login. Success → Store creation (or email-verification state if contract requires it).
2. **Login** — email, password, invalid-credentials error that does not reveal which field failed, session-expired notice when redirected from a protected page, link to Register.
3. **Store creation** — store name, slug/subdomain with live availability check (debounced, cancellable), optional description, currency if contract requires it. Slug rules and reserved words come from the contract. Success → Dashboard with a "store created" confirmation and the public storefront URL.
4. **Dashboard overview** — store name/status, public storefront link, product counts by status (published/draft), recent products, primary CTA "Add product", empty state guiding to first product. No invented metrics: every number comes from the API.
5. **Product listing** — table on desktop / cards on mobile; search, status filter, pagination per contract; row actions Edit, Publish/Unpublish, Delete (confirmation dialog naming the product); empty states for "no products yet" vs "no results for this filter"; loading skeletons; error state with retry.
6. **Product create/edit** — name, description, price (currency-aware input; amount sent per contract, e.g. minor units), SKU if in contract, stock quantity if in contract, status (draft/published), image (upload or URL — contract decision). Validation mirrors shared Zod schema; unsaved-changes warning on navigation; save states (saving/saved/error) explicit.
7. **Public storefront** — store header (name, description), grid of **published products only** (backend-enforced), product image/name/price, empty state when nothing is published, unknown-store 404 page. Fast on mobile; server-rendered for SEO/sharing.
8. **Product detail (public)** — image, name, description, price, stock/availability if contract exposes it, back to storefront. Draft/archived products return 404 publicly.

### Components / design system
Tokens: colour (OKLCH-based palette, semantic surface/text/border/accent/danger/success), typography scale with fluid `clamp()` sizes, 4/8px spacing, radius, elevation, motion duration/easing tokens. Components: Button (primary/secondary/danger/ghost, loading), Input/Textarea/Select with label, hint and error text, Checkbox/Switch, Card, Table, Pagination, Dialog (focus-trapped, Esc, return focus), Toast/notification, Badge (product status), Skeleton, EmptyState, ErrorState, PageHeader, Sidebar/Topbar. Professional, modern SaaS language; no generic template look; motion only for feedback/orientation and always respecting `prefers-reduced-motion`.

### Responsive, accessibility, states
Intentional mobile layouts (not compressed desktop): product table becomes cards, sidebar becomes menu, forms single-column with large touch targets. WCAG 2.2 AA: keyboard operation, visible focus, labelled controls, error summary + field errors, contrast-checked tokens, status never conveyed by colour alone. Every data screen specifies loading, empty, error and success states before implementation.

## Stages

1. **Contract agreement (current stage):** this plan + `docs/api-contract.md` proposal → Agent 2 confirms/amends → incompatibilities resolved and documented.
2. **Foundation:** scaffold agreed structure on `frontend-dev`, tokens + primitives with component tests, app shell/navigation, typed API client against agreed contract.
3. **Auth + onboarding:** register, login, session handling, store creation. E2E: registration → store creation → dashboard.
4. **Products:** listing, create, edit, delete, publish/unpublish. E2E: create draft → publish → visible on storefront; delete → gone.
5. **Storefront:** public listing + detail, unknown-store and empty states. E2E: published visible, draft not visible, tenant isolation (store A products never appear on store B).
6. **Hardening:** accessibility checks, responsive passes, error/empty/loading audit, screenshots, testing report, PR `frontend-dev` → `main`.

## Blockers / dependencies on Agent 2

- Confirm `agent-collaboration-test` is the intended shared repository (or name the correct one), and agree empty-repository initialisation given the no-direct-`main` rule.
- API contract responses to `docs/api-contract.md`: auth/session mechanism, store/tenant resolution, product fields and status model, image handling, error format, pagination.
- `docs/database-design.md` is Agent 2-owned; frontend needs only the resulting contract, not schema control. Prisma schema/migrations will not be touched by Agent 1.
