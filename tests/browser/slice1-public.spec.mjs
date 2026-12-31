import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// These checks never sign in or submit inventory fixtures.
test("login supports keyboard, password visibility and native required fields", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Masuk", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Lewati ke isi" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  const password = page.getByLabel("Kata sandi", { exact: true });
  await expect(password).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "text");
  await expect(page.getByRole("button", { name: "Sembunyikan kata sandi" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await expect(page.getByLabel("Email", { exact: true })).toBeFocused();
  expect(await page.getByLabel("Email", { exact: true }).evaluate((input) => input.validity.valueMissing)).toBe(true);
  await expect(page).toHaveURL(/\/login$/);
});

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`login reflows at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Masuk", exact: true })).toBeVisible();
    await page.locator('[data-slot="card"]').evaluate((panel) => Promise.all(panel.getAnimations().map((animation) => animation.finished)));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const input of await page.locator("input").all()) {
      const bounds = await input.boundingBox();
      expect(bounds.height).toBeGreaterThanOrEqual(width < 768 ? 48 : 44);
    }
    await testInfo.attach(`login-${width}`, { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  });
}

test("login respects reduced motion and has no detected WCAG A/AA violations", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login");
  expect(await page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
  expect(await page.getByRole("button", { name: "Masuk", exact: true }).evaluate((button) => getComputedStyle(button).transitionDuration)).toBe("0s");
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
});

for (const route of ["/stock", "/management/items", "/management/categories", "/management/opening"]) {
  test(`unauthenticated visitor returns to login from ${route}`, async ({ page }) => {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("button", { name: "Masuk", exact: true })).toBeVisible();
  });
}
test("unknown route keeps HTTP 404 and offers a safe login path", async ({ page }) => {
  const response = await page.goto("/halaman-tidak-ada-piko");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Halaman tidak ditemukan" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Masuk ke Piko" })).toHaveAttribute("href", "/login");
});

test("expired session query ?refresh=1 displays floating warning toast once", async ({ page }) => {
  await page.goto("/login?refresh=1");
  const warning = page.locator('[data-slot="toast"][data-tone="warning"]');
  await expect(warning).toHaveCount(1);
  await expect(warning).toContainText("Sesi Anda telah berakhir. Silakan masuk kembali.");
});
