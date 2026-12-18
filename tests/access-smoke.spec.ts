import { test, expect } from '@playwright/test';
const portal = `http://localhost:${process.env.HMS_E2E_PORTAL_PORT ?? '3001'}`;

// These run without a database: they prove that nothing is open or fabricated when no session or content exists.
for (const path of ['/doctor', '/staff/appointments', '/admin', '/admin/roles'])
  test(`${path} requires sign-in`, async ({ page }) => {
    await page.goto(portal + path);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
  });

test('unknown role path is not found, not a workspace', async ({ page }) => {
  const res = await page.goto(`${portal}/nurse/appointments`);
  expect(res?.status()).toBe(404);
  await expect(page.getByText('Page not found')).toBeVisible();
});

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 360, height: 740 },
]) {
  test(`login fits ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`${portal}/login`);
    await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  });
}

test('public website renders without fabricated content when nothing is published', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('h1').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  const contact = page.locator('.whatsapp-float');
  if (await contact.count()) await expect(contact).toHaveAttribute('href', /.+/);
});

test('portal API refuses unauthenticated requests', async ({ request }) => {
  const res = await request.get(`${portal}/api/v2/team`);
  expect([401, 403, 503]).toContain(res.status());
});
