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
let categories: Record<string, unknown>[] = [];
// Stage 4/5 fixtures (test-only, contract shapes)
let customers: Record<string, unknown>[] = [];
let orders: Record<string, unknown>[] = [];
let paymentConfig: Record<string, unknown> = { configured: false };
let cart: Record<string, unknown> | null = null;
const pagination = (items: unknown[]) => ({ page: 1, pageSize: 20, total: items.length, totalPages: 1 });

async function mockApi(page: Page) {
  store = null; products = []; categories = []; customers = []; orders = []; paymentConfig = { configured: false }; cart = null;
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
    if (path === "/categories" && method === "GET") return json(200, { categories });
    if (path === "/categories" && method === "POST") {
      const body = req.postDataJSON();
      const category = { id: `c${categories.length + 1}`, tenantId: "t1", parentId: null,
        sortOrder: 0, status: "PUBLISHED", ...body,
        slug: body.slug ?? String(body.name).toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        createdAt: user.createdAt, updatedAt: user.createdAt };
      categories = [...categories, category];
      return json(201, { category });
    }
    if (path === "/products" && method === "GET") {
      const status = url.searchParams.get("status");
      const search = url.searchParams.get("search")?.toLowerCase();
      const categoryId = url.searchParams.get("categoryId");
      let items = products;
      if (status) items = items.filter((p) => p.status === status);
      if (categoryId) items = items.filter((p) => p.categoryId === categoryId);
      if (search) items = items.filter((p) =>
        String(p.name).toLowerCase().includes(search) || String(p.sku).toLowerCase().includes(search));
      return json(200, { products: items, pagination: { page: 1, pageSize: 20, total: items.length, totalPages: 1 } });
    }
    if (path === "/products" && method === "POST") {
      const body = req.postDataJSON();
      const cat = categories.find((c) => c.id === body.categoryId);
      const product = { id: `p${products.length + 1}`, tenantId: "t1", storeId: "s1",
        description: null, compareAtPricePaise: null, images: [],
        categoryId: null, category: cat ? { id: cat.id, name: cat.name, slug: cat.slug } : null,
        purchaseType: "BOTH", wholesalePricePaise: null, minOrderQty: 1, ...body,
        variants: (body.variants ?? []).map((v: Record<string, unknown>, i: number) => ({
          id: `v${i + 1}`, wholesalePricePaise: null, ...v })),
        createdAt: user.createdAt, updatedAt: user.createdAt };
      products = [product, ...products];
      return json(201, { product });
    }

    // --- Stage 4/5 commerce fixtures ---
    if (path === "/customers" && method === "GET")
      return json(200, { customers, pagination: pagination(customers) });
    if (path === "/customers" && method === "POST") {
      const body = req.postDataJSON();
      const customer = { id: `cu${customers.length + 1}`, tenantId: "t1", email: null, phone: null,
        gstin: null, customerType: "RETAIL", status: "ACTIVE", ...body,
        createdAt: user.createdAt, updatedAt: user.createdAt };
      customers = [...customers, customer];
      return json(201, { customer });
    }
    if (path === "/orders" && method === "GET") {
      const status = url.searchParams.get("status");
      const items = status ? orders.filter((o) => o.status === status) : orders;
      return json(200, { orders: items, pagination: pagination(items) });
    }
    const orderMatch = path.match(/^\/orders\/([^/]+)(\/status)?$/);
    if (orderMatch && method === "GET") {
      const order = orders.find((o) => o.id === orderMatch[1]);
      return order ? json(200, { order }) : err(404, "NOT_FOUND", "Order not found.");
    }
    if (orderMatch && method === "PATCH") {
      const order = orders.find((o) => o.id === orderMatch[1]);
      if (!order) return err(404, "NOT_FOUND", "Order not found.");
      order.status = req.postDataJSON().status;
      if (order.status === "CONFIRMED") order.confirmedAt = user.createdAt;
      return json(200, { order });
    }
    if (path === "/payments/config" && method === "GET") return json(200, { config: paymentConfig });
    if (path === "/payments/config" && method === "PUT") {
      const body = req.postDataJSON();
      paymentConfig = { configured: true, provider: "RAZORPAY",
        keyIdMasked: `••••${String(body.keyId).slice(-4)}`,
        webhookPath: "/api/v1/webhooks/razorpay/acme-traders", updatedAt: user.createdAt };
      return json(200, { config: paymentConfig });
    }
    if (path === "/payments/config" && method === "DELETE") {
      paymentConfig = { configured: false };
      return json(200, { ok: true });
    }
    if (path === "/public/carts" && method === "GET")
      return cart ? json(200, { cart }) : err(404, "NOT_FOUND", "Cart not found.");
    if (path === "/checkout" && method === "POST") {
      const body = req.postDataJSON();
      const order = { id: "o1", tenantId: "t1", storeId: "s1", customerId: "cu1",
        orderNumber: "ORD-000001", status: "PENDING_PAYMENT", paymentMethod: body.paymentMethod,
        customer: { name: body.customer.name, email: body.customer.email ?? null,
          phone: body.customer.phone ?? null, gstin: null },
        shippingAddress: body.shippingAddress,
        items: [{ id: "oi1", productId: "p1", variantId: "v1", productName: "Cotton Kurta",
          variantName: "M", sku: "KURTA-1-M", unitPricePaise: 99900, quantity: 1,
          purchaseTypeApplied: "RETAIL", taxRateBps: 0, lineSubtotalPaise: 99900,
          taxPaise: 0, lineTotalPaise: 99900 }],
        subtotalPaise: 99900, taxPaise: 0, totalPaise: 99900,
        reservationExpiresAt: user.createdAt, confirmedAt: null, shippedAt: null,
        deliveredAt: null, cancelledAt: null, createdAt: user.createdAt, updatedAt: user.createdAt };
      orders = [order];
      cart = null;
      return json(201, { order, trackingToken: "test-tracking-token" });
    }
    const trackMatch = path.match(/^\/public\/stores\/[^/]+\/orders\/(ORD-\d+)$/);
    if (trackMatch && method === "GET") {
      if (url.searchParams.get("token") !== "test-tracking-token")
        return err(404, "NOT_FOUND", "Order not found.");
      const o = orders[0] as Record<string, unknown>;
      return json(200, { order: { orderNumber: o.orderNumber, status: o.status,
        paymentMethod: o.paymentMethod, store: { name: "Acme Traders", slug: "acme-traders" },
        items: o.items, subtotalPaise: o.subtotalPaise, taxPaise: 0, totalPaise: o.totalPaise,
        createdAt: o.createdAt, confirmedAt: o.confirmedAt, shippedAt: null,
        deliveredAt: null, cancelledAt: null } });
    }
    if (path.startsWith("/public/stores/") && path.endsWith("/categories")) {
      return json(200, { categories: categories.filter((c) => c.status === "PUBLISHED")
        .map(({ tenantId, status, createdAt, updatedAt, ...c }) => c) });
    }
    if (path.startsWith("/public/stores/") && path.endsWith("/products")) {
      const search = url.searchParams.get("search")?.toLowerCase();
      const category = url.searchParams.get("category");
      let items = products.filter((p) => p.status === "PUBLISHED");
      if (category) items = items.filter((p) => (p.category as { slug?: string } | null)?.slug === category);
      if (search) items = items.filter((p) => String(p.name).toLowerCase().includes(search));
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
  // Stage 3: create a category, then assign it while creating the product.
  await page.getByRole("link", { name: "Categories", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Categories", exact: true })).toBeVisible();
  await page.getByLabel("Category name").fill("Clothing");
  await expect(page.getByLabel("Category slug")).toHaveValue("clothing");
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(page.getByText("Category “Clothing” created.")).toBeVisible();
  await page.getByRole("link", { name: "Products", exact: true }).click();
  await page.getByRole("link", { name: "Add product" }).first().click();
  await page.getByLabel("Product name").fill("Cotton Kurta");
  await page.getByLabel("SKU", { exact: true }).fill("KURTA-1");
  await page.getByLabel("Price (₹)").fill("999");
  await page.getByLabel("Status").selectOption("PUBLISHED");
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Clothing" });
  await page.getByLabel("Wholesale price (₹, optional)").fill("700");
  await page.getByLabel("Minimum order quantity").fill("10");
  await page.getByRole("button", { name: "Create product" }).click();

  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  await expect(page.getByText("Cotton Kurta")).toBeVisible();
  await expect(page.getByText("₹999")).toBeVisible();
  await expect(page.getByText(/Wholesale ₹700 · min 10/)).toBeVisible();
  // Stage 3 merchant search: match, then no-match empty state, then clear.
  await page.getByLabel("Search products").fill("kurta");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Cotton Kurta")).toBeVisible();
  await page.getByLabel("Search products").fill("nonexistent-xyz");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("No products match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page.getByText("Cotton Kurta")).toBeVisible();

  // --- Stage 4/5: guest cart -> COD checkout -> tracking (client pages) ---
  cart = { id: "cart1", storeId: "s1", customerId: null, customerType: "RETAIL",
    status: "ACTIVE", expiresAt: user.createdAt,
    items: [{ itemId: "ci1", variantId: "v1", productId: "p1", productName: "Cotton Kurta",
      variantName: "M", sku: "KURTA-1-M", quantity: 1, available: true, unitPricePaise: 99900,
      purchaseTypeApplied: "RETAIL", taxRateBps: 0, lineSubtotalPaise: 99900,
      taxPaise: 0, lineTotalPaise: 99900 }],
    subtotalPaise: 99900, taxPaise: 0, totalPaise: 99900, createdAt: user.createdAt };
  await page.evaluate(() =>
    window.localStorage.setItem("shopfront.cart.acme-traders",
      JSON.stringify({ token: "test-cart-token", customerType: "RETAIL" })));
  await page.goto("/store/acme-traders/cart");
  await expect(page.getByRole("heading", { name: "Your cart" })).toBeVisible();
  await expect(page.getByText("₹999").first()).toBeVisible();
  await page.getByRole("link", { name: "Proceed to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await page.getByLabel("Full name").fill("Guest Buyer");
  await page.getByLabel("Address line 1").fill("1 MG Road");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByLabel("Pincode").fill("411001");
  await page.getByRole("button", { name: "Place order", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Order placed ORD-000001/ })).toBeVisible();
  await expect(page.getByText("Pending payment").first()).toBeVisible();

  // Merchant: order appears, confirm it.
  await page.goto("/dashboard/orders");
  await expect(page.getByRole("link", { name: "ORD-000001" })).toBeVisible();
  await page.getByRole("link", { name: "ORD-000001" }).click();
  await expect(page.getByRole("heading", { name: /ORD-000001/ })).toBeVisible();
  await page.getByRole("button", { name: "Confirm order" }).click();
  await expect(page.getByText(/is now confirmed/)).toBeVisible();

  // Merchant: customers create + list.
  await page.getByRole("link", { name: "Customers", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add customer" }).first().click();
  await page.getByLabel("Name", { exact: true }).fill("Wholesale Buyer");
  await page.getByLabel("Customer type").selectOption("WHOLESALE");
  await page.getByRole("button", { name: "Add customer" }).last().click();
  await expect(page.getByRole("link", { name: "Wholesale Buyer" })).toBeVisible();

  // Merchant: payments config save shows masked key + webhook URL, no secret.
  await page.getByRole("link", { name: "Payments", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Payments", exact: true })).toBeVisible();
  await expect(page.getByText("Not configured")).toBeVisible();
  await page.getByLabel("Razorpay key ID").fill("rzp_test_12345678");
  await expect(page.getByText(/Test-mode key/)).toBeVisible();
  await page.getByLabel("Razorpay key secret").fill("test-secret-value");
  await page.getByLabel("Webhook secret").fill("test-webhook-secret");
  await page.getByRole("button", { name: "Save payment settings" }).click();
  await expect(page.getByText(/key ••••5678/)).toBeVisible();
  await expect(page.getByText(/webhooks\/razorpay\/acme-traders/)).toBeVisible();
  await expect(page.getByText("test-secret-value")).toHaveCount(0);

  // Public storefront is server-rendered against the real API base URL, so it
  // cannot be route-intercepted here; covered by live-backend integration.
});
