import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const profile = (role) => ({
  user_id: "11111111-1111-4111-8111-111111111111",
  display_name: `QA ${role}`,
  role,
  is_active: true,
  provisioning_state: "ready",
});

for (const role of ["barista", "purchaser", "management"]) {
  test(`mobile bottom navigation and role capabilities for ${role}`, async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith("auth/me")
        ? profile(role)
        : path.endsWith("inventory/balances") || path.endsWith("categories")
          ? []
          : { rows: [], total: 0 };
      return route.fulfill({ json: { data } });
    });

    await page.goto("/stock");
    await page.evaluate(() => document.querySelectorAll("nextjs-portal").forEach((node) => node.remove()));

    await expect(
      page.getByRole("button", {
        name:
          role === "barista"
            ? "Barista Profile"
            : `Profil ${role === "management" ? "Management" : "Purchaser"}`,
      }),
    ).toBeVisible();
    const bottomNav = page.getByRole("navigation", { name: "Navigasi utama mobile" });
    await expect(bottomNav).toBeVisible();

    if (role === "barista") {
      await expect(bottomNav.getByRole("link", { name: "Stock" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Use" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Request" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Receive" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Count" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Beli" })).toHaveCount(0);
      await page.getByRole("button", { name: "Barista Profile" }).click();
      await expect(page.getByRole("link", { name: "Labels & Barcode" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Today's History" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible();
      await page.keyboard.press("Escape");
    }

    if (role === "purchaser") {
      await expect(bottomNav.getByRole("link", { name: "Permintaan" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Pembelian" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Stok" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Label" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Terima" })).toHaveCount(0);
    }

    if (role === "management") {
      await expect(bottomNav.getByRole("link", { name: "Stok" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Permintaan" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Pembelian" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Opname" })).toBeVisible();
      await expect(bottomNav.getByRole("link", { name: "Laporan" })).toBeVisible();
      await page.getByRole("button", { name: "Profil Management" }).click();
      const drawerNav = page.getByRole("navigation", { name: "Menu manajemen cepat" });
      await expect(drawerNav.getByRole("link", { name: "Pemakaian & Waste" })).toBeVisible();
      await expect(drawerNav.getByRole("link", { name: "Kategori" })).toBeVisible();
      await expect(drawerNav.getByRole("link", { name: "Master Item" })).toBeVisible();
      await expect(drawerNav.getByRole("link", { name: "Saldo Awal" })).toBeVisible();
      await expect(drawerNav.getByRole("link", { name: "Akun Staf" })).toBeVisible();
      await expect(drawerNav.getByRole("link", { name: "Label & Scan" })).toBeVisible();
      await page.keyboard.press("Escape");
    }

    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.waitForTimeout(200);
    await page.screenshot({ path: info.outputPath(`navigasi-${role}.png`) });
  });
}
