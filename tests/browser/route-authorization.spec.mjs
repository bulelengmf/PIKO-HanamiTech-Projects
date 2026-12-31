import { test, expect } from "@playwright/test";

const profile = (role) => ({
  user_id: "11111111-1111-4111-8111-111111111111",
  display_name: "QA " + role,
  role,
  is_active: true,
  provisioning_state: "ready",
});

test("unauthenticated root redirects straight to login without visiting stock", async ({ page }) => {
  const routes = [];
  page.on("framenavigated", frame => { if (frame === page.mainFrame() && frame.url().startsWith("http")) routes.push(new URL(frame.url()).pathname); });
  await page.route("**/api/v1/**", () => { throw new Error("Unauthenticated root must not request protected API data"); });
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  expect(routes).not.toContain("/stock");
  await expect(page.getByRole("button", { name: "Masuk", exact: true })).toBeVisible();
});

for (const role of ["barista", "purchaser", "management"]) {
  test(`${role} refresh recovery goes to stock only after session confirmation`, async ({ page }) => {
    let refreshes = 0;
    await page.route("**/api/v1/**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/auth/refresh")) { refreshes++; return route.fulfill({ json: { data: { refreshed: true } } }); }
      if (path.endsWith("/auth/me")) return route.fulfill({ json: { data: profile(role) } });
      if (path.endsWith("/inventory/balances") || path.endsWith("/categories")) return route.fulfill({ json: { data: [] } });
      throw new Error(`Unexpected refresh recovery request ${path}`);
    });
    await page.goto("/login?refresh=1");
    await expect(page).toHaveURL(/\/stock$/);
    expect(refreshes).toBe(1);
    await expect(page.getByText(`QA ${role}`)).toBeVisible();
  });
}

for (const [role, paths] of [
["barista", ["/management/items", "/management/categories", "/management/opening", "/management/reports", "/management/users"]],
  ["purchaser", ["/management/items", "/management/categories", "/management/opening", "/management/reports", "/management/users", "/usage", "/stock-counts"]],
]) {
  test(`${role} sees one denial screen across restricted routes`, async ({ page }) => {
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/auth/me")) return route.fulfill({ json: { data: profile(role) } });
      throw new Error(`Restricted route requested ${path}`);
    });
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "Akses tidak diizinkan" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Kembali ke stok" })).toHaveAttribute("href", "/stock");
    }
  });
}

test("expired session redirects to login from a protected route", async ({ page }) => {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me") || path.endsWith("/auth/refresh"))
      return route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED", message: "Silakan masuk." } } });
    throw new Error(`Expired session requested ${path}`);
  });
  await page.goto("/management/reports");
  await expect(page).toHaveURL(/\/login$/);
});
test("Management sees verified stock cost while Barista stock remains quantity only", async ({ page }) => {
  let role = "management";
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { data: profile(role) } });
    if (path.endsWith("/categories")) return route.fulfill({ json: { data: [] } });
    if (path.endsWith("/inventory/balances")) return route.fulfill({ json: { data: [{ id: "22222222-2222-4222-8222-222222222222", category_id: "33333333-3333-4333-8333-333333333333", category: "Minuman", name: "Kopi", sku: "T-KOPI", base_unit: "g", minimum_qty: "0", is_active: true, quantity: "2", revision: 2, ...(role === "management" ? { cost_is_complete: true, average_unit_cost: "1000.125000000000000001", inventory_value: "2000.250000000000000002" } : {}) }] } });
    return route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND" } } });
  });
  await page.goto("/stock");
  await expect(page.getByRole("table").getByText(/Rp 1\.000,125 \/ g/)).toBeVisible();
  await expect(page.getByRole("table").getByText(/Rp 2\.000/)).toBeVisible();
  role = "barista";
  await page.reload();
  await expect(page.getByText(/Rp 1\.000,125/)).toHaveCount(0);
});
