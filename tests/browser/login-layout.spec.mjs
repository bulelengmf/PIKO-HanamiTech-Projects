import { test, expect } from '@playwright/test';

for (const [width, height] of [[320,700],[375,812],[390,844],[430,932],[768,1024],[820,1180],[1024,768],[1280,800],[1440,900]]) {
  test(`login fits and centers at ${width}x${height}`, async ({ page }, info) => {
    await page.setViewportSize({width,height});
    await page.goto('/login');
await page.evaluate(()=>document.querySelectorAll('nextjs-portal').forEach(node=>node.remove()));
    const card = page.locator('[data-slot="card"]');
    await expect(card).toBeVisible();
    const box = await card.boundingBox();
    expect(Math.abs(box.x + box.width/2 - width/2)).toBeLessThan(3);
    expect(Math.abs(box.y + box.height/2 - height/2)).toBeLessThan(3);
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await info.attach(`login-${width}`, {body:await page.screenshot({path:info.outputPath(`login-${width}.png`),fullPage:true}), contentType:'image/png'});
  });
}
test('short viewport allows the login action to scroll into view', async ({page}) => {
  await page.setViewportSize({width:320,height:320});
  await page.goto('/login');
  await page.getByRole('button',{name:'Masuk',exact:true}).scrollIntoViewIfNeeded();
  await expect(page.getByRole('button',{name:'Masuk',exact:true})).toBeInViewport();
});

test('failed login shows floating error toast without shifting login-04 card height', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/api/v1/auth/login', (route) =>
    route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'Email atau kata sandi salah.' } } }),
  );
  await page.goto('/login');
  const card = page.locator('[data-slot="card"]');
  const before = await card.boundingBox();
  await page.getByLabel('Email', { exact: true }).fill('barista@example.test');
  await page.getByLabel('Kata sandi', { exact: true }).fill('password-salah-123');
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  const toast = page.locator('[data-slot="toast"][data-tone="error"]');
  await expect(toast).toBeVisible();
  await expect(toast).toContainText('Email atau kata sandi salah.');
  const after = await card.boundingBox();
  expect(after.height).toBe(before.height);
});
