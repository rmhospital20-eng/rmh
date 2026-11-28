import { test, expect } from '@playwright/test';
const portal = 'http://localhost:3001';

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 360, height: 740 },
  { width: 390, height: 844 },
]) {
  test(`login fits ${viewport.width} × ${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`${portal}/login?lang=hi`);
    await expect(page.getByRole('heading', { name: 'Welcome back.' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Language / भाषा' })).toHaveCount(0);
    await expect(page.locator('.role-card')).toHaveCount(3);
    expect(
      await page.evaluate(() => ({
        horizontal: document.documentElement.scrollWidth > innerWidth,
        vertical: document.documentElement.scrollHeight > innerHeight + 1,
      })),
    ).toEqual({ horizontal: false, vertical: false });
    await expect(page.locator('.login-foot')).toBeInViewport();
  });
}

test('staff ignores Hindi preference while patient booking retains it', async ({ page }) => {
  await page.goto(`${portal}/book`);
  await page.getByRole('button', { name: 'हिंदी', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  for (const path of [
    '/login',
    '/admin',
    '/doctor',
    '/staff',
    '/doctor/history',
    '/admin/cancellation-policy',
  ]) {
    await page.goto(`${portal}${path}?lang=hi`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-IN');
    await expect(page.locator('.language-switch')).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/[\u0900-\u097f]/);
  }
  await page.goto(`${portal}/book?lang=hi`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi-IN');
  await expect(page.getByRole('button', { name: 'हिंदी', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.goto('/?lang=hi');
  const staffLinks = page.locator('a[href*="localhost:3001/login"]');
  expect(await staffLinks.count()).toBeGreaterThan(0);
  for (const link of await staffLinks.all()) {
    await expect(link).not.toHaveAttribute('href', /lang=/);
  }
});

test('photographic heroes load and WhatsApp is icon-only', async ({ page }) => {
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
    const photo = page.locator('main .care-photo img').first();
    await expect(photo).toBeVisible();
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBeTruthy();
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
  expect(
    await page
      .locator('.animate-in')
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe('none');
  await page.goto(`${portal}/login`);
  expect(
    await page.locator('.login-art').evaluate((el) => getComputedStyle(el, '::before').animationName),
  ).toBe('none');
});
