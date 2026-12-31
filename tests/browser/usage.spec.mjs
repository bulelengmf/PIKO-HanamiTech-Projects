import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const userId = "11111111-1111-4111-8111-111111111111";
const itemId = "22222222-2222-4222-8222-222222222222";
const profile = {
  user_id: userId,
  display_name: "Dev barista",
  role: "barista",
  is_active: true,
  provisioning_state: "ready",
};
const item = {
  id: itemId,
  name: "Susu UHT",
  sku: "T-UI",
  category: "Test",
  category_id: itemId,
  base_unit: "pcs",
  minimum_qty: "2",
  quantity: "10",
  revision: 1,
  is_active: true,
};

async function mockUsage(page, { failFirst = false, rejectFirst, role = "barista", failRefresh = false } = {}) {
  const posts = [];
  let statusReads = 0;
let refreshFailure = failRefresh;
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1/", "");
    if (path === "inventory/usages" && request.method() === "POST") {
      posts.push({
        key: request.headers()["idempotency-key"],
        body: request.postDataJSON(),
      });
      if (rejectFirst && posts.length === 1) {
        await route.fulfill({ status: rejectFirst.status, json: { error: { code: rejectFirst.code, message: "Pemakaian ditolak." } } });
        return;
      }
      if (failFirst && posts.length === 1) {
        await route.fulfill({
          status: 503,
          json: { error: { code: "STATUS_UNKNOWN", message: "Unknown" } },
        });
        return;
      }
      await route.fulfill({
        json: {
          data: {
            usageId: itemId,
            movementId: itemId,
            itemId,
            quantity: "9",
            revision: 2,
            committedAt: "2026-11-14T01:00:00Z",
          },
        },
      });
      return;
    }
    if (path.startsWith("operations/usage/")) statusReads++;
if (path === "inventory/balances" && refreshFailure && posts.length > 0) {
await route.fulfill({ status: 503, json: { error: { code: "STATUS_UNKNOWN", message: "Stock unavailable" } } });
return;
}
const data =
      path === "auth/me"
        ? { ...profile, role }
        : path === "inventory/balances"
          ? [item]
          : path.startsWith("inventory/movements")
            ? { rows: [], total: 0 }
            : path.startsWith("operations/usage/")
              ? { status: "unknown" }
              : null;
    await route.fulfill({ status: data === null ? 404 : 200, json: { data } });
  });
return { posts, statusReads: () => statusReads, setRefreshFailure: (value) => { refreshFailure = value; } };
}

test("malformed success response cannot clear an unconfirmed operation", async ({ page }) => {
  await mockUsage(page);
  await page.route("**/api/v1/inventory/usages", (route) => route.fulfill({ json: { data: null } }));
  await page.goto("/usage");
  await fillRoutine(page);
  await page.getByRole("button", { name: "Record Usage", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm Usage" }).click();
  await expect(page.getByText("Transaction status unknown (STATUS_UNKNOWN)")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Usage recorded" })).toHaveCount(0);
  expect(await page.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).length, "piko:usage:" + userId + ":")).toBe(1);
});
async function fillRoutine(page) {
  await page.getByRole("button", { name: "Item" }).click();
  await page.locator('[data-slot="command-item"]', { hasText: "Susu UHT" }).click();
  await page.getByLabel("Usage Quantity").fill("1");
}

for (const rejection of [{ status: 422, code: "INVALID_INPUT" }, { status: 409, code: "SALE_COVERAGE_CONFLICT" }]) {
  test(`first usage rejection ${rejection.status} releases the journal for a corrected operation`, async ({ page }) => {
    const mock = await mockUsage(page, { rejectFirst: rejection });
    await page.goto("/usage");
    await fillRoutine(page);
    await page.getByRole("button", { name: "Record Usage", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm Usage" }).click();
    await expect(page.locator("#usage-error")).toContainText("Pemakaian ditolak.");
    await expect(page.getByText("Transaction status unknown (STATUS_UNKNOWN)")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toBeEnabled();
    expect(await page.evaluate(prefix => Object.keys(localStorage).filter(key => key.startsWith(prefix)).length, "piko:usage:" + userId + ":")).toBe(0);
    await page.getByLabel("Usage Quantity").fill("2");
    await page.getByRole("button", { name: "Record Usage", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm Usage" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Usage recorded" }).first()).toBeVisible();
    expect(mock.posts).toHaveLength(2);
    expect(mock.posts[1].key).not.toBe(mock.posts[0].key);
  });
}

test("a rejection after an unknown attempt preserves recovery and its original key", async ({ page }) => {
  const mock = await mockUsage(page, { failFirst: true });
  await page.goto("/usage");
  await fillRoutine(page);
  await page.getByRole("button", { name: "Record Usage", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm Usage" }).click();
  await expect(page.getByText("Transaction status unknown (STATUS_UNKNOWN)")).toBeVisible();
  await page.reload();
  let retryKey;
  await page.route("**/api/v1/inventory/usages", route => {
    retryKey = route.request().headers()["idempotency-key"];
    return route.fulfill({ status: 422, json: { error: { code: "INVALID_INPUT", message: "Rejected retry" } } });
  });
  await page.getByRole("button", { name: "Retry Same Key", exact: true }).click();
  await expect(page.locator("#usage-error")).toContainText("Rejected retry");
  await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toBeDisabled();
  expect(retryKey).toBe(mock.posts[0].key);
  const keys = await page.evaluate(prefix => Object.keys(localStorage).filter(key => key.startsWith(prefix)), "piko:usage:" + userId + ":");
  expect(keys).toEqual(["piko:usage:" + userId + ":" + retryKey]);
});

test("waste needs a note, reviews exact quantity and keeps draft when cancelled", async ({
  page,
}) => {
  const { posts } = await mockUsage(page);
  await page.goto("/usage");
  await fillRoutine(page);
  await page.getByRole("radio", { name: "Waste" }).click();
  await page.getByRole("radio", { name: "Expired" }).click();
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  await expect(page.getByLabel("Note")).toBeFocused();
  await page
    .getByLabel("Note")
    .fill("Tanggal kedaluwarsa terlewati.");
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  const review = page.getByRole("dialog", {
    name: "Review Usage",
    exact: true,
  });
  await expect(review).toContainText("1 pcs");
  await expect(review).toContainText("Expired");
  for (let index = 0; index < 4; index++) {
    await page.keyboard.press("Tab");
    expect(await review.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(review).toBeHidden();
  await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Record Usage", exact: true }).click();
  await review.getByRole("button", { name: "Back to Edit" }).click();
  await expect(review).toBeHidden();
  await expect(page.getByLabel("Usage Quantity")).toHaveValue("1");
  await page.getByLabel("Usage Quantity").fill("1,5");
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  await expect(page.locator("#usage-error")).toContainText("bilangan bulat");
  expect(posts).toHaveLength(0);
});

test("unknown posting survives reload and retries the same key and payload", async ({
  page,
}) => {
  const mock = await mockUsage(page, { failFirst: true });
  await page.goto("/usage");
  await fillRoutine(page);
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm Usage" })
    .click();
  await expect(
    page.getByText("Transaction status unknown (STATUS_UNKNOWN)"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Record Usage", exact: true }),
  ).toBeDisabled();
  await page.reload();
  await page
    .getByRole("button", { name: "Check Status", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Status unknown. Retry" }),
  ).toBeVisible();
  expect(mock.statusReads()).toBe(1);
  await page
    .getByRole("button", {
      name: "Retry Same Key",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Usage recorded" }).first(),
  ).toBeVisible();
  expect(mock.posts).toHaveLength(2);
  expect(mock.posts[0].key).toBeTruthy();
  expect(mock.posts[1]).toEqual(mock.posts[0]);
  expect(
    await page.evaluate(
      (prefix) =>
        Object.keys(localStorage).filter((key) => key.startsWith(prefix))
          .length,
      "piko:usage:" + userId + ":",
    ),
  ).toBe(0);
});

test("failed local journal persistence prevents sending a usage", async ({
  page,
}) => {
  const { posts } = await mockUsage(page);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Storage unavailable");
    };
  });
  await page.goto("/usage");
  await fillRoutine(page);
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm Usage" })
    .click();
  await expect(page.locator("#usage-error")).toContainText("local recovery journal");
  await expect(page.locator("#usage-error")).toBeFocused();
  expect(posts).toHaveLength(0);
});

test("fallback review sends explicit WITA source windows and provenance", async ({
  page,
}) => {
  const { posts } = await mockUsage(page);
  await page.goto("/usage");
  await fillRoutine(page);
  await page.getByRole("radio", { name: "Emergency Sale" }).click();
  await page.getByLabel("Sale Source").fill("POS sintetis");
  await page.getByLabel("Reference").fill("SALE-TEST-1");
  await page.getByLabel("Sale Start").fill("2026-11-14T08:00");
  await page.getByLabel("Sale End").fill("2026-11-14T09:00");
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("POS sintetis");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm Usage" })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Usage recorded" }).first(),
  ).toBeVisible();
  expect(posts[0].body.window_start).toBe("2026-11-14T08:00:00+08:00");
  expect(posts[0].body.window_end).toBe("2026-11-14T09:00:00+08:00");
  expect(posts[0].body.kind).toBe("SALE_FALLBACK");
});

test("switching away from fallback removes its required inputs immediately", async ({
  page,
}) => {
  await mockUsage(page);
  await page.goto("/usage");
  await fillRoutine(page);
  await page.getByRole("radio", { name: "Emergency Sale" }).click();
  await page.getByRole("radio", { name: "Internal Use" }).click();
  await page
    .getByRole("button", { name: "Record Usage", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Review Usage", exact: true }),
  ).toBeVisible();
});

test("usage supports mobile reflow, reduced motion and accessible form semantics", async ({
  page,
}) => {
  await mockUsage(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/usage");
  await page.getByRole("button", { name: "Item" }).click();
  await page.locator('[data-slot="command-item"]', { hasText: "Susu UHT" }).click();
  await page.getByRole("radio", { name: "Emergency Sale" }).click();
  const qtyBox = await page.getByLabel("Usage Quantity").boundingBox();
  expect(qtyBox?.width).toBeGreaterThan(120);
  expect(qtyBox?.height).toBeCloseTo(36, 0);
  await page.getByRole("button", { name: "1", exact: true }).click();
  await expect(page.getByLabel("Usage Quantity")).toHaveValue("1");
  await page.getByRole("button", { name: "5", exact: true }).click();
  await expect(page.getByLabel("Usage Quantity")).toHaveValue("6");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});

test("Purchaser cannot open the usage form", async ({ page }) => {
  await mockUsage(page, { role: "purchaser" });
  await page.goto("/usage");
  await expect(
    page.getByRole("heading", { name: "Akses tidak diizinkan" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tinjau pemakaian", exact: true }),
  ).toHaveCount(0);
});

test("failed initial stock fetch does not claim empty inventory", async ({ page }) => {
  await mockUsage(page);
  await page.route("**/api/v1/inventory/balances", (route) => route.fulfill({ status: 503, json: { error: { code: "STATUS_UNKNOWN", message: "Stock unavailable" } } }));
  await page.goto("/usage");
  await expect(page.getByRole("heading", { name: "Stock data unavailable" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No items ready" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toHaveCount(0);
});
test("confirmed usage with failed stock revalidation locks new posts until refresh", async ({ page }) => {
const mock = await mockUsage(page, { failRefresh: true });
await page.goto("/usage");await fillRoutine(page);
await page.getByRole("button", { name: "Record Usage", exact: true }).click();
await page.getByRole("dialog").getByRole("button", { name: "Confirm Usage" }).click();
await expect(page.getByRole("status").filter({ hasText: "Usage recorded" }).first()).toContainText("Stock list not synced; recording locked");
await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toBeDisabled();
mock.setRefreshFailure(false);await page.evaluate(() => window.dispatchEvent(new CustomEvent("piko:refresh")));
await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toBeEnabled();
});

test("pending recovery remains reachable when the stock read fails", async ({ page }) => {
  await mockUsage(page);
  await page.route("**/api/v1/inventory/balances", (route) => route.fulfill({ status: 503, json: { error: { code: "STATUS_UNKNOWN", message: "Stock unavailable" } } }));
  const operation = { key: "55555555-5555-4555-8555-555555555555", name: item.name, sku: item.sku, payload: { item_id: itemId, quantity: "1", expected_unit: "pcs", kind: "NON_SALE_USAGE", reason: "ROUTINE", note: null, source: null, reference: null, window_start: null, window_end: null } };
  await page.addInitScript(({ userId, operation }) => localStorage.setItem("piko:usage:" + userId + ":" + operation.key, JSON.stringify(operation)), { userId, operation });
  await page.goto("/usage");
  await expect(page.getByText("Transaction status unknown (STATUS_UNKNOWN)")).toBeVisible();
  await page.getByRole("button", { name: "Check Status", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Status unknown. Retry" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record Usage", exact: true })).toHaveCount(0);
});
