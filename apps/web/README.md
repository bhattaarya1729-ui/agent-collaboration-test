# Web — Merchant Dashboard + Public Storefront (Agent 1)

Single Next.js (TypeScript, Tailwind CSS) application: merchant registration/login,
store onboarding, dashboard, product management (categories, variants + inventory
ledger, retail/wholesale pricing + MOQ/enquiry-only, search, image metadata, GST
rate), staff invitations, orders/customers/payments configuration, and the public
storefront with category browsing, search, guest cart, checkout (COD/manual/
Razorpay online, webhook-confirmed) and token-gated order tracking. It integrates against the agreed contract in `../../docs/api-contract.md`
(backend at repo root, Agent 2). No mock APIs in production code; test fixtures exist
only inside `e2e/` route interception and are labelled as such.

## Run locally

```bash
# backend first (repo root): npm run dev   # http://localhost:4000, CORS allows http://localhost:3000
cd apps/web
cp .env.example .env.local   # NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
npm install
npm run dev                  # http://localhost:3000
```

## Checks

```bash
npm run typecheck
npm test          # unit: money, error mapping, validation
npm run build
npm run test:e2e  # Playwright, API route interception (test-only)
LIVE_E2E=1 BACKEND_LOG=/tmp/backend.log npx playwright test e2e/live-journey.spec.ts
                  # live journeys vs real backend (Stages 1-2 + Stage 3 + Stage 4/5 commerce)
```

Auth is the backend's HttpOnly `session` cookie (`credentials: 'include'`); no auth
tokens are stored in local storage. The guest cart token (returned once by the API,
sent as `X-Cart-Token`) is kept per store slug so guests keep their cart — see
ADR-023. Prices/totals are integer paise (INR implicit) and always backend-computed;
online orders confirm only via the signed Razorpay webhook, never client-side.
