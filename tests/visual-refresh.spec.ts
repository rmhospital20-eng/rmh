import { test, expect } from '@playwright/test';
const portal = `http://localhost:${process.env.HMS_E2E_PORTAL_PORT ?? '3001'}`;

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
]) {
  test(`login fits ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`${portal}/login?lang=hi`);
    await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
    await expect(page.locator('.role-card')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await expect(page.locator('.login-foot')).toBeVisible();
  });
}

test('patient booking retains Hindi preference', async ({ page }) => {
  await page.goto(`${portal}/book`);
  await page.getByRole('button', { name: 'हिंदी', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  await page.goto(`${portal}/book?lang=hi`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  await expect(page.getByRole('button', { name: 'हिंदी', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('photographic heroes load and WhatsApp is icon-only', async ({ page }) => {
  test.setTimeout(60000);
  const photoRoutes = new Set(['/']);
  for (const path of [
    '/',
    '/about',
    '/doctors',
    '/doctors/ananya-sharma',
    '/services',
    '/services/general-medicine',
    '/health-library',
    '/health-library/booking-guide',
    '/contact',
    '/facilities',
    '/faq',
    '/policies/privacy',
    '/request-callback',
  ]) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    if (photoRoutes.has(path)) {
      const photo = page.locator('main .care-photo img').first();
      await expect(photo).toBeVisible();
      await expect
        .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
        .toBeTruthy();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  const whatsapp = page.locator('.whatsapp-float');
  await expect(whatsapp).toHaveText('');
  await expect(whatsapp).toHaveAttribute('aria-label', /Contact/);
  const box = await whatsapp.boundingBox();
  expect(box?.width).toBe(box?.height);
});

test('image protection is scoped and motion respects accessibility preference', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const image = page.locator('.home-hero-photo img');
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate(
        (el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
      ),
    )
    .toBeTruthy();
  expect(
    await page
      .locator('h1')
      .evaluate((el) => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))),
  ).toBeTruthy();
  await page.goto(`${portal}/login`);
  expect(
    await page.locator('.login-art').evaluate((el) => getComputedStyle(el, '::before').animationName),
  ).toBe('none');
});
