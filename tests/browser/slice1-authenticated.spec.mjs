import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { browserTestOrigin, requireBrowserFixtureTarget } from "../../scripts/cloud-target.mjs";
import { httpClient } from "../helpers/http-client.mjs";

test.use({ trace: "off", screenshot: "off" });
test("Management creates master and opening; all three roles see the same stock", async ({ browser }) => {
  test.setTimeout(120000);
  requireBrowserFixtureTarget(process.env);
  const origin = browserTestOrigin(process.env);
  const suffix = randomUUID();
  const category = "Test browser " + suffix;
  const sku = "T-" + suffix;
  const context = await browser.newContext({ baseURL: origin });
  context.setDefaultTimeout(15000);
  async function login(target, role) {
    const identity = await target.request.get(origin + "/login");
    expect(identity.status()).toBe(200);
    expect(await identity.text()).toContain("<title>Piko");
    const response = await target.request.post(origin + "/api/v1/auth/login", {
      timeout: 15000,
      headers: { Origin: origin },
      data: { email: "piko." + role + "@example.test", password: process.env.PIKO_DEV_PASSWORD },
    });
    expect(response.status()).toBe(200);
    console.info("Authenticated synthetic role:", role);
  }
  try {
    await login(context, "management");
    const page = await context.newPage();
    await page.goto("/management/categories");
    console.info("Category page loaded");
    await page.getByLabel("Nama kategori · Wajib").fill(category);
    await page.getByRole("button", { name: "Simpan kategori", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Kategori tersimpan");
    console.info("Synthetic category saved");
    await page.goto("/management/items");
    await page.getByLabel("Nama barang · Wajib").fill("Susu UHT");
    await page.getByLabel("SKU · Wajib").fill(sku);
    await page.getByLabel("Kategori · Wajib").selectOption({ label: category });
    await page.getByLabel("Minimum stok · Wajib").fill("2");
    await page.getByRole("button", { name: "Simpan barang", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Barang tersimpan");
    await page.getByLabel("Cari barang").fill(sku);
    await page.getByRole("link", { name: "Isi saldo awal" }).click();
    await page.getByLabel("Jumlah fisik · Wajib").fill("1");
    await page.getByRole("button", { name: "Tinjau saldo awal" }).click();
    await expect(page.getByText("1 pcs", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Konfirmasi saldo awal", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("tersimpan");
    for (const role of ["management", "barista", "purchaser"]) {
      const roleContext = await browser.newContext({ baseURL: origin, viewport: role === "management" ? { width: 1440, height: 900 } : { width: 390, height: 844 } });
      try {
        await login(roleContext, role);
        const rolePage = await roleContext.newPage();
        await rolePage.goto("/stock");
        await rolePage.getByLabel("Cari barang").fill(sku);
        const row = rolePage.getByRole("row").filter({ hasText: sku });
        await expect(row).toContainText("Menipis");
        await expect(row.getByText("1", { exact: true })).toBeVisible();
        if (role === "management") await expect(row).toContainText("Biaya belum tersedia");
        else await expect(rolePage.getByText("Biaya belum tersedia")).toHaveCount(0);
        expect(await rolePage.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      } finally { await roleContext.close(); }
    }
  } finally { await context.close(); }
});

test("Barista records real usage through review and sees the confirmed physical history", async ({ browser }) => {
  test.setTimeout(120000);
  requireBrowserFixtureTarget(process.env);
  const origin = browserTestOrigin(process.env);
  const manager = await httpClient("management");
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 } });
  try {
    const categoryResponse = await manager("categories", "POST", { name: "Test usage browser " + randomUUID(), is_active: true });
    expect(categoryResponse.status).toBe(200);
    const category = (await categoryResponse.json()).data;
    const sku = "T-" + randomUUID();
    const created = await manager("items", "POST", { category_id: category, sku, name: "Susu UHT", base_unit: "g", minimum_qty: "2", is_active: true });
    expect(created.status).toBe(200);
    const item = (await created.json()).data;
    expect((await manager("inventory/opening-balances", "POST", { item_id: item, quantity: "5", expected_unit: "g" }, randomUUID())).status).toBe(200);
    const identity = await context.request.get(origin + "/login");
    expect(identity.status()).toBe(200);
    expect(await identity.text()).toContain("<title>Piko");
    const login = await context.request.post(origin + "/api/v1/auth/login", { headers: { Origin: origin }, data: { email: "piko.barista@example.test", password: process.env.PIKO_DEV_PASSWORD } });
    expect(login.status()).toBe(200);
    const page = await context.newPage();
    await page.goto("/usage");
    await page.getByLabel("Barang · Wajib").selectOption(item);
    await page.getByLabel("Jumlah pemakaian · Wajib").fill("1,250000");
    await page.getByRole("button", { name: "Tinjau pemakaian", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Tinjau pemakaian", exact: true });
    await expect(review).toContainText("1,25 g");
    await review.getByRole("button", { name: "Konfirmasi pemakaian", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Pemakaian tersimpan" })).toContainText("3,75 g", { timeout: 20000 });
    await page.getByRole("button", { name: "Riwayat movement", exact: true }).click();
    await page.getByLabel("Filter barang").selectOption(item);
    await expect(page.getByRole("row").filter({ hasText: sku }).filter({ hasText: "Penggunaan bahan" })).toContainText("-1,25 g");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("piko:usage:")).length)).toBe(0);
  } finally {
    await context.close();
    await manager("auth/logout", "POST");
  }
});
