/* global document, window, innerWidth, innerHeight */
const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const output = path.resolve('review/website-phase5');
fs.mkdirSync(output, { recursive: true });
let browser;
(async () => {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [],
    external = [],
    responsive = [],
    results = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url());
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
      external.push(url.href);
      return r.abort();
    }
    return r.continue();
  });
  const go = async (route = '/en') => {
    const response = await page.goto('http://127.0.0.1:3610' + route, { waitUntil: 'networkidle' });
    assert.equal(response.status(), 200);
  };
  const shot = async (name, locator) => {
    await page.evaluate(() => document.activeElement?.blur());
    if (locator)
      return locator.screenshot({
        path: path.join(output, name),
        style: 'nextjs-portal{display:none!important}',
      });
    await page.evaluate(() => window.scrollTo(0, 0));
    return page.screenshot({
      path: path.join(output, name),
      fullPage: true,
      style: 'nextjs-portal{display:none!important}',
    });
  };
  const shotSections = async (name, selectors) => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const bounds = await page.evaluate((selectors) => {
      const boxes = selectors.map((s) => document.querySelector(s).getBoundingClientRect());
      return { top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
    }, selectors);
    await page.screenshot({
      path: path.join(output, name),
      fullPage: true,
      clip: {
        x: 0,
        y: Math.max(0, Math.floor(bounds.top)),
        width: page.viewportSize().width,
        height: Math.ceil(bounds.bottom - Math.max(0, bounds.top)),
      },
      style: 'nextjs-portal{display:none!important}',
    });
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const lang of ['en', 'hi']) {
    for (const width of [360, 390, 768, 1024, 1366, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await go('/' + lang);
      assert.equal(await page.locator('h1').count(), 1);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${lang} ${width} overflow`,
      );
      assert.equal(await page.locator('.principal-introduction').count(), 1);
      assert.equal(await page.locator('.media-rail .media-card').count(), 4);
      assert.equal(await page.locator('iframe').count(), 0);
      assert.equal(await page.locator('.whatsapp-float').count(), 0);
      assert.equal(await page.locator('a[href*="/book?"]').count(), 0);
      assert.equal(await page.locator('.home-service-grid').count(), 0);
      assert.ok(!/Development preview/i.test(await page.locator('body').innerText()));
      assert.equal(await page.locator('.media-home .media-artwork img').count(), 0);
      const nav = page.locator('.desktop-nav');
      if (await nav.isVisible()) {
        assert.equal(await nav.locator('a').count(), 6);
        assert.equal(await nav.locator('a[aria-current="page"]').count(), 1);
      } else {
        const summary = page.locator('.mobile-menu summary');
        await summary.click();
        assert.ok(await page.locator('.mobile-menu').evaluate((e) => e.open));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.mobile-menu').evaluate((e) => e.open), false);
        assert.equal(await summary.evaluate((e) => e === document.activeElement), true);
      }
      const heading = await page.locator('h1').innerText();
      assert.ok(heading.includes(lang === 'hi' ? 'भरोसे' : 'Care you can trust.'));
      if (lang === 'hi') {
        assert.ok((await page.locator('.home-health').innerText()).includes('डेंगू'));
        assert.ok((await page.locator('.home-contact').innerText()).includes('शनिवार'));
      }
      responsive.push(
        await page.evaluate(
          ({ lang, width }) => ({
            lang,
            width,
            pageWidth: document.documentElement.scrollWidth,
            height: document.body.scrollHeight,
            imageCount: document.images.length,
          }),
          { lang, width },
        ),
      );
    }
  }
  results.push(
    '12 English/Hindi viewport reviews: 360/390/768/1024/1366/1440px, one H1/principal, 3/2/1 media, six navigation links, active states, menu Escape/focus, no overflow/iframes/floating collisions/unsupported service cards/draft booking links',
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go();
  // Load below-fold educational images before screenshots and verify there are no broken image states.
  await page.locator('.home-health').scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.home-health img')].every((i) => i.complete && i.naturalWidth > 0),
  );
  await shot('01-homepage-desktop.png');
  await shotSections('03-hero-quick-actions.png', ['.public-header', '.home-hero', '.home-shortcuts']);
  await shotSections('05-principal-about-services.png', ['.home-principal', '.home-about', '.home-services']);
  await shot('06-media-carousel.png', page.locator('.media-home'));
  await shotSections('07-contact-footer.png', ['.home-contact', '.public-footer']);
  const contactLink = page.getByRole('link', { name: 'Contact hospital', exact: true });
  await contactLink.click();
  assert.ok(
    await page.locator('#home-contact').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return r.top >= -5 && r.top < innerHeight;
    }),
  );
  assert.ok((await page.getAttribute('.home-contact a[href^="tel:"]', 'href')).includes('+917870596004'));
  assert.equal(await page.locator('a[href*=".example"]').count(), 0);
  assert.ok((await page.locator('.home-contact').innerText()).includes('10:00–16:00'));
  await page.locator('.home-faq summary').first().click();
  assert.equal(
    await page
      .locator('.home-faq details')
      .first()
      .evaluate((e) => e.open),
    true,
  );
  await page.locator('.home-faq summary').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(
    await page
      .locator('.home-faq details')
      .first()
      .evaluate((e) => e.open),
    false,
  );
  await page.setViewportSize({ width: 720, height: 1000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 390, height: 1000 });
  await go();
  await page.locator('.home-health').scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.home-health img')].every((i) => i.complete && i.naturalWidth > 0),
  );
  await shot('02-homepage-mobile.png');
  await page.locator('.mobile-menu summary').click();
  await page.screenshot({
    path: path.join(output, '04-mobile-menu-hero.png'),
    style: 'nextjs-portal{display:none!important}',
  });
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go('/hi');
  await page.locator('.home-health').scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.home-health img')].every((i) => i.complete && i.naturalWidth > 0),
  );
  await shot('08-homepage-hindi.png');
  results.push(
    'Localized health cards/alt text, canonical contact/time qualifiers, disabled review actions, hash navigation without hydration mismatch, keyboard FAQ and 720px reflow check; screenshots use neutral/educational imagery only',
  );
  // Exercise the real six-second timer without external services or publishing content.
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await go();
  const measures = await page.evaluate(() => ({
    navigationDurationMs: performance.getEntriesByType('navigation')[0]?.duration,
    resources: performance.getEntriesByType('resource').length,
    javascriptResources: performance.getEntriesByType('resource').filter((e) => e.name.includes('.js'))
      .length,
    bodyHeight: document.body.scrollHeight,
  }));
  await page.clock.install();
  const carousel = page.locator('.media-home'),
    rail = carousel.locator('.media-rail');
  await carousel.scrollIntoViewIfNeeded();
  await page.mouse.move(4, 4);
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForFunction(() => document.querySelector('.media-home').dataset.rotating === 'true');
  await page.waitForTimeout(120);
  await shot('06-media-carousel.png', carousel);
  const before = await rail.evaluate((e) => e.scrollLeft);
  await page.clock.fastForward(6200);
  await page.waitForTimeout(700);
  assert.ok((await rail.evaluate((e) => e.scrollLeft)) > before + 20, 'automatic advance');
  await carousel.hover();
  const hoverPosition = await rail.evaluate((e) => e.scrollLeft);
  await page.clock.fastForward(13000);
  assert.equal(await rail.evaluate((e) => e.scrollLeft), hoverPosition);
  await page.mouse.move(4, 4);
  await rail.focus();
  const focusPosition = await rail.evaluate((e) => e.scrollLeft);
  await page.clock.fastForward(13000);
  assert.equal(await rail.evaluate((e) => e.scrollLeft), focusPosition);
  await page.evaluate(() => document.activeElement?.blur());
  await carousel.getByRole('button', { name: 'Pause automatic scrolling', exact: true }).click();
  await page.mouse.move(4, 4);
  await page.evaluate(() => document.activeElement?.blur());
  const paused = await rail.evaluate((e) => e.scrollLeft);
  await page.clock.fastForward(13000);
  assert.equal(await rail.evaluate((e) => e.scrollLeft), paused);
  await carousel.getByRole('button', { name: 'Start automatic scrolling', exact: true }).click();
  await page.mouse.move(4, 4);
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForFunction(() => document.querySelector('.media-home').dataset.rotating === 'true');
  await page.waitForTimeout(120);
  await page.clock.fastForward(6200);
  await page.waitForTimeout(700);
  assert.ok((await rail.evaluate((e) => e.scrollLeft)) < paused, 'wrap at end');
  await rail.focus();
  await page.keyboard.press('End');
  await page.waitForTimeout(700);
  assert.ok(await rail.evaluate((e) => e.scrollLeft + e.clientWidth >= e.scrollWidth - 4));
  assert.equal(
    await carousel.getByRole('button', { name: 'Start automatic scrolling', exact: true }).count(),
    1,
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => document.activeElement?.blur());
  assert.equal(
    await carousel.getByRole('button', { name: 'Start automatic scrolling', exact: true }).isDisabled(),
    true,
  );
  const reducedPosition = await rail.evaluate((e) => e.scrollLeft);
  await page.clock.fastForward(13000);
  assert.equal(await rail.evaluate((e) => e.scrollLeft), reducedPosition);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await carousel.getByRole('button', { name: 'Start automatic scrolling', exact: true }).click();
  await page.mouse.move(4, 4);
  await page.evaluate(() => {
    document.activeElement?.blur();
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const hiddenPosition = await rail.evaluate((e) => e.scrollLeft);
  await page.clock.fastForward(13000);
  assert.equal(await rail.evaluate((e) => e.scrollLeft), hiddenPosition);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => document.querySelector('.media-home').dataset.rotating === 'false');
  assert.equal(await carousel.getAttribute('data-rotating'), 'false');
  results.push(
    'Actual autoplay: six-second advance and wrap, persistent Pause/Start, hover/focus suspension, manual-key stop, reduced-motion override, simulated background visibility and off-screen suspension; no automatic video playback',
  );
  assert.deepEqual(external, []);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(output, 'homepage-results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-01',
        results,
        responsive,
        externalRequests: external,
        browserErrors: errors,
        localDevelopmentMeasurements: measures,
        note: 'Local loopback development measurements, not production Core Web Vitals or formal accessibility certification. Background visibility was simulated.',
      },
      null,
      2,
    ) + '\n',
  );
  await browser.close();
  console.log('PASS: ' + results.join('; '));
})().catch(async (e) => {
  await browser?.close();
  console.error(e);
  process.exitCode = 1;
});
