/* global document, innerWidth, getComputedStyle, DOMMatrixReadOnly */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const output = path.resolve('review/website-refinements');
fs.mkdirSync(output, { recursive: true });
let browser;
const unwanted =
  /development review|development profile|design preview|development preview|publication approval pending|verification pending|confirmation pending|owner.provided contact|owner.reported|reported fee|not available for this profile|content awaits approval|local review|inert local|proposed care philosophy|proposed patient.centred|स्वीकृति बाकी|पुष्टि बाकी|सत्यापन बाकी|विकास समीक्षा|विकास प्रोफ़ाइल|प्रस्तावित देखभाल|प्रस्तावित रोगी/gi;
(async () => {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [],
    external = [],
    checks = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.route('**/*', (r) => {
    const host = new URL(r.request().url()).hostname;
    if (!['localhost', '127.0.0.1'].includes(host)) {
      external.push(r.request().url());
      return r.abort();
    }
    return r.continue();
  });
  const go = async (route) => {
    const r = await page.goto('http://127.0.0.1:3610' + route, { waitUntil: 'networkidle' });
    assert.equal(r.status(), 200, route);
  };
  const routes = [
    '',
    '/doctors',
    '/doctors/dr-ambedkar-ranjan',
    '/about',
    '/services',
    '/facilities',
    '/contact',
    '/patient-information',
    '/booking-guide',
    '/faq',
    '/media-community',
    '/media-community/migraine-awareness-akashvani-2025',
    '/media-community/free-health-checkup-camp-2023',
    '/media-community/dr-ambedkar-ranjan-media-coverage-2022',
    '/media-community/sasaram-prison-health-camp-coverage-2023',
    '/health-library',
    '/health-library/cold-flu-symptoms-home-care',
    '/policies/privacy',
    '/request-callback',
  ];
  for (const language of ['en', 'hi'])
    for (const route of routes) {
      await go('/' + language + route);
      const text = await page.locator('body').innerText();
      assert.equal(text.match(unwanted), null, language + route);
      assert.equal(
        await page
          .locator(
            '.identity-preview-banner,.photo-caption,.principal-review-note,.doctor-booking-unavailable',
          )
          .count(),
        0,
      );
      assert.equal(await page.locator('a[href*="book?doctor="]').count(), 0);
      if (route === '/doctors') {
        assert.equal(await page.locator('.doctor-directory-card').count(), 1);
        assert.equal(await page.getByText('₹600', { exact: true }).count(), 0);
      }
      checks.push(language + (route || '/') + ': clean presentation, existing operational guards retained');
    }
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await go('/en');
    const stage = page.locator('.media-carousel-stage'),
      rail = stage.locator('.media-rail');
    assert.equal(await rail.locator('.media-card').count(), 4);
    assert.equal(
      await rail.locator('[data-story]').evaluateAll((els) => new Set(els.map((e) => e.dataset.story)).size),
      4,
    );
    assert.equal(await stage.locator('button').count(), 2);
    assert.equal(await page.locator('.media-carousel-controls,.media-rotation').count(), 0);
    assert.equal(await rail.evaluate((e) => getComputedStyle(e).overflowX), 'hidden');
    assert.equal(await rail.evaluate((e) => getComputedStyle(e).scrollbarWidth), 'none');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(
      await page
        .locator(
          '.home-hero [href*="/book"],.home-shortcuts [href*="/book"],.principal-actions [href*="/book"]',
        )
        .count(),
      0,
    );
    const visibleAppointmentLinks = await page.getByRole('link', { name: 'Appointments', exact: true }).all();
    let visibleCount = 0;
    for (const link of visibleAppointmentLinks) if (await link.isVisible()) visibleCount++;
    assert.ok(visibleCount <= 1);
    const boxes = await stage.evaluate((e) => {
      const rail = e.querySelector('.media-rail').getBoundingClientRect();
      return [...e.querySelectorAll('.media-side-arrow')].map((b) => {
        const box = b.getBoundingClientRect();
        return {
          centre: box.top + box.height / 2,
          expected: rail.top + rail.height / 2,
          left: box.left,
          right: box.right,
        };
      });
    });
    assert.ok(boxes.every((b) => Math.abs(b.centre - b.expected) < 2 && b.left >= 0 && b.right <= width));
    checks.push(
      width +
        'px: four real cards, no clones/scrollbar/top controls, two centred side arrows, no repeated booking CTAs',
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.clock.install();
  await go('/en');
  const stage = page.locator('.media-carousel-stage'),
    track = stage.locator('.media-track');
  await stage.scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await page.waitForFunction(
    () => document.querySelector('.media-carousel-stage').dataset.rotating === 'true',
  );
  await page.waitForTimeout(100);
  const read = () =>
    track.evaluate((e) => ({
      x: new DOMMatrixReadOnly(getComputedStyle(e).transform).m41,
      step: e.firstElementChild.getBoundingClientRect().width + 24,
      head: Number(e.parentElement.parentElement.dataset.head),
    }));
  const first = await read();
  await page.clock.runFor(1400);
  const advancing = await read();
  assert.ok(advancing.x < first.x - 15, 'continuous motion');
  await stage.hover();
  await page.waitForFunction(
    () => document.querySelector('.media-carousel-stage').dataset.rotating === 'false',
  );
  const hover = await read();
  await page.clock.runFor(1200);
  assert.equal((await read()).x, hover.x);
  await page.mouse.move(2, 2);
  await page.waitForFunction(
    () => document.querySelector('.media-carousel-stage').dataset.rotating === 'true',
  );
  const beforeBoundary = await read();
  const untilBoundary = Math.max(0, ((beforeBoundary.step + beforeBoundary.x - 3) / 24) * 1000);
  await page.clock.runFor(untilBoundary);
  const originalHead = Number(await stage.getAttribute('data-head'));
  const nextSlug = await track.locator('[data-story]').nth(1).getAttribute('data-story');
  const nextCard = track.locator(`[data-story="${nextSlug}"]`);
  const leftBefore = (await nextCard.boundingBox()).x;
  await page.clock.runFor(300);
  const leftAfter = (await nextCard.boundingBox()).x;
  assert.equal(Number(await stage.getAttribute('data-head')), (originalHead + 1) % 4);
  assert.ok(Math.abs(leftAfter - leftBefore) < 12, 'card boundary must not rewind or visibly jump');
  await page.clock.runFor(((3 * beforeBoundary.step + 5) / 24) * 1000);
  assert.equal(Number(await stage.getAttribute('data-head')), originalHead, 'complete loop');
  await stage.hover();
  await page.clock.runFor(20);
  const headBefore = Number(await stage.getAttribute('data-head'));
  await stage.getByRole('button', { name: 'Previous story', exact: true }).click();
  await page.waitForTimeout(100);
  await page.clock.runFor(500);
  assert.equal(Number(await stage.getAttribute('data-head')), (headBefore + 3) % 4);
  await stage.getByRole('button', { name: 'Next story', exact: true }).click();
  await page.waitForTimeout(100);
  await page.clock.runFor(500);
  assert.equal(Number(await stage.getAttribute('data-head')), headBefore);
  await page.mouse.move(2, 2);
  await stage.locator('.media-rail').focus();
  await page.waitForFunction(
    () => document.querySelector('.media-carousel-stage').dataset.rotating === 'false',
  );
  const focused = await read();
  await page.clock.runFor(800);
  assert.equal((await read()).x, focused.x);
  await page.evaluate(() => document.activeElement?.blur());
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForTimeout(100);
  const reduced = await read();
  await page.clock.runFor(1400);
  assert.equal((await read()).x, reduced.x);
  checks.push(
    'Continuous movement, hover/focus pause, seamless card boundary, complete loop, bidirectional arrow wrap and reduced-motion preference passed',
  );
  await page.evaluate(() => document.activeElement?.blur());
  await page.screenshot({
    path: path.join(output, 'homepage-desktop.png'),
    fullPage: true,
    style: 'nextjs-portal{display:none!important}',
  });
  await stage.screenshot({
    path: path.join(output, 'seamless-carousel.png'),
    style: 'nextjs-portal{display:none!important}',
  });
  await page.setViewportSize({ width: 390, height: 1000 });
  await go('/en');
  await page.screenshot({
    path: path.join(output, 'homepage-mobile.png'),
    fullPage: true,
    style: 'nextjs-portal{display:none!important}',
  });
  await go('/en/doctors');
  await page.screenshot({
    path: path.join(output, 'doctor-directory.png'),
    fullPage: true,
    style: 'nextjs-portal{display:none!important}',
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  fs.writeFileSync(
    path.join(output, 'results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-01',
        checks,
        browserErrors: errors,
        externalRequests: external,
        note: 'Actual isolated local website. Browser animation time accelerated for complete-loop testing. No source media permissions or operational publication flags changed.',
      },
      null,
      2,
    ) + '\n',
  );
  await browser.close();
  console.log(
    'PASS: ' +
      checks.length +
      ' route/layout/loop checks; no visitor-facing review text, duplicate carousel cards, browser errors or external requests.',
  );
})().catch(async (e) => {
  await browser?.close();
  console.error(e);
  process.exitCode = 1;
});
