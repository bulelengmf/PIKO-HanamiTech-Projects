import { test, expect } from '@playwright/test';

test('existing employee roles can sign in and read the catalog', async ({ browser, baseURL }) => {
  const targetRef = process.env.SUPABASE_PROJECT_REF;
  test.skip(!targetRef || process.env.PIKO_REAL_READ_SMOKE !== targetRef, 'Explicit read-only Cloud smoke opt-in required.');
  const expectedItemCount = Number(process.env.PIKO_EXPECTED_ITEM_COUNT || 0);
  const expectedTotalQty = Number(process.env.PIKO_EXPECTED_TOTAL_QTY || 0);
  for (const role of ['barista', 'management', 'purchaser']) {
    const context = await browser.newContext();
    try {
      const login = await context.request.post(baseURL + '/api/v1/auth/login', {
        headers: { Origin: baseURL },
        data: { email: `piko.${role}@example.test`, password: process.env.PIKO_DEV_PASSWORD },
      });
      expect(login.status(), `${role} login`).toBe(200);
      const profile = await context.request.get(baseURL + '/api/v1/auth/me');
      expect((await profile.json()).data.role).toBe(role);
      const stock = await context.request.get(baseURL + '/api/v1/inventory/balances');
      expect(stock.status()).toBe(200);
      const items = (await stock.json()).data;
      expect(Array.isArray(items) && items.length > 0).toBe(true);
      if (expectedItemCount > 0) expect(items).toHaveLength(expectedItemCount);
      if (expectedTotalQty > 0) expect(items.reduce((total, item) => total + Number(item.quantity), 0)).toBe(expectedTotalQty);
      expect(Object.hasOwn(items[0], 'reference_price_idr')).toBe(role === 'management');
      const page = await context.newPage();
      await page.goto(baseURL + '/stock');
      await expect(page.getByRole('heading', { name: 'Stok', exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Stok', exact: true })).toBeVisible();
      if (role !== 'management') {
        await page.goto(baseURL + '/management/items');
        await expect(page.getByRole('heading', {name:'Akses tidak diizinkan'})).toBeVisible();
      }
      const logout = await context.request.post(baseURL + '/api/v1/auth/logout', {headers:{Origin:baseURL},data:{}});
      expect(logout.status()).toBe(200);
      expect((await context.request.get(baseURL + '/api/v1/inventory/balances')).status()).toBe(401);
      await page.goto(baseURL + '/stock');
      await expect(page).toHaveURL(/\/login$/);
    } finally {
      await context.close();
    }
  }
});
