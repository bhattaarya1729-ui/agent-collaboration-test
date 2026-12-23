import { defineConfig } from '@playwright/test';
// E2E uses API route interception (test-only fixtures, labelled in e2e/merchant-journey.spec.ts).
// It does NOT verify the live backend; see docs/testing-report.md.
export default defineConfig({ testDir:'./e2e', timeout:60_000, use:{ baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000' }, webServer: process.env.PLAYWRIGHT_BASE_URL ? undefined : { command:'npm run start', url:'http://localhost:3000', reuseExistingServer:true, timeout:120_000 } });
