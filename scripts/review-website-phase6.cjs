/* global document, window, getComputedStyle, DOMMatrixReadOnly */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const output = path.resolve('review/website-phase6');
const routes = [
  '',
  '/about',
  '/doctors',
  '/doctors/dr-ambedkar-ranjan',
  '/services',
  '/departments',
  '/facilities',
  '/contact',
  '/patient-information',
  '/booking-guide',
  '/faq',
  '/announcements',
  '/request-callback',
  '/policies/privacy',
  '/policies/terms',
  '/policies/refund',
  '/health-library',
  '/health-library/cold-flu-symptoms-home-care',
  '/blog',
  '/media-community',
  '/media-community/free-health-checkup-camp-2023',
  '/media-community/dr-ambedkar-ranjan-media-coverage-2022',
  '/media-community/sasaram-prison-health-camp-coverage-2023',
  '/media-community/migraine-awareness-akashvani-2025',
];
const forbidden =
  /development review|development preview|confirmation pending|publication approval pending|verification pending|owner.provided contact|not available for this profile|content awaits approval|स्वीकृति बाकी|पुष्टि बाकी|सत्यापन बाकी|RAJNISH MEMORIAL HOSPITAL/;
let browser;
(async () => {
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const checks = [],
    errors = [],
    external = [],
    mapEmbeds = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url());
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) return r.continue();
    if (url.hostname === 'maps.google.com') {
      mapEmbeds.add(r.request().url());
      return r.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><meta charset="utf-8"><title>Offline map transport fixture</title><body style="background:#edf4f3;font:16px system-ui;color:#33485a;padding:30px">Google Maps</body>',
      });
    }
    external.push(r.request().url());
    return r.abort();
  });
  const go = async (route) => {
    const r = await page.goto('http://127.0.0.1:3610' + route, { waitUntil: 'networkidle' });
    assert.equal(r.status(), 200, route);
  };
  const shot = async (name) => {
    if (process.argv.includes('--no-capture') && !name.startsWith('portal-')) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: path.join(output, name + '.png'),
      fullPage: true,
      style: 'nextjs-portal{display:none!important}',
    });
  };
  const captures = {
    '/about': '01-about',
    '/doctors': '02-doctors',
    '/doctors/dr-ambedkar-ranjan': '03-doctor-profile',
    '/services': '04-services',
    '/facilities': '05-facilities',
    '/contact': '06-contact',
    '/patient-information': '07-patient-information',
    '/booking-guide': '08-booking-guide',
    '/health-library': '09-health-library',
    '/health-library/cold-flu-symptoms-home-care': '10-article',
    '/faq': '11-faq',
    '/policies/privacy': '12-policy-state',
    '/media-community': '13-media',
  };
  for (const lang of ['en', 'hi'])
    for (const route of routes) {
      await go('/' + lang + route);
      const text = await page.locator('body').innerText();
      assert.ok(!forbidden.test(text), lang + route + ': unwanted copy');
      assert.equal(await page.locator('main h1').count(), 1, lang + route + ': h1');
      assert.equal(await page.locator('.public-header').count(), 1);
      assert.equal(await page.locator('footer .location-map iframe').count(), 1);
      assert.equal(await page.locator('iframe[src*="youtube"]').count(), 0);
      assert.equal(await page.locator('a[href*="/book?doctor=dr-ambedkar-ranjan"]').count(), 0);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2));
      await page.waitForTimeout(40);
      assert.ok(
        Math.abs((await page.locator('.public-header').boundingBox()).y) <= 1,
        lang + route + ': header remains visible',
      );
      if (lang === 'en' && captures[route]) await shot(captures[route]);
      if (lang === 'hi' && ['/contact', '/booking-guide'].includes(route)) await shot('hi-' + route.slice(1));
      checks.push({
        route: '/' + lang + route,
        status: 200,
        stickyHeader: true,
        mapInFooter: true,
        visitorCopy: 'clean',
      });
    }
  for (const route of [
    '/en/no-such-page',
    '/en/doctors/no-such-doctor',
    '/en/services/no-such-service',
    '/en/health-library/no-such-article',
    '/en/media-community/no-such-story',
    '/en/policies/privacy?version=nonexistent',
  ]) {
    const r = await page.goto('http://127.0.0.1:3610' + route, { waitUntil: 'networkidle' });
    assert.ok([200, 404].includes(r.status()), route);
    await page.getByRole('heading', { name: 'Page not found', exact: true }).waitFor();
    assert.match(await page.locator('main').innerText(), /Page not found/, route);
    checks.push({
      route,
      status: r.status(),
      state: 'not found; streamed Next responses may carry HTTP 200',
    });
  }
  for (const width of [360, 390, 768, 1024, 1366, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const route of ['/en/contact', '/hi/booking-guide', '/en/doctors/dr-ambedkar-ranjan']) {
      await go(route);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
        width + route + ': horizontal overflow',
      );
      assert.equal(await page.locator('html').evaluate((e) => getComputedStyle(e).scrollbarWidth), 'thin');
      if (width === 390) await shot('mobile-' + route.split('/').pop());
    }
    checks.push({
      width,
      layouts: 'contact, Hindi guide, doctor profile',
      overflow: false,
      nativeScrollbar: 'thin',
    });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go('/doctors/dr-ambedkar-ranjan?lang=en');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const stage = page.locator('.media-carousel-stage');
  await stage.scrollIntoViewIfNeeded();
  await page.mouse.move(2, 100);
  await page.waitForFunction(
    () => document.querySelector('.media-carousel-stage').dataset.rotating === 'true',
  );
  const x = () =>
    page.locator('.media-track').evaluate((e) => new DOMMatrixReadOnly(getComputedStyle(e).transform).m41);
  const first = await x();
  await page.waitForTimeout(1000);
  assert.ok((await x()) < first - 10, 'doctor carousel auto moves');
  await stage.hover();
  await page.waitForTimeout(100);
  const paused = await x();
  await page.waitForTimeout(450);
  assert.equal(await x(), paused, 'hover pauses');
  assert.equal(await page.locator('.media-carousel-controls').count(), 0);
  assert.equal(await stage.locator('.media-side-arrow').count(), 2);
  assert.equal(await stage.locator('.media-rail').evaluate((e) => getComputedStyle(e).overflowX), 'hidden');
  const head = Number(await stage.getAttribute('data-head'));
  await stage.getByRole('button', { name: 'Next story', exact: true }).click();
  await page.waitForTimeout(450);
  assert.equal(Number(await stage.getAttribute('data-head')), (head + 1) % 4);
  await stage.getByRole('button', { name: 'Previous story', exact: true }).click();
  await page.waitForTimeout(450);
  assert.equal(Number(await stage.getAttribute('data-head')), head);
  const box = await stage.boundingBox();
  for (const button of await stage.locator('.media-side-arrow').all()) {
    const b = await button.boundingBox();
    assert.ok(Math.abs(b.y + b.height / 2 - box.y - box.height / 2) < 2);
  }
  checks.push({
    doctorCarousel:
      'automatic continuous movement, hover pause, bidirectional wrap, centred arrows, hidden scrollbar',
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 900 });
  await go('/en/contact');
  const menu = page.locator('.mobile-menu');
  await menu.locator('summary').click();
  await menu.getByRole('link', { name: 'About us', exact: true }).click();
  await page.waitForURL(
    (url) =>
      url.pathname === '/en/about' || (url.pathname === '/about' && url.searchParams.get('lang') === 'en'),
  );
  assert.equal(await menu.getAttribute('open'), null);
  checks.push({ mobileNavigation: 'navigates and dismisses correctly' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const route of ['/book', '/manage-booking']) {
    const response = await page.goto('http://127.0.0.1:3613' + route, { waitUntil: 'networkidle' });
    assert.ok(response.status() < 500);
    assert.equal(await page.locator('html').evaluate((e) => getComputedStyle(e).scrollbarWidth), 'thin');
    await shot('portal-' + route.slice(1));
    checks.push({
      portalRoute: route,
      status: response.status(),
      mode: 'no backend, no submission, existing launch/auth controls',
    });
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  fs.writeFileSync(
    path.join(output, 'results.json'),
    JSON.stringify(
      {
        checks,
        browserErrors: errors,
        externalRequests: external,
        mapEmbedRequestsIntercepted: [...mapEmbeds],
        note: 'Maps were fulfilled offline to inspect dimensions and query wiring. Actual Google pin/provider accuracy and live operational workflows were not verified.',
      },
      null,
      2,
    ) + '\n',
  );
  await browser.close();
  console.log(`PASS: ${checks.length} route, responsive, navigation, carousel and portal checks.`);
})().catch(async (e) => {
  await browser?.close();
  console.error(e);
  process.exitCode = 1;
});
