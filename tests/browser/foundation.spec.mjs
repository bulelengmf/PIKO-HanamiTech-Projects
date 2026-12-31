import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  trace: "off",
  screenshot: "off",
  viewport: { width: 768, height: 1024 },
});

// UI behavior uses synthetic read responses; real authorization is covered by integration acceptance.
const profile = {
  user_id: "11111111-1111-4111-8111-111111111111",
  display_name: "Dev management",
  role: "management",
  is_active: true,
  provisioning_state: "ready",
};
const category = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Test category",
  is_active: true,
};
const item = {
  id: "33333333-3333-4333-8333-333333333333",
  category_id: category.id,
  category: category.name,
  sku: "T-UI",
  name: "Susu UHT",
  base_unit: "pcs",
  minimum_qty: "2",
  is_active: true,
  quantity: null,
  revision: null,
  reference_price_idr: "17000",
};
test("opening review keeps actual cost independent of reference price", async ({ page }) => {
  await page.goto("/management/opening");
  await page.getByRole("combobox", { name: "Barang" }).selectOption(item.id);
  await page.getByLabel("Jumlah fisik · Wajib").fill("2");
  await page.getByRole("button", { name: "Tinjau saldo awal" }).click();
  await expect(page.getByText("Biaya aktual: belum diketahui")).toBeVisible();
  await expect(page.getByText("Nilai saldo awal: belum lengkap")).toBeVisible();
  await page.getByRole("button", { name: "Kembali mengubah" }).click();
  await page.getByRole("combobox", { name: "Barang" }).selectOption(item.id);
  await page.getByLabel("Jumlah fisik · Wajib").fill("2");
  await page.getByLabel(/Biaya aktual per satuan/).fill("11000.25");
  await page.getByRole("button", { name: "Tinjau saldo awal" }).click();
  await expect(page.getByText("Biaya aktual: Rp 11.000,25")).toBeVisible();
  await expect(page.getByText("Nilai saldo awal: Rp 22.000,5")).toBeVisible();
});
test("mobile fractional quantity remains on one readable line", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.route("**/api/v1/inventory/balances", (route) => route.fulfill({
    json: { data: [{ ...item, base_unit: "g", quantity: "350.000001", revision: 1 }] },
  }));
  await page.goto("/stock");
  const amount = page.getByText("350,000001", { exact: true }).first();
  await expect(amount).toBeVisible();
  expect(await amount.evaluate((element) => element.getClientRects().length)).toBe(1);
});
test("action column is present only on actionable item tables at desktop and mobile widths", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.goto("/stock");
  await expect(page.getByRole("columnheader", { name: "Tindakan" })).toHaveCount(0);
  await page.goto("/management/items");
  const row = page.getByRole("row").filter({ hasText: item.name });
  await expect(page.getByRole("columnheader", { name: "Tindakan" })).toBeVisible();
  await expect(row.getByRole("cell")).toHaveCount(7);
  await expect(row.getByRole("button", { name: "Ubah" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/management/items");
  await expect(page.getByRole("button", { name: "Ubah" }).first()).toBeVisible();
});
test("verified identity and navigation render while stock data is still loading", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.unroute("**/api/v1/**");
  let finishStock;
  const stockPending = new Promise((resolve) => { finishStock = resolve; });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1/", "");
    if (path === "auth/me") return route.fulfill({ json: { data: profile } });
    if (path === "inventory/balances") {
      await stockPending;
      return route.fulfill({ json: { data: [item] } });
    }
    if (path === "categories") return route.fulfill({ json: { data: [category] } });
    return route.fulfill({ json: { data: { status: "unknown" } } });
  });
  await page.goto("/stock");
  await expect(page.getByText("Management", { exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navigasi utama" }).getByRole("link", { name: "Akun & Audit" })).toBeVisible();
  await expect(page.getByLabel("Memuat stok…")).toBeVisible();
  finishStock();
  await expect(page.getByRole("cell").filter({ hasText: item.name })).toBeVisible();
});
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/**", async (route) => {
    if (route.request().method() !== "GET")
      throw new Error("Foundation checks must not write inventory.");
    const path = new URL(route.request().url()).pathname.replace(
      "/api/v1/",
      "",
    );
    const data =
      path === "auth/me"
        ? profile
        : path === "inventory/balances"
          ? [item]
          : path === "categories"
            ? [category]
            : { status: "unknown" };
    await route.fulfill({ status: 200, json: { data } });
  });
});

test("management navigation drawer traps focus, closes on Escape and restores focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/stock");
  await expect(page.getByRole("button", { name: "Menu lainnya" })).toBeVisible();
  const trigger = page.getByRole("button", { name: "Menu lainnya" });
  await trigger.click();
  const drawer = page.getByRole("dialog", { name: "Navigasi Piko" });
  await expect(drawer).toBeVisible();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(
      await drawer.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await drawer.getByRole("link", { name: "Kategori", exact: true }).click();
  await expect(page).toHaveURL(/\/management\/categories$/);
  await expect(
    page.getByRole("heading", { name: "Kategori", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Management", { exact: true })).toBeVisible();
});

test("editing a master record moves keyboard focus to its form", async ({
  page,
}) => {
  await page.goto("/management/items");
  await page.getByRole("button", { name: "Ubah", exact: true }).first().click();
  await expect(page.getByLabel("Nama barang · Wajib")).toBeFocused();
  await page.goto("/management/categories");
  await page.getByRole("button", { name: "Ubah", exact: true }).first().click();
  await expect(page.getByLabel("Nama kategori · Wajib")).toBeFocused();
});

test("unknown opening recovery uses warning feedback rather than success", async ({
  page,
}) => {
  const operation = {
    key: randomUUID(),
    item_id: randomUUID(),
    quantity: "1",
    unit: "pcs",
    name: "Synthetic recovery preview",
    sku: "T-RECOVERY",
    category: "Test",
    phase: "unknown",
  };
  await page.goto("/stock");
  await page.evaluate(
    ({ prefix, operation }) =>
      localStorage.setItem(prefix + operation.key, JSON.stringify(operation)),
    { prefix: "piko:opening:" + profile.user_id + ":", operation },
  );
  await page.goto("/management/opening");
  await page
    .getByRole("button", { name: "Periksa status", exact: true })
    .click();
  const feedback = page
    .getByRole("status")
    .filter({
      hasText: "Status belum diketahui. Coba kembali dengan operasi yang sama.",
    });
  await expect(feedback).toHaveClass(/warning/);
});

test("committed opening with failed refresh locks actions until fresh stock loads", async ({ page }) => {
  let stockReads = 0;
  let posted = false;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1/", "");
    if (path === "auth/me") return route.fulfill({ json: { data: profile } });
    if (path === "categories") return route.fulfill({ json: { data: [category] } });
    if (path === "inventory/balances") {
      stockReads++;
      if (posted && stockReads === 2) return route.fulfill({ status: 503, json: { error: "offline" } });
      return route.fulfill({ json: { data: [{ ...item, quantity: posted ? "2" : null, revision: posted ? 1 : null }] } });
    }
    if (path === "inventory/opening-balances" && request.method() === "POST") {
      posted = true;
      return route.fulfill({ json: { data: { operationId: request.headers()["idempotency-key"], movementId: randomUUID(), itemId: item.id, quantity: "2", unit: "pcs", revision: 1, committedAt: "2026-11-14T01:00:00Z" } } });
    }
    return route.fulfill({ json: { data: { status: "unknown" } } });
  });
  await page.goto("/management/opening");
  await page.getByRole("combobox", { name: "Barang" }).selectOption(item.id);
  await page.getByLabel("Jumlah fisik · Wajib").fill("2");
  await page.getByRole("button", { name: "Tinjau saldo awal" }).click();
  await page.getByRole("button", { name: "Konfirmasi saldo awal" }).click();
  await expect(page.getByRole("status")).toContainText("tersimpan");
  await expect(page.getByRole("status")).toContainText("Data terbaru belum tersinkron");
  await expect(page.getByRole("button", { name: "Tinjau saldo awal" })).toBeDisabled();
  await page.getByRole("button", { name: "Perbarui" }).click();
  await expect(page.getByRole("button", { name: "Tinjau saldo awal" })).toBeEnabled();
  await expect(page.getByRole("combobox", { name: "Barang" })).not.toContainText(item.name);
});
