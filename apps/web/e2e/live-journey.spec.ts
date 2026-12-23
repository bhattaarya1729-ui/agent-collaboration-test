import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import fs from "node:fs";

/**
 * LIVE integration journey — no route interception. Requires the real backend
 * on NEXT_PUBLIC_API_BASE_URL (default http://localhost:4000) with the dev
 * console mailer, and BACKEND_LOG pointing at the backend log file so
 * verify/reset/invite tokens can be read from the logged mail links.
 * Run: LIVE_E2E=1 BACKEND_LOG=/tmp/backend.log npx playwright test e2e/live-journey.spec.ts
 */
const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
const LOG = process.env.BACKEND_LOG ?? "/tmp/backend.log";
const run = Date.now().toString(36);
const owner = { name: "Live Owner", email: `owner-${run}@example.com`, password: "live-password-1", tenant: `Live Traders ${run}` };
const slug = `live-traders-${run}`;
const staffEmail = `staff-${run}@example.com`;
const adminEmail = `admin-${run}@example.com`;
const second = { name: "Second", email: `second-${run}@example.com`, password: "live-password-2", tenant: `Second ${run}` };

test.skip(process.env.LIVE_E2E !== "1", "live backend journey; set LIVE_E2E=1");
test.setTimeout(240_000);

function tokenFromLog(kind: string, afterIndex = 0): string {
  const log = fs.readFileSync(LOG, "utf8");
  const matches = [...log.matchAll(new RegExp(`${kind}\\?token=([A-Za-z0-9._-]+)`, "g"))];
  const m = matches.slice(afterIndex).at(-1) ?? matches.at(-1);
  if (!m) throw new Error(`no ${kind} token in backend log`);
  return m[1];
}
function tokenForEmail(kind: string, email: string): string {
  const log = fs.readFileSync(LOG, "utf8");
  const blocks = log.split("[dev-mail]").filter((b) => b.includes(`to=${email}`) && b.includes(`${kind}?token=`));
  const m = blocks.at(-1)?.match(new RegExp(`${kind}\\?token=([A-Za-z0-9._-]+)`));
  if (!m) throw new Error(`no ${kind} token for ${email} in backend log`);
  return m[1];
}
function countInLog(kind: string): number {
  const log = fs.readFileSync(LOG, "utf8");
  return [...log.matchAll(new RegExp(`${kind}\\?token=`, "g"))].length;
}
async function apiCall(ctx: APIRequestContext, method: string, path: string, body?: unknown) {
  const res = await ctx.fetch(`${API}/api/v1${path}`, {
    method,
    headers: { Origin: "http://localhost:3000", "Content-Type": "application/json" },
    data: body === undefined ? undefined : JSON.stringify(body),
  });
  let json: any = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status(), json };
}

test("live merchant journey against real API", async ({ page, browser }) => {
  const steps: string[] = [];
  const ok = (s: string) => { steps.push(s); console.log(`LIVE OK: ${s}`); };

  // --- Register (UI) ---
  const verifyBefore = countInLog("verify-email");
  await page.goto("/register");
  await page.getByLabel("Your name").fill(owner.name);
  await page.getByLabel("Business name").fill(owner.tenant);
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your store" })).toBeVisible();
  ok("register -> onboarding");

  // --- Slug availability: reserved, invalid, available (UI) ---
  await page.getByLabel("Store name").fill(owner.tenant);
  const slugInput = page.getByLabel("Store slug");
  await slugInput.fill("admin");
  await expect(page.getByText(/That slug is reserved/)).toBeVisible({ timeout: 10_000 });
  await slugInput.fill("Bad Slug!");
  await expect(page.getByText(/lowercase|hyphen/i).first()).toBeVisible();
  await slugInput.fill(slug);
  await expect(page.getByText(new RegExp(`/store/${slug} is available`))).toBeVisible({ timeout: 10_000 });
  ok("slug reserved/invalid/available");

  // Create as DRAFT first (public must 404), publish later from dashboard.
  await page.getByRole("button", { name: "Create store" }).click();
  await expect(page.getByRole("heading", { name: owner.tenant })).toBeVisible();
  await expect(page.getByText(/verify your email/i)).toBeVisible();
  ok("store created DRAFT, verification banner shown");

  // Draft store not public
  const pubDraft = await page.request.get(`${API}/api/v1/public/stores/${slug}`);
  expect(pubDraft.status()).toBe(404);
  ok("draft store public 404");

  // --- Resend verification + verify via logged link ---
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect(page.getByText(/verification|sent|check/i).first()).toBeVisible();
  await page.waitForTimeout(500);
  const verifyToken = tokenFromLog("verify-email", verifyBefore);
  await page.goto(`/verify-email?token=${verifyToken}`);
  await expect(page.getByText(/verified/i).first()).toBeVisible({ timeout: 10_000 });
  ok("resend + verify-email link");

  // --- Session restore + logout/login ---
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: owner.tenant })).toBeVisible();
  await expect(page.getByText(/verify your email/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill("wrong-password-1");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: owner.tenant })).toBeVisible();
  ok("session restore, logout, bad login rejected, login");

  // --- Product create DRAFT with variant (UI) ---
  await page.getByRole("link", { name: "Products", exact: true }).click();
  await page.getByRole("link", { name: /Add product|Add your first product/ }).first().click();
  await page.getByLabel("Product name").fill("Live Kurta");
  await page.getByLabel("SKU", { exact: true }).fill(`LIVE-${run}-1`);
  await page.getByLabel("Price (₹)").fill("999.50");
  await page.getByLabel("Description (plain text)").fill("Live integration product");
  // variant row if present
  const addVariant = page.getByRole("button", { name: /add variant/i });
  if (await addVariant.count()) {
    await addVariant.click();
    await page.getByLabel("Name", { exact: true }).last().fill("Medium");
    await page.getByLabel("SKU", { exact: true }).last().fill(`LIVE-${run}-1-M`);
    await page.getByLabel("Price (₹)").last().fill("999.50");
    await page.getByLabel("Stock").last().fill("7");
  }
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  await expect(page.getByText("Live Kurta")).toBeVisible();
  await expect(page.getByText(/₹999\.50|₹1,000|999/)).toBeVisible();
  ok("product create DRAFT with variant");

  // Draft product not public even after store publish (checked below), edit + publish via UI
  const row = page.locator("tr, li").filter({ hasText: "Live Kurta" }).first();
  await row.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Product name").fill("Live Kurta Edited");
  await page.getByLabel("Status").selectOption("PUBLISHED");
  await page.getByRole("button", { name: /Save|Update/ }).click();
  await expect(page.getByText("Live Kurta Edited")).toBeVisible();
  ok("product edit + publish");

  // Publish store from dashboard, storefront + detail
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.getByText("Published", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Publish store" }).click();
  await expect(page.getByRole("button", { name: "Unpublish store" })).toBeVisible();
  await page.goto(`/store/${slug}`);
  await expect(page.getByText("Live Kurta Edited")).toBeVisible();
  await page.getByText("Live Kurta Edited").first().click();
  await expect(page.getByRole("heading", { name: "Live Kurta Edited" })).toBeVisible();
  const productUrl = page.url();
  const productId = productUrl.split("/").at(-1)!;
  ok("store publish, storefront list + detail");

  // Dashboard counts
  await page.goto("/dashboard");
  await expect(page.getByText("Published", { exact: true }).first()).toBeVisible();
  ok("dashboard counts render");

  // --- Pagination + status filter: create 21 more via API (owner cookie from browser) ---
  const cookies = await page.context().cookies();
  const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
  const ownerApi = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${API}/api/v1${path}`, {
      method,
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: cookieHeader },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) as any };
  };
  for (let i = 0; i < 21; i++) {
    const r = await ownerApi("POST", "/products", { name: `Bulk ${i}`, sku: `BULK-${run}-${i}`, pricePaise: 1000 + i, status: i % 2 ? "PUBLISHED" : "DRAFT" });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
  }
  await page.goto("/dashboard/products");
  await expect(page.getByRole("button", { name: "Next" })).toBeEnabled();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Page 2 of 2")).toBeVisible();
  await expect(page.getByText("Live Kurta Edited")).toBeVisible();
  const statusSelect = page.getByLabel(/Status|Filter/).first();
  await statusSelect.selectOption("DRAFT");
  await expect(page.getByText("Bulk 0", { exact: true })).toBeVisible();
  await expect(page.getByText("Live Kurta Edited")).toHaveCount(0);
  ok("pagination + status filter (22 products)");

  // Taken slug check via API
  const taken = await ownerApi("GET", `/stores/slug-availability?slug=${slug}`);
  expect(taken.json.available).toBe(true); // own slug counts available
  ok("own slug availability");

  // --- Invitations: create STAFF + ADMIN, revoke one, accept staff ---
  await page.goto("/dashboard/settings/team");
  await page.getByLabel("Email").fill(staffEmail);
  await page.getByLabel("Role").selectOption("STAFF");
  const inviteBefore = countInLog("invitations/accept");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(staffEmail, { exact: true })).toBeVisible();
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Role").selectOption("ADMIN");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(adminEmail, { exact: true })).toBeVisible();
  // revoke admin invite, keep staff
  const adminRow = page.locator("li").filter({ hasText: adminEmail });
  await adminRow.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Revoke", exact: true }).last().click();
  await expect(page.getByText(adminEmail, { exact: true })).toHaveCount(0);
  ok("invitations create/list/revoke");

  await page.waitForTimeout(500);
  const inviteToken = tokenForEmail("invitations/accept", staffEmail);
  const staffCtx: BrowserContext = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await staffPage.goto(`/invitations/accept?token=${inviteToken}`);
  await staffPage.getByLabel(/Your name/).fill("Live Staff");
  await staffPage.getByLabel(/Password/).fill("staff-password-1");
  await staffPage.getByRole("button", { name: /Accept/ }).click();
  await expect(staffPage.getByText(/STAFF/).first()).toBeVisible({ timeout: 15_000 });
  ok("invitation accept as STAFF");

  // RBAC UI: staff has no Store settings/Team nav, no Delete on products
  await staffPage.goto("/dashboard/products");
  await expect(staffPage.getByText("Bulk 20", { exact: true })).toBeVisible();
  await expect(staffPage.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await expect(staffPage.getByRole("link", { name: "Store settings" })).toHaveCount(0);
  await expect(staffPage.getByRole("link", { name: "Team" })).toHaveCount(0);
  // RBAC API: staff delete product 403, store patch 403, invite 403/list 403
  const staffCookies = (await staffCtx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const staffApi = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${API}/api/v1${path}`, {
      method,
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: staffCookies },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) as any };
  };
  expect((await staffApi("DELETE", `/products/${productId}`)).status).toBe(403);
  expect((await staffApi("PATCH", "/stores/me", { name: "Hacked" })).status).toBe(403);
  expect((await staffApi("POST", "/invitations", { email: `x-${run}@example.com`, role: "STAFF" })).status).toBe(403);
  expect((await staffApi("GET", "/invitations")).status).toBe(403);
  ok("RBAC STAFF UI + API 403s");

  // ADMIN cannot invite: invite admin again, accept, API check
  await page.goto("/dashboard/settings/team");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Role").selectOption("ADMIN");
  const invite2Before = countInLog("invitations/accept");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(adminEmail, { exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  const adminToken = tokenForEmail("invitations/accept", adminEmail);
  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  await adminPage.goto(`/invitations/accept?token=${adminToken}`);
  await adminPage.getByLabel(/Your name/).fill("Live Admin");
  await adminPage.getByLabel(/Password/).fill("admin-password-1");
  await adminPage.getByRole("button", { name: /Accept/ }).click();
  await expect(adminPage.getByText(/ADMIN/).first()).toBeVisible({ timeout: 15_000 });
  const adminCookies = (await adminCtx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const adminInvite = await fetch(`${API}/api/v1/invitations`, {
    method: "POST",
    headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: adminCookies },
    body: JSON.stringify({ email: `y-${run}@example.com`, role: "STAFF" }),
  });
  expect(adminInvite.status).toBe(403);
  await adminPage.goto("/dashboard/settings/team");
  await expect(adminPage.getByText(/Only the owner can send/)).toBeVisible();
  ok("RBAC ADMIN cannot invite (UI + API)");

  // --- Tenant isolation: second merchant ---
  const secondCtx = await browser.newContext();
  const secondPage = await secondCtx.newPage();
  await secondPage.goto("/register");
  await secondPage.getByLabel("Your name").fill(second.name);
  await secondPage.getByLabel("Business name").fill(second.tenant);
  await secondPage.getByLabel("Email").fill(second.email);
  await secondPage.getByLabel("Password").fill(second.password);
  await secondPage.getByRole("button", { name: "Create account" }).click();
  await expect(secondPage.getByRole("heading", { name: "Create your store" })).toBeVisible();
  const secondCookies = (await secondCtx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const secondApi = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${API}/api/v1${path}`, {
      method,
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: secondCookies },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) as any };
  };
  expect((await secondApi("GET", `/products/${productId}`)).status).toBe(404);
  expect((await secondApi("PATCH", `/products/${productId}`, { name: "Stolen" })).status).toBe(404);
  expect((await secondApi("DELETE", `/products/${productId}`)).status).toBe(404);
  const secondList = await secondApi("GET", "/products");
  expect(secondList.json.pagination.total).toBe(0);
  const slugTaken = await secondApi("GET", `/stores/slug-availability?slug=${slug}`);
  expect(slugTaken.json).toMatchObject({ available: false, reason: "taken" });
  ok("tenant isolation cross-tenant 404 + slug taken");

  // --- Unpublish product -> public 404; delete product (owner UI) ---
  await page.goto("/dashboard/products");
  await page.getByLabel(/Status|Filter/).first().selectOption("PUBLISHED");
  const pubRow = page.locator("tr, li").filter({ hasText: "Live Kurta Edited" }).first();
  await pubRow.getByRole("button", { name: "Unpublish" }).click();
  await expect(page.getByRole("link", { name: "Live Kurta Edited" })).toHaveCount(0);
  const pubAfter = await page.request.get(`${API}/api/v1/public/stores/${slug}/products/${productId}`);
  expect(pubAfter.status()).toBe(404);
  await page.getByLabel(/Status|Filter/).first().selectOption("DRAFT");
  const draftRow = page.locator("tr, li").filter({ hasText: "Live Kurta Edited" }).first();
  await draftRow.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).last().click();
  await expect(page.getByRole("link", { name: "Live Kurta Edited" })).toHaveCount(0);
  ok("unpublish -> public 404, delete product");

  // --- Forgot/reset password via logged link, relogin, old password dead ---
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(owner.email);
  const resetBefore = countInLog("reset-password");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/sent|check|reset/i).first()).toBeVisible();
  await page.waitForTimeout(500);
  const resetToken = tokenFromLog("reset-password", resetBefore);
  await page.goto(`/reset-password?token=${resetToken}`);
  await page.getByLabel("New password").fill("live-password-new");
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(page).toHaveURL(/\/login/, { timeout: 15_000 });
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password").fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  await page.getByLabel("Password").fill("live-password-new");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("heading", { name: owner.tenant })).toBeVisible();
  ok("forgot/reset via logged link, old password dead, relogin");

  console.log(`LIVE JOURNEY PASSED ${steps.length} step groups: ${steps.join(" | ")}`);
  await staffCtx.close(); await adminCtx.close(); await secondCtx.close();
});
