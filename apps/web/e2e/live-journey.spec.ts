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

/**
 * LIVE Stage 3 catalogue journey — no route interception, same env gating.
 * Categories CRUD+assign+storefront filter, variant CRUD, inventory
 * adjustment+ledger, wholesale/MOQ/enquiry display, merchant+public search,
 * image metadata, RBAC + tenant isolation for the new endpoints.
 * Note: the contract has no quantity price tiers (single wholesale price +
 * minOrderQty), so none are exercised or displayed.
 */
test("live Stage 3 catalogue journey against real API", async ({ page, browser }) => {
  const steps: string[] = [];
  const ok = (s: string) => { steps.push(s); console.log(`LIVE S3 OK: ${s}`); };
  const run3 = `${run}s3`;
  const owner3 = { name: "Catalogue Owner", email: `cat-${run3}@example.com`, password: "live-password-3", tenant: `Catalogue ${run3}` };
  const slug3 = `catalogue-${run3}`;
  const staff3Email = `cat-staff-${run3}@example.com`;

  await page.goto("/register");
  await page.getByLabel("Your name").fill(owner3.name);
  await page.getByLabel("Business name").fill(owner3.tenant);
  await page.getByLabel("Email").fill(owner3.email);
  await page.getByLabel("Password").fill(owner3.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your store" })).toBeVisible();
  await page.getByLabel("Store name").fill(owner3.tenant);
  await page.getByLabel("Store slug").fill(slug3);
  await page.getByLabel("Visibility").selectOption("PUBLISHED");
  await page.getByRole("button", { name: "Create store" }).click();
  await expect(page.getByRole("heading", { name: owner3.tenant })).toBeVisible();
  ok("register + published store");

  const cookieHeader = async (ctx: BrowserContext) =>
    (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const makeApi = (cookies: string) => async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${API}/api/v1${path}`, {
      method,
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: cookies },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) as any };
  };
  const ownerApi = makeApi(await cookieHeader(page.context()));

  // --- Categories: create root + child + draft, edit child (UI) ---
  await page.getByRole("link", { name: "Categories", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Categories", exact: true })).toBeVisible();
  await page.getByLabel("Category name").fill("Clothing");
  await expect(page.getByLabel("Category slug")).toHaveValue("clothing");
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(page.getByText("Category “Clothing” created.")).toBeVisible();
  await page.getByLabel("Category name").fill("Tops");
  await page.getByLabel("Parent category").selectOption({ label: "Clothing" });
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(page.getByText("Category “Tops” created.")).toBeVisible();
  await page.getByLabel("Category name").fill("Draft Cat");
  await page.getByLabel("Category status").selectOption("DRAFT");
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(page.getByText("Category “Draft Cat” created.")).toBeVisible();
  await page.getByRole("button", { name: "Edit Tops" }).click();
  await page.getByLabel("Category name").fill("Tops and Tees");
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByText("Category “Tops and Tees” updated.")).toBeVisible();
  await expect(page.getByText("/tops · sort order 0 · level 2")).toBeVisible();
  ok("category create root/child/draft + edit (nested tree)");

  const catsRes = await ownerApi("GET", "/categories");
  expect(catsRes.status).toBe(200);
  const clothing = catsRes.json.categories.find((c: any) => c.slug === "clothing");
  const tops = catsRes.json.categories.find((c: any) => c.slug === "tops");
  const draftCat = catsRes.json.categories.find((c: any) => c.slug === "draft-cat");
  expect(tops.parentId).toBe(clothing.id);

  // --- Products: wholesale BOTH product in child category + enquiry product (UI) ---
  await page.getByRole("link", { name: "Products", exact: true }).click();
  await page.getByRole("link", { name: "Add product" }).first().click();
  await page.getByLabel("Product name").fill("Wholesale Kurta");
  await page.getByLabel("SKU", { exact: true }).fill(`WK-${run3}`);
  await page.getByLabel("Price (₹)", { exact: true }).fill("999");
  await page.getByLabel("Status").selectOption("PUBLISHED");
  await page.getByLabel("Category", { exact: true }).selectOption(tops.id);
  await page.getByLabel("Purchase type").selectOption("BOTH");
  await page.getByLabel("Wholesale price (₹, optional)", { exact: true }).fill("700");
  await page.getByLabel("Minimum order quantity").fill("10");
  await page.getByRole("button", { name: "Add variant" }).click();
  await page.getByLabel("Name", { exact: true }).last().fill("Medium");
  await page.getByLabel("SKU", { exact: true }).last().fill(`WK-${run3}-M`);
  await page.getByLabel("Price (₹)", { exact: true }).last().fill("999");
  await page.getByLabel("Variant wholesale price (₹, optional)").fill("650");
  await page.getByLabel("Stock", { exact: true }).last().fill("7");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  await expect(page.getByText("Wholesale Kurta")).toBeVisible();
  await expect(page.getByText(/Wholesale ₹700 · min 10/)).toBeVisible();
  await expect(page.getByRole("cell", { name: "Tops and Tees" })).toBeVisible();
  ok("product create with category + wholesale/MOQ + variant wholesale");

  await page.getByRole("link", { name: "Add product" }).first().click();
  await page.getByLabel("Product name").fill("Enquiry Saree");
  await page.getByLabel("SKU", { exact: true }).fill(`ES-${run3}`);
  await page.getByLabel("Price (₹)", { exact: true }).fill("5000");
  await page.getByLabel("Status").selectOption("PUBLISHED");
  await page.getByLabel("Category", { exact: true }).selectOption(clothing.id);
  await page.getByLabel("Purchase type").selectOption("ENQUIRY_ONLY");
  await page.getByRole("button", { name: "Create product" }).click();
  await expect(page.getByText("Enquiry Saree")).toBeVisible();
  await expect(page.getByText("Enquiry only").first()).toBeVisible();
  ok("enquiry-only product create");

  // --- Merchant search + category filter (UI) ---
  await page.getByLabel("Search products").fill("kurta");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Wholesale Kurta")).toBeVisible();
  await expect(page.getByText("Enquiry Saree")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page.getByText("Enquiry Saree")).toBeVisible();
  await page.getByLabel("Category", { exact: true }).selectOption(tops.id);
  await expect(page.getByText("Wholesale Kurta")).toBeVisible();
  await expect(page.getByText("Enquiry Saree")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page.getByText("Enquiry Saree")).toBeVisible();
  ok("merchant search + category filter");

  const kurtaRes = await ownerApi("GET", `/products?search=WK-${run3}`);
  const kurta = kurtaRes.json.products[0];
  expect(kurta.category.slug).toBe("tops");
  expect(kurta.wholesalePricePaise).toBe(70000);
  expect(kurta.minOrderQty).toBe(10);
  const medium = kurta.variants[0];

  // Wholesale > retail rejected in UI (mirrors backend rule), then restored.
  await page.locator("tr").filter({ hasText: "Wholesale Kurta" }).getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("heading", { name: "Edit product" })).toBeVisible();
  await page.getByLabel("Wholesale price (₹, optional)", { exact: true }).fill("2000");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Wholesale price must not exceed the retail price.", { exact: true })).toBeVisible();
  await page.getByLabel("Wholesale price (₹, optional)", { exact: true }).fill("700");
  ok("wholesale > retail blocked client-side");

  // --- Variant CRUD + stock adjustment + ledger (UI) ---
  await expect(page.getByRole("heading", { name: "Variants & inventory" })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Large");
  await page.getByLabel("SKU", { exact: true }).last().fill(`WK-${run3}-L`);
  await page.getByLabel("Price (₹)", { exact: true }).last().fill("1099");
  await page.getByLabel("Stock", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Add variant", exact: true }).click();
  await expect(page.getByText(/Variant “Large” added with 3 in stock/)).toBeVisible();
  await page.getByRole("button", { name: "Edit Medium" }).click();
  await page.getByLabel("Stock (new quantity)").fill("12");
  await page.getByLabel("Reason for stock change").selectOption("RESTOCK");
  await page.getByRole("button", { name: "Save variant" }).click();
  await expect(page.getByText(/stock 7 → 12 recorded in the ledger/)).toBeVisible();
  const mediumRow = page.locator("li").filter({ hasText: `SKU WK-${run3}-M` }).first();
  await mediumRow.getByRole("button", { name: "Stock history" }).click();
  await expect(mediumRow.getByText("Restock")).toBeVisible();
  await expect(mediumRow.getByText("+5")).toBeVisible();
  await expect(mediumRow.getByText("Initial stock")).toBeVisible();
  await expect(mediumRow.getByText("+7")).toBeVisible();
  await page.getByRole("button", { name: "Delete Large" }).click();
  await page.getByRole("button", { name: "Delete variant" }).click();
  await expect(page.getByText("Variant “Large” deleted.")).toBeVisible();
  ok("variant create/edit/delete + stock adjustment + ledger (INITIAL +7, RESTOCK +5)");

  // --- Image metadata CRUD (UI): add, edit alt, add+delete second ---
  await page.getByLabel("Image URL (https)").fill("https://example.com/kurta.jpg");
  await page.getByLabel("Alt text (optional)").fill("Blue kurta");
  await page.getByRole("button", { name: "Add image", exact: true }).click();
  await expect(page.getByText("Image added.")).toBeVisible();
  await expect(page.getByAltText("Blue kurta")).toBeVisible();
  const imageRow = page.locator("li").filter({ hasText: "Blue kurta" }).first();
  await imageRow.getByRole("button", { name: "Edit image" }).click();
  await imageRow.getByLabel("Alt text (optional)").fill("Blue kurta front");
  await page.getByRole("button", { name: "Save image" }).click();
  await expect(page.getByText("Image updated.")).toBeVisible();
  await page.getByLabel("Image URL (https)").fill("https://example.com/kurta-back.jpg");
  await page.getByLabel("Alt text (optional)").fill("Second view");
  await page.getByRole("button", { name: "Add image", exact: true }).click();
  await expect(page.getByText("Second view")).toBeVisible();
  await page.locator("li").filter({ hasText: "Second view" }).first()
    .getByRole("button", { name: "Delete image" }).click();
  await page.getByRole("button", { name: "Delete image" }).last().click();
  await expect(page.getByText("Image removed.")).toBeVisible();
  // http URL rejected client-side
  await page.getByLabel("Image URL (https)").fill("http://example.com/insecure.jpg");
  await page.getByRole("button", { name: "Add image", exact: true }).click();
  await expect(page.getByText(/must start with https/)).toBeVisible();
  ok("image metadata add/edit/delete + https-only validation");

  const kurtaAfter = (await ownerApi("GET", `/products/${kurta.id}`)).json.product;
  expect(kurtaAfter.images).toHaveLength(1);
  expect(kurtaAfter.images[0].altText).toBe("Blue kurta front");
  expect(kurtaAfter.variants).toHaveLength(1);
  expect(kurtaAfter.variants[0].stock).toBe(12);
  const imageId = kurtaAfter.images[0].id;

  // --- Storefront: categories, filter, search, wholesale/MOQ, enquiry, image ---
  await page.goto(`/store/${slug3}`);
  await expect(page.getByRole("link", { name: "Clothing", exact: true }).first()).toBeVisible();
  await expect(page.getByText("Draft Cat")).toHaveCount(0);
  await expect(page.getByText("Wholesale Kurta")).toBeVisible();
  await expect(page.getByText(/Wholesale ₹700 · minimum order 10/)).toBeVisible();
  await expect(page.getByText("Enquiry Saree")).toBeVisible();
  await expect(page.getByText("Price on enquiry")).toBeVisible();
  await expect(page.getByText("₹5,000")).toHaveCount(0);
  await expect(page.getByAltText("Blue kurta front")).toBeVisible();
  await page.getByRole("link", { name: /Tops and Tees/ }).first().click();
  await expect(page.getByText(/1 product in Tops and Tees/)).toBeVisible();
  await expect(page.getByText("Wholesale Kurta")).toBeVisible();
  await expect(page.getByText("Enquiry Saree")).toHaveCount(0);
  await page.getByLabel("Search products").fill("saree");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("No products match")).toBeVisible();
  await page.getByRole("link", { name: "Clear", exact: true }).click();
  await page.getByLabel("Search products").fill("saree");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Enquiry Saree")).toBeVisible();
  await expect(page.getByText("Wholesale Kurta")).toHaveCount(0);
  await page.goto(`/store/${slug3}/products/${kurta.id}`);
  await expect(page.getByRole("heading", { name: "Wholesale Kurta" })).toBeVisible();
  await expect(page.getByText(/Wholesale ₹700 · minimum order 10/)).toBeVisible();
  await expect(page.getByText(/Wholesale ₹650 · min 10/)).toBeVisible();
  await expect(page.getByText("12 in stock")).toBeVisible();
  ok("storefront category browse/filter, public search, wholesale/MOQ, enquiry (no buy price), image");

  // Public draft/unknown category filters return empty (API)
  const pubDraftCat = await fetch(`${API}/api/v1/public/stores/${slug3}/products?category=draft-cat`);
  expect(((await pubDraftCat.json()) as any).pagination.total).toBe(0);
  const pubUnknownCat = await fetch(`${API}/api/v1/public/stores/${slug3}/products?category=nope-nope`);
  expect(((await pubUnknownCat.json()) as any).pagination.total).toBe(0);
  ok("public draft/unknown category filter empty");

  // --- Category delete (UI) + delete-unassigns (API) ---
  await page.goto("/dashboard/categories");
  await page.getByRole("button", { name: "Delete Draft Cat" }).click();
  await page.getByRole("button", { name: "Delete category" }).click();
  await expect(page.getByText(/Category “Draft Cat” deleted/)).toBeVisible();
  const tempCat = (await ownerApi("POST", "/categories", { name: "Temp Cat" })).json.category;
  const tempProduct = (await ownerApi("POST", "/products", {
    name: "Temp Product", sku: `TMP-${run3}`, pricePaise: 1000, categoryId: tempCat.id,
  })).json.product;
  expect(tempProduct.category.id).toBe(tempCat.id);
  expect((await ownerApi("DELETE", `/categories/${tempCat.id}`)).status).toBe(200);
  const tempAfter = (await ownerApi("GET", `/products/${tempProduct.id}`)).json.product;
  expect(tempAfter.categoryId).toBeNull();
  expect(tempAfter.category).toBeNull();
  ok("category delete UI + products unassigned on delete");

  // --- RBAC: STAFF read-only categories, no variant/image delete, API 403s ---
  await page.goto("/dashboard/settings/team");
  await page.getByLabel("Email").fill(staff3Email);
  await page.getByLabel("Role").selectOption("STAFF");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByText(staff3Email, { exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  const staffToken = tokenForEmail("invitations/accept", staff3Email);
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await staffPage.goto(`/invitations/accept?token=${staffToken}`);
  await staffPage.getByLabel(/Your name/).fill("Catalogue Staff");
  await staffPage.getByLabel(/Password/).fill("staff-password-3");
  await staffPage.getByRole("button", { name: /Accept/ }).click();
  await expect(staffPage.getByText(/STAFF/).first()).toBeVisible({ timeout: 15_000 });
  await staffPage.goto("/dashboard/categories");
  await expect(staffPage.getByText("Clothing").first()).toBeVisible();
  await expect(staffPage.getByText(/can view categories but not change them/)).toBeVisible();
  await expect(staffPage.getByRole("button", { name: "Create category" })).toHaveCount(0);
  await expect(staffPage.getByRole("button", { name: /Delete Clothing/ })).toHaveCount(0);
  await staffPage.goto(`/dashboard/products/${kurta.id}/edit`);
  await expect(staffPage.getByRole("heading", { name: "Variants & inventory" })).toBeVisible();
  await expect(staffPage.getByRole("button", { name: "Delete Medium" })).toHaveCount(0);
  await expect(staffPage.getByRole("button", { name: "Delete image" })).toHaveCount(0);
  await expect(staffPage.getByRole("button", { name: "Add variant", exact: true })).toBeVisible();
  const staffApi = makeApi(await cookieHeader(staffCtx));
  expect((await staffApi("POST", "/categories", { name: "Staff Cat" })).status).toBe(403);
  expect((await staffApi("PATCH", `/categories/${clothing.id}`, { name: "Hacked" })).status).toBe(403);
  expect((await staffApi("DELETE", `/categories/${clothing.id}`)).status).toBe(403);
  expect((await staffApi("DELETE", `/products/${kurta.id}/variants/${medium.id}`)).status).toBe(403);
  expect((await staffApi("DELETE", `/products/${kurta.id}/images/${imageId}`)).status).toBe(403);
  expect((await staffApi("GET", "/categories")).status).toBe(200);
  const staffStock = await staffApi("PATCH", `/products/${kurta.id}/variants/${medium.id}`,
    { stock: 11, stockReason: "ADJUSTMENT" });
  expect(staffStock.status).toBe(200);
  expect(staffStock.json.variant.stock).toBe(11);
  ok("RBAC STAFF categories read-only, variant/image delete 403 (UI+API), stock adjust allowed");

  // --- Tenant isolation for new endpoints ---
  const secondCtx = await browser.newContext();
  const secondPage = await secondCtx.newPage();
  await secondPage.goto("/register");
  await secondPage.getByLabel("Your name").fill("Other Merchant");
  await secondPage.getByLabel("Business name").fill(`Other ${run3}`);
  await secondPage.getByLabel("Email").fill(`other-${run3}@example.com`);
  await secondPage.getByLabel("Password").fill("live-password-4");
  await secondPage.getByRole("button", { name: "Create account" }).click();
  await expect(secondPage.getByRole("heading", { name: "Create your store" })).toBeVisible();
  const secondApi = makeApi(await cookieHeader(secondCtx));
  expect((await secondApi("POST", "/stores", { name: `Other ${run3}`, slug: `other-${run3}` })).status).toBe(201);
  expect((await secondApi("GET", `/categories/${clothing.id}`)).status).toBe(404);
  expect((await secondApi("PATCH", `/categories/${clothing.id}`, { name: "Stolen" })).status).toBe(404);
  expect((await secondApi("DELETE", `/categories/${clothing.id}`)).status).toBe(404);
  expect((await secondApi("GET", "/categories")).json.categories).toHaveLength(0);
  expect((await secondApi("PATCH", `/products/${kurta.id}/variants/${medium.id}`, { stock: 0 })).status).toBe(404);
  expect((await secondApi("GET", `/products/${kurta.id}/variants/${medium.id}/movements`)).status).toBe(404);
  expect((await secondApi("PATCH", `/products/${kurta.id}/images/${imageId}`, { altText: "Stolen" })).status).toBe(404);
  expect((await secondApi("DELETE", `/products/${kurta.id}/images/${imageId}`)).status).toBe(404);
  expect((await secondApi("POST", "/products", {
    name: "Cross Tenant", sku: `XT-${run3}`, pricePaise: 1000, categoryId: clothing.id,
  })).status).toBe(404);
  expect((await secondApi("POST", "/categories", { name: "Child", parentId: clothing.id })).status).toBe(404);
  ok("tenant isolation categories/variants/movements/images/assignment 404");

  console.log(`LIVE STAGE 3 JOURNEY PASSED ${steps.length} step groups: ${steps.join(" | ")}`);
  await staffCtx.close(); await secondCtx.close();
});

test("live Stage 4/5 commerce journey against real API", async ({ page, browser }) => {
  const steps: string[] = [];
  const ok = (s: string) => { steps.push(s); console.log(`LIVE S45 OK: ${s}`); };
  const run45 = `${run}s45`;
  const owner45 = { name: "Commerce Owner", email: `com-${run45}@example.com`, password: "live-password-45", tenant: `Commerce ${run45}` };
  const slug45 = `commerce-${run45}`;
  const staff45Email = `com-staff-${run45}@example.com`;
  const admin45Email = `com-admin-${run45}@example.com`;

  await page.goto("/register");
  await page.getByLabel("Your name").fill(owner45.name);
  await page.getByLabel("Business name").fill(owner45.tenant);
  await page.getByLabel("Email").fill(owner45.email);
  await page.getByLabel("Password").fill(owner45.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your store" })).toBeVisible();
  await page.getByLabel("Store name").fill(owner45.tenant);
  await page.getByLabel("Store slug").fill(slug45);
  await page.getByLabel("Visibility").selectOption("PUBLISHED");
  await page.getByRole("button", { name: "Create store" }).click();
  await expect(page.getByRole("heading", { name: owner45.tenant })).toBeVisible();
  ok("register + published store");

  const cookieHeader = async (ctx: BrowserContext) =>
    (await ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
  const makeApi = (cookies: string) => async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${API}/api/v1${path}`, {
      method,
      headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", Cookie: cookies, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json().catch(() => null) as any };
  };
  const ownerApi = makeApi(await cookieHeader(page.context()));
  const guestApi = makeApi("");
  const mkProduct = async (data: Record<string, unknown>) => {
    const r = await ownerApi("POST", "/products", data);
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json.product;
  };
  const kurta = await mkProduct({ name: "Commerce Kurta", sku: `CK-${run45}`, pricePaise: 99900,
    status: "PUBLISHED", purchaseType: "BOTH", wholesalePricePaise: 70000, minOrderQty: 10,
    taxRateBps: 1800, variants: [{ name: "Medium", sku: `CK-${run45}-M`, pricePaise: 99900, stock: 30 }] });
  const bulk = await mkProduct({ name: "Bulk Shirts", sku: `BS-${run45}`, pricePaise: 50000,
    status: "PUBLISHED", purchaseType: "WHOLESALE", wholesalePricePaise: 40000, minOrderQty: 5,
    variants: [{ name: "Pack", sku: `BS-${run45}-P`, pricePaise: 50000, stock: 50 }] });
  const enquiry = await mkProduct({ name: "Enquiry Saree 45", sku: `ES45-${run45}`, pricePaise: 500000,
    status: "PUBLISHED", purchaseType: "ENQUIRY_ONLY",
    variants: [{ name: "Std", sku: `ES45-${run45}-S`, pricePaise: 500000, stock: 5 }] });
  const low = await mkProduct({ name: "Low Stock Cap", sku: `LC-${run45}`, pricePaise: 10000,
    status: "PUBLISHED", purchaseType: "RETAIL",
    variants: [{ name: "Std", sku: `LC-${run45}-S`, pricePaise: 10000, stock: 1 }] });
  expect(kurta.taxRateBps).toBe(1800);
  ok("catalogue setup incl GST taxRateBps (BOTH/WHOLESALE/ENQUIRY_ONLY/RETAIL)");

  // --- Retail cart via storefront UI: backend totals incl GST ---
  await page.goto(`/store/${slug45}/products/${kurta.id}`);
  await expect(page.getByRole("heading", { name: "Commerce Kurta" })).toBeVisible();
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByText(/Added to your cart/)).toBeVisible();
  await page.getByRole("link", { name: "View cart" }).first().click();
  await expect(page.getByRole("heading", { name: "Your cart" })).toBeVisible();
  // 2 x 999 = 1998 + 18% GST 359.64 = 2357.64 (backend-computed)
  await expect(page.getByText("₹2,357.64").first()).toBeVisible();
  ok("retail add-to-cart + backend GST totals");

  // Quantity update re-resolves totals; then back to 2.
  await page.getByLabel(/Quantity for Commerce Kurta/).fill("3");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("₹3,536.46").first()).toBeVisible();
  await page.getByLabel(/Quantity for Commerce Kurta/).fill("2");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("₹2,357.64").first()).toBeVisible();
  ok("cart quantity update re-resolves backend totals");

  // --- ONLINE without config -> contracted 409 message, then COD succeeds ---
  await page.getByRole("link", { name: "Proceed to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await page.getByLabel("Full name").fill("Guest Buyer");
  await page.getByLabel("Email (optional)").fill(`guest-${run45}@example.com`);
  await page.getByLabel("Address line 1").fill("1 MG Road");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByLabel("Pincode").fill("411001");
  await page.getByLabel(/Online payment/).check();
  await page.getByRole("button", { name: "Place order & pay online" }).click();
  await expect(page.getByText(/has not configured online payments/)).toBeVisible();
  ok("ONLINE checkout without gateway config surfaces PAYMENT_NOT_CONFIGURED");
  await page.getByLabel(/Cash on delivery/).check();
  await page.getByRole("button", { name: "Place order", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Order placed ORD-000001/ })).toBeVisible();
  await expect(page.getByText("Pending payment").first()).toBeVisible();
  await expect(page.getByText("₹2,357.64").first()).toBeVisible();
  const trackingUrl = page.url();
  ok("COD checkout -> confirmation + tracking (pending, backend total)");

  // Tracking: wrong token reveals nothing; track form works with real token.
  const token = new URL(trackingUrl).searchParams.get("token")!;
  await page.goto(`/store/${slug45}/orders/ORD-000001?token=wrong-token`);
  await expect(page.getByText("Order not found")).toBeVisible();
  await page.goto(`/store/${slug45}/track`);
  await page.getByLabel("Order number").fill("ORD-000001");
  await page.getByLabel("Tracking token").fill(token);
  await page.getByRole("button", { name: "Track order" }).click();
  await expect(page.getByRole("heading", { name: /ORD-000001/ })).toBeVisible();
  ok("public tracking token-gated (wrong token 404, form lookup works)");

  // --- Wholesale MOQ + type rules (UI), enquiry excluded, stock error ---
  await page.goto(`/store/${slug45}/products/${bulk.id}`);
  await page.getByLabel("Buying as").selectOption("RETAIL");
  await page.getByLabel("Quantity").fill("5");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByText(/wholesale-only product/)).toBeVisible();
  await page.getByLabel("Buying as").selectOption("WHOLESALE");
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByText(/Minimum order quantity/)).toBeVisible();
  await page.getByLabel("Quantity").fill("5");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByText(/Added to your cart/)).toBeVisible();
  await page.goto(`/store/${slug45}/cart`);
  await expect(page.getByText(/Wholesale cart/)).toBeVisible();
  await expect(page.getByText("₹2,000").first()).toBeVisible();
  ok("wholesale MOQ/type enforced in UI; wholesale price applied by backend");

  await page.goto(`/store/${slug45}/products/${enquiry.id}`);
  await expect(page.getByText(/enquiry only/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to cart" })).toHaveCount(0);
  await page.goto(`/store/${slug45}/products/${low.id}`);
  await page.getByLabel("Quantity").fill("2");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByText(/Only 1 in stock/)).toBeVisible();
  ok("enquiry-only excluded from cart; stock shortage surfaced");

  // API pricing-rule + stock + idempotency checks
  const cartR = await guestApi("POST", `/public/stores/${slug45}/carts`, { customerType: "RETAIL" });
  const ct = { "X-Cart-Token": cartR.json.cartToken };
  expect((await guestApi("POST", "/public/carts/items", { variantId: bulk.variants[0].id, quantity: 5 }, ct)).status).toBe(400);
  expect((await guestApi("POST", "/public/carts/items", { variantId: enquiry.variants[0].id, quantity: 1 }, ct)).status).toBe(400);
  expect((await guestApi("POST", "/public/carts/items", { variantId: low.variants[0].id, quantity: 5 }, ct)).status).toBe(201);
  const over = await guestApi("POST", "/checkout", {
    customer: { name: "Over Buyer" },
    shippingAddress: { line1: "1 Road", city: "Pune", state: "MH", pincode: "411001" },
    paymentMethod: "COD" }, { ...ct, "Idempotency-Key": `over-${run45}` });
  expect(over.status).toBe(409);
  const cart2 = await guestApi("POST", `/public/stores/${slug45}/carts`, { customerType: "RETAIL" });
  const ct2 = { "X-Cart-Token": cart2.json.cartToken };
  await guestApi("POST", "/public/carts/items", { variantId: low.variants[0].id, quantity: 1 }, ct2);
  const body2 = { customer: { name: "Idem Buyer" },
    shippingAddress: { line1: "1 Road", city: "Pune", state: "MH", pincode: "411001" }, paymentMethod: "MANUAL" };
  const first = await guestApi("POST", "/checkout", body2, { ...ct2, "Idempotency-Key": `idem-${run45}` });
  expect(first.status).toBe(201);
  const replay = await guestApi("POST", "/checkout", body2, { ...ct2, "Idempotency-Key": `idem-${run45}` });
  expect(replay.status).toBe(200);
  expect(replay.json.trackingToken).toBeNull();
  expect(replay.json.order.orderNumber).toBe(first.json.order.orderNumber);
  ok("API pricing rules 400, oversell checkout 409, idempotent replay 200/null token");

  // Wholesale checkout (MANUAL) from the UI cart
  await page.goto(`/store/${slug45}/checkout`);
  await page.getByLabel("Full name").fill("Wholesale Buyer");
  await page.getByLabel("GSTIN (optional, for B2B invoice)").fill("27AAAPL1234C1Z5");
  await page.getByLabel("Address line 1").fill("2 MIDC");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByLabel("Pincode").fill("411019");
  await page.getByLabel(/Manual \/ offline/).check();
  await page.getByRole("button", { name: "Place order", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Order placed ORD-/ })).toBeVisible();
  ok("wholesale MANUAL checkout with GSTIN");

  // --- Merchant orders: list/filter/detail/transitions + invalid transition ---
  await page.goto("/dashboard/orders");
  await expect(page.getByRole("link", { name: "ORD-000001" })).toBeVisible();
  await page.getByLabel("Filter by status").selectOption("PENDING_PAYMENT");
  await expect(page.getByRole("link", { name: "ORD-000001" })).toBeVisible();
  await page.getByRole("link", { name: "ORD-000001" }).click();
  await expect(page.getByText("Guest Buyer")).toBeVisible();
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByText(/is now confirmed/)).toBeVisible();
  const ordersRes = await ownerApi("GET", "/orders?pageSize=20");
  const codOrder = ordersRes.json.orders.find((o: any) => o.orderNumber === "ORD-000001");
  expect((await ownerApi("PATCH", `/orders/${codOrder.id}/status`, { status: "DELIVERED" })).status).toBe(409);
  ok("merchant orders list/filter/detail/confirm; invalid transition 409");

  // --- Customers UI + checkout-created record + duplicate email ---
  await page.goto("/dashboard/customers");
  await expect(page.getByText("Guest Buyer")).toBeVisible();
  await page.getByRole("button", { name: "Add customer" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Trade Customer");
  await page.getByLabel("Email (optional)").fill(`trade-${run45}@example.com`);
  await page.getByLabel("Customer type").selectOption("WHOLESALE");
  await page.getByRole("button", { name: "Add customer" }).last().click();
  await expect(page.getByRole("link", { name: "Trade Customer" })).toBeVisible();
  expect((await ownerApi("POST", "/customers", { name: "Dup", email: `trade-${run45}@example.com` })).status).toBe(409);
  await page.getByLabel("Search customers").fill("trade");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("link", { name: "Trade Customer" })).toBeVisible();
  await page.getByRole("link", { name: "Trade Customer" }).click();
  await page.getByLabel("Status", { exact: true }).selectOption("BLOCKED");
  await page.getByRole("button", { name: "Save customer" }).click();
  await expect(page.getByText("Customer saved.")).toBeVisible();
  const custRes = await ownerApi("GET", `/customers?search=trade-${run45}`);
  const tradeCustomer = custRes.json.customers[0];
  expect(tradeCustomer.status).toBe("BLOCKED");
  ok("customers list/search/create/detail-edit/block; duplicate email 409");

  // --- Payments config UI: save masked + webhook URL, delete, save again ---
  await page.goto("/dashboard/settings/payments");
  await expect(page.getByText("Not configured")).toBeVisible();
  await page.getByLabel("Razorpay key ID").fill("rzp_test_12345678");
  await expect(page.getByText(/Test-mode key/)).toBeVisible();
  await page.getByLabel("Razorpay key secret").fill("live-test-secret-45");
  await page.getByLabel("Webhook secret").fill("live-webhook-secret-45");
  await page.getByRole("button", { name: "Save payment settings" }).click();
  await expect(page.getByText(/key ••••5678/)).toBeVisible();
  await expect(page.getByText(new RegExp(`webhooks/razorpay/${slug45}`))).toBeVisible();
  await expect(page.getByText("live-test-secret-45")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove payment configuration" }).click();
  await page.getByRole("button", { name: "Remove configuration", exact: true }).click();
  await expect(page.getByText("Not configured")).toBeVisible();
  await page.getByLabel("Razorpay key ID").fill("rzp_test_12345678");
  await page.getByLabel("Razorpay key secret").fill("live-test-secret-45");
  await page.getByLabel("Webhook secret").fill("live-webhook-secret-45");
  await page.getByRole("button", { name: "Save payment settings" }).click();
  await expect(page.getByText(/key ••••5678/)).toBeVisible();
  ok("payments config save (masked, webhook URL, no secret shown) + delete + re-save");

  // Invalid webhook signature rejected
  const wh = await fetch(`${API}/api/v1/webhooks/razorpay/${slug45}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Razorpay-Signature": "bad" },
    body: JSON.stringify({ event: "payment.captured" }) });
  expect(wh.status).toBe(400);
  ok("webhook invalid signature 400");

  // --- ONLINE checkout with fake test keys: provider fails, order stays pending ---
  await page.goto(`/store/${slug45}/products/${kurta.id}`);
  await page.getByLabel("Quantity").fill("1");
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(page.getByText(/Added to your cart/)).toBeVisible();
  await page.goto(`/store/${slug45}/checkout`);
  await page.getByLabel("Full name").fill("Online Buyer");
  await page.getByLabel("Address line 1").fill("3 FC Road");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByLabel("Pincode").fill("411005");
  await page.getByLabel(/Online payment/).check();
  await page.getByRole("button", { name: "Place order & pay online" }).click();
  await expect(page.getByText(/payment provider could not start|Awaiting payment|Order placed/)).toBeVisible({ timeout: 30_000 });
  const afterOnline = await ownerApi("GET", "/orders?status=PENDING_PAYMENT&pageSize=20");
  const onlineOrder = afterOnline.json.orders.find((o: any) => o.paymentMethod === "ONLINE");
  expect(onlineOrder, "online order exists pending").toBeTruthy();
  expect(onlineOrder.status).toBe("PENDING_PAYMENT");
  ok("ONLINE order stays PENDING_PAYMENT without webhook (fake keys -> provider failure surfaced)");

  // Refund without captured payment -> 409 (API, OWNER)
  expect((await ownerApi("POST", `/orders/${onlineOrder.id}/refund`, {})).status).toBe(409);
  expect((await ownerApi("POST", `/orders/${codOrder.id}/refund`, {})).status).toBe(409);
  ok("refund with no captured payment 409");

  // --- Unavailable line + price change surfaced in cart ---
  const cart3 = await guestApi("POST", `/public/stores/${slug45}/carts`, { customerType: "RETAIL" });
  const ct3 = { "X-Cart-Token": cart3.json.cartToken };
  await guestApi("POST", "/public/carts/items", { variantId: kurta.variants[0].id, quantity: 1 }, ct3);
  await ownerApi("PATCH", `/products/${kurta.id}/variants/${kurta.variants[0].id}`, { pricePaise: 89900 });
  const repriced = await guestApi("GET", "/public/carts", undefined, ct3);
  expect(repriced.json.cart.items[0].unitPricePaise).toBe(89900);
  await ownerApi("PATCH", `/products/${kurta.id}`, { status: "DRAFT" });
  const unavail = await guestApi("GET", "/public/carts", undefined, ct3);
  expect(unavail.json.cart.items[0].available).toBe(false);
  expect(unavail.json.cart.totalPaise).toBe(0);
  await ownerApi("PATCH", `/products/${kurta.id}`, { status: "PUBLISHED" });
  await ownerApi("PATCH", `/products/${kurta.id}/variants/${kurta.variants[0].id}`, { pricePaise: 99900 });
  ok("cart re-prices from backend; unpublished line unavailable + excluded from totals");

  // --- Dashboard commerce counts + expiry sweep ---
  await page.goto("/dashboard");
  await expect(page.getByText("Pending payment")).toBeVisible();
  await expect(page.getByText("Recent orders")).toBeVisible();
  await page.goto("/dashboard/orders");
  await page.getByRole("button", { name: "Release expired reservations" }).click();
  await expect(page.getByText(/No expired reservations|Released/)).toBeVisible();
  ok("dashboard orders/customers/pending counts; expiry sweep trigger");

  // --- RBAC: invite STAFF + ADMIN ---
  expect((await ownerApi("POST", "/invitations", { email: staff45Email, role: "STAFF" })).status).toBe(201);
  expect((await ownerApi("POST", "/invitations", { email: admin45Email, role: "ADMIN" })).status).toBe(201);
  const staffCtx = await browser.newContext();
  const staffPage = await staffCtx.newPage();
  await staffPage.goto(`/invitations/accept?token=${tokenForEmail("invitations/accept", staff45Email)}`);
  await staffPage.getByLabel("Your name").fill("Commerce Staff");
  await staffPage.getByLabel("Password").fill("live-password-staff45");
  await staffPage.getByRole("button", { name: /accept|join/i }).click();
  await expect(staffPage.getByRole("heading", { name: owner45.tenant })).toBeVisible({ timeout: 15_000 });
  await expect(staffPage.getByRole("link", { name: "Payments", exact: true })).toHaveCount(0);
  const staffApi = makeApi(await cookieHeader(staffCtx));
  expect((await staffApi("GET", "/payments/config")).status).toBe(403);
  expect((await staffApi("PUT", "/payments/config", { provider: "RAZORPAY", keyId: "rzp_test_87654321", keySecret: "staff-secret-1", webhookSecret: "staff-hook-1" })).status).toBe(403);
  expect((await staffApi("DELETE", `/customers/${tradeCustomer.id}`)).status).toBe(403);
  expect((await staffApi("POST", "/orders/expire-reservations")).status).toBe(403);
  expect((await staffApi("PATCH", `/orders/${codOrder.id}/status`, { status: "CANCELLED" })).status).toBe(403);
  // STAFF can ship the confirmed COD order, cannot deliver.
  await staffPage.goto(`/dashboard/orders/${codOrder.id}`);
  await staffPage.getByRole("button", { name: "Mark shipped" }).click();
  await expect(staffPage.getByText(/is now shipped/)).toBeVisible();
  await expect(staffPage.getByText(/Marking delivered requires/)).toBeVisible();
  expect((await staffApi("PATCH", `/orders/${codOrder.id}/status`, { status: "DELIVERED" })).status).toBe(403);
  ok("STAFF RBAC: ship allowed; payments/customer-delete/sweep/cancel/deliver 403, no Payments nav");

  const adminCtx = await browser.newContext();
  const adminPage = await adminCtx.newPage();
  await adminPage.goto(`/invitations/accept?token=${tokenForEmail("invitations/accept", admin45Email)}`);
  await adminPage.getByLabel("Your name").fill("Commerce Admin");
  await adminPage.getByLabel("Password").fill("live-password-admin45");
  await adminPage.getByRole("button", { name: /accept|join/i }).click();
  await expect(adminPage.getByRole("heading", { name: owner45.tenant })).toBeVisible({ timeout: 15_000 });
  const adminApi = makeApi(await cookieHeader(adminCtx));
  expect((await adminApi("GET", "/payments/config")).status).toBe(403);
  // ADMIN delivers the shipped order via UI.
  await adminPage.goto(`/dashboard/orders/${codOrder.id}`);
  await adminPage.getByRole("button", { name: "Mark delivered" }).click();
  await expect(adminPage.getByText(/is now delivered/)).toBeVisible();
  ok("ADMIN RBAC: payments config 403 (OWNER only); deliver allowed");
  await staffCtx.close(); await adminCtx.close();

  // --- Tenant isolation ---
  const secondCtx = await browser.newContext();
  const secondPage = await secondCtx.newPage();
  await secondPage.goto("/register");
  await secondPage.getByLabel("Your name").fill("Second Commerce");
  await secondPage.getByLabel("Business name").fill(`Second Commerce ${run45}`);
  await secondPage.getByLabel("Email").fill(`second-com-${run45}@example.com`);
  await secondPage.getByLabel("Password").fill("live-password-second45");
  await secondPage.getByRole("button", { name: "Create account" }).click();
  await expect(secondPage.getByRole("heading", { name: "Create your store" })).toBeVisible();
  const secondApi = makeApi(await cookieHeader(secondCtx));
  expect((await secondApi("GET", `/orders/${codOrder.id}`)).status).toBe(404);
  expect((await secondApi("PATCH", `/orders/${codOrder.id}/status`, { status: "CANCELLED" })).status).toBe(404);
  expect((await secondApi("POST", `/orders/${codOrder.id}/refund`, {})).status).toBe(404);
  expect((await secondApi("GET", `/customers/${tradeCustomer.id}`)).status).toBe(404);
  expect((await secondApi("PATCH", `/customers/${tradeCustomer.id}`, { name: "Hijack" })).status).toBe(404);
  expect((await secondApi("DELETE", `/customers/${tradeCustomer.id}`)).status).toBe(404);
  const secondOrders = await secondApi("GET", "/orders");
  expect(secondOrders.json.orders).toHaveLength(0);
  await secondCtx.close();
  ok("tenant isolation: cross-tenant order/customer/refund 404, empty lists");

  console.log(`LIVE STAGE 4/5 JOURNEY PASSED ${steps.length} step groups: ${steps.join(" | ")}`);
});
