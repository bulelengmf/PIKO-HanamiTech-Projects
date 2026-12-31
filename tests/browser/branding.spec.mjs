import { test, expect } from "@playwright/test";
import sharp from "sharp";

test("official metadata and mascot icons are served on the login page", async ({ page, request }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle("Piko | Inventaris dan Operasional Kafe");
  await expect(page.locator("body")).toHaveCSS("font-family", /Inter/);
  await expect(page.getByText("INVENTARIS KAFE")).toBeVisible();
  await expect(page.locator('meta[name="application-name"]')).toHaveAttribute("content", "Piko");
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content", "Kelola stok, pembelian, dan operasional kafe dengan Piko.",
  );
  const source = "public/branding/piko-mascot.png";
  for (const [rel, path, size] of [["icon", "/icon.png", 32], ["apple-touch-icon", "/apple-icon.png", 180]]) {
    const link = page.locator(`link[rel="${rel}"][href^="${path}"]`);
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("sizes", `${size}x${size}`);
    const response = await request.get(await link.getAttribute("href"));
    expect(response.ok()).toBeTruthy();
    expect(response.headers()["content-type"]).toContain("image/png");
    const pixels = await sharp(await response.body()).raw().toBuffer();
    expect(pixels.equals(await sharp(source).resize(size, size).raw().toBuffer())).toBeTruthy();
  }
  await expect(page.locator('link[rel="icon"][href^="/favicon.ico"]')).toHaveCount(1);
  const favicon = await request.get("/favicon.ico");
  expect(favicon.ok()).toBeTruthy();
  const ico = await favicon.body();
  expect(ico.readUInt16LE(0)).toBe(0);
  expect(ico.readUInt16LE(2)).toBe(1);
  expect(ico.readUInt16LE(4)).toBe(3);
  for (const [i, size] of [16, 32, 48].entries()) {
    const entry = 6 + i * 16;
    expect([ico[entry], ico[entry + 1]]).toEqual([size, size]);
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const pixels = await sharp(ico.subarray(offset, offset + length)).raw().toBuffer();
    expect(pixels.equals(await sharp(source).resize(size, size).raw().toBuffer())).toBeTruthy();
  }
});

test("login-04 visual panel serves /branding/hanami.jpeg cleanly on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/login");
  const hero = page.getByRole("img", { name: "Suasana kafe Piko" });
  await expect(hero).toBeVisible();
  await expect(hero).toHaveAttribute("src", "/branding/hanami.jpeg");
  const loaded = await hero.evaluate((img) => img.complete && img.naturalWidth > 0);
  expect(loaded).toBe(true);
});
