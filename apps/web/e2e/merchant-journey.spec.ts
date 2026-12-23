import { expect, test, type Page } from "@playwright/test";

/**
 * TEST-ONLY API route interception. These fixtures mirror the agreed contract
 * shapes (docs/api-contract.md) so the UI journey can run without a database.
 * They are NOT a mock API for production and do NOT verify the live backend;
 * real integration is reported separately in docs/testing-report.md.
 */
const user = { id: "u1", email: "asha@example.com", name: "Asha", emailVerified: true, createdAt: "2026-12-23T00:00:00Z" };
const tenant = { id: "t1", name: "Acme Traders" };
let store: Record<string, unknown> | null = null;
let products: Record<string, unknown>[] = [];

async function mockApi(page: Page) {
  store = null; products = [];
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace("/api/v1", "");
    const method = req.method();
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const err = (status: number, code: string, message: string) =>
      json(status, { error: { code, message, details: null }, requestId: "test-req" });

    if (path === "/auth/register" && method === "POST") return json(201, { user, tenant, role: "OWNER" });
    if (path === "/auth/login" && method === "POST") return json(200, { user, tenant, role: "OWNER" });
    if (path === "/auth/me") return json(200, { user, tenant, role: "OWNER" });
    if (path === "/auth/logout") return json(200, { ok: true });
    if (path === "/stores/slug-availability") return json(200, { slug: url.searchParams.get("slug"), available: true });
    if (path === "/stores/me" && method === "GET")
      return store ? json(200, { store }) : err(404, "NOT_FOUND", "Store not found.");
    if (path === "/stores" && method === "POST") {
      const body = req.postDataJSON();
      store = { id: "s1", tenantId: "t1", name: body.name, slug: body.slug ?? "acme-traders",
        description: body.description ?? null, status: body.status ?? "DRAFT",
        createdAt: user.createdAt, updatedAt: user.createdAt };
      return json(201, { store });
    }
    if (path === "/stores/me" && method === "PATCH") {
      store = { ...(store as object), ...req.postDataJSON() };
      return json(200, { store });
    }
    if (path === "/products" && method === "GET") {
      const status = url.searchParams.get("status");
      const items = status ? products.filter((p) => p.status === status) : products;
      return json(200, { products: items, pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 } });
    }
    if (path === "/products" && method === "POST") {
      const body = req.postDataJSON();
      const product = { id: `p${products.length + 1}`, tenantId: "t1", storeId: "s1",
        description: null, compareAtPricePaise: null, variants: [], ...body,
        createdAt: user.createdAt, updatedAt: user.createdAt };
      products = [product, ...products];
      return json(201, { product });
    }
    if (path.startsWith("/public/stores/") && path.endsWith("/products")) {
      const items = products.filter((p) => p.status === "PUBLISHED");
      return json(200, { products: items, pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 } });
    }
    if (path.startsWith("/public/stores/")) {
      return store && store.status === "PUBLISHED"
        ? json(200, { store: { ...store, tenantId: undefined } })
        : err(404, "NOT_FOUND", "Store not found.");
    }
    return err(404, "NOT_FOUND", `Unhandled test route ${method} ${path}`);
  });
}

test("merchant journey: register → store → product → publish → storefront", async ({ page }) => {
  await mockApi(page);
  await page.goto("/register");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Business name").fill("Acme Traders");
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("long-enough-password");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Create your store" })).toBeVisible();
  await page.getByLabel("Store name").fill("Acme Traders");
  await expect(page.getByLabel("Store slug")).toHaveValue("acme-traders");
  await page.getByLabel("Visibility").selectOption("PUBLISHED");
  await page.getByRole("button", { name: "Create store" }).click();

  await expect(page.getByRole("heading", { name: "Acme Traders" })).toBeVisible();
  await page.getByRole("link", { name: "Add your first product" }).click();
  await page.getByLabel("Product name").fill("Cotton Kurta");
  await page.getByLabel("SKU", { exact: true }).fill("KURTA-1");
  await page.getByLabel("Price (₹)").fill("999");
  await page.getByLabel("Status").selectOption("PUBLISHED");
  await page.getByRole("button", { name: "Create product" }).click();

  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  await expect(page.getByText("Cotton Kurta")).toBeVisible();
  await expect(page.getByText("₹999")).toBeVisible();

  // Public storefront is server-rendered against the real API base URL, so it
  // cannot be route-intercepted here; covered by live-backend integration.
});
