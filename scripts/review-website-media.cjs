/* global document, innerWidth, getComputedStyle, window */
const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const fixture = require('./media-component-fixture.cjs');
const output = path.resolve(process.env.HMS_REVIEW_OUTPUT || 'review/website-phase4');
fs.mkdirSync(output, { recursive: true });
let browser;
(async () => {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const requests = [],
    errors = [],
    results = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname)) {
      requests.push(u.href);
      return route.abort();
    }
    return route.continue();
  });
  const go = async (route) => {
    const response = await page.goto('http://127.0.0.1:3610' + route, { waitUntil: 'networkidle' });
    assert.equal(response.status(), 200);
    await page.locator('h1').first().waitFor();
  };
  const screenshot = async (name, locator) => {
    if (locator)
      return locator.screenshot({
        path: path.join(output, name),
        style: '.site-header,.skip-link{visibility:hidden!important}',
      });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    return page.screenshot({ path: path.join(output, name), fullPage: true });
  };
  await go('/en');
  const carousel = page.locator('.media-home');
  await screenshot('01-home-carousel-desktop.png', carousel);
  const rail = page.locator('.media-rail');
  assert.equal(await rail.locator('.media-card').count(), 4);
  await carousel.getByRole('button', { name: 'Next story' }).click();
  await page.waitForFunction(() => document.querySelector('.media-rail').scrollLeft > 10);
  await rail.focus();
  await page.keyboard.press('Home');
  await page.waitForFunction(() => document.querySelector('.media-rail').scrollLeft < 4);
  await page.keyboard.press('End');
  await page.waitForFunction(() => {
    const r = document.querySelector('.media-rail');
    return r.scrollLeft + r.clientWidth >= r.scrollWidth - 4;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('Home');
  assert.equal(await rail.evaluate((r) => r.scrollLeft), 0);
  await page.setViewportSize({ width: 390, height: 1000 });
  await screenshot('02-home-carousel-mobile.png', carousel);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const mobile = await rail.evaluate((r) => ({
    rail: r.clientWidth,
    card: r.firstElementChild.getBoundingClientRect().width,
  }));
  assert.ok(Math.abs(mobile.rail - mobile.card) < 12);
  await carousel.getByRole('button', { name: 'Next story' }).click();
  await page.setViewportSize({ width: 820, height: 1000 });
  const tablet = await rail.evaluate((r) => ({
    rail: r.clientWidth,
    card: r.firstElementChild.getBoundingClientRect().width,
  }));
  assert.ok(Math.abs(tablet.rail - (tablet.card * 2 + 24)) < 12);
  results.push(
    'Manual carousel: four canonical stories; desktop/mobile/tablet geometry; buttons, Home/End, reduced motion and no overflow',
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go('/en/media-community');
  assert.equal(await page.locator('.media-grid .media-card').count(), 4);
  assert.equal(await page.locator('.media-timeline li').count(), 6);
  await screenshot('03-archive-desktop.png');
  await page.getByRole('button', { name: 'Radio', exact: true }).click();
  assert.equal(await page.locator('.media-grid .media-card').count(), 1);
  await page.getByRole('searchbox').fill('Akashvani');
  assert.equal(await page.locator('.media-grid .media-card').count(), 1);
  await screenshot('04-archive-filtered.png', page.locator('.media-archive'));
  await page.getByRole('searchbox').fill('no-such-media');
  await page.getByRole('heading', { name: 'No stories to show' }).waitFor();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  assert.equal(await page.locator('.media-grid .media-card').count(), 4);
  const slugs = [
    'migraine-awareness-akashvani-2025',
    'free-health-checkup-camp-2023',
    'dr-ambedkar-ranjan-media-coverage-2022',
    'sasaram-prison-health-camp-coverage-2023',
  ];
  for (const slug of slugs) {
    await go('/en/media-community/' + slug);
    assert.equal(await page.locator('.media-story h1').count(), 1);
    assert.equal(await page.locator('iframe').count(), 0);
    assert.equal(await page.locator('.media-share-actions').count(), 0);
    assert.ok(!(await page.locator('title').innerText()).includes('Ramkripal'));
    if (slug.startsWith('migraine')) {
      assert.equal(await page.locator('audio').count(), 0);
      assert.ok((await page.locator('.media-provenance').innerText()).includes('Owner-reported date only'));
    }
    if (slug.startsWith('free')) {
      assert.equal(await page.locator('.media-video').count(), 2);
      await screenshot('05-memorial-story.png');
    }
    if (slug.startsWith('sasaram')) {
      assert.equal(await page.locator('.media-newspaper').count(), 2);
      assert.ok((await page.locator('.media-provenance').innerText()).includes('different sessions'));
    }
  }
  assert.deepEqual(requests, []);
  await go('/en/media-community/dr-ambedkar-ranjan-media-coverage-2022');
  await page.getByRole('button', { name: 'Preview video interaction' }).click();
  await page.getByText('Inert local demonstration.', { exact: false }).waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
  await screenshot('06-inert-video-interaction.png', page.locator('.media-video'));
  const viewer = page.locator('.media-newspaper');
  await viewer.getByRole('button', { name: 'Zoom in', exact: true }).first().click();
  assert.equal(await viewer.locator('output').first().innerText(), '150%');
  const fit = await viewer
    .locator('img')
    .first()
    .evaluate((img) => getComputedStyle(img).objectFit);
  assert.equal(fit, 'contain');
  await viewer.getByRole('button', { name: 'Reset', exact: true }).first().click();
  assert.equal(await viewer.locator('output').first().innerText(), '100%');
  await page.getByRole('button', { name: 'Open enlarged viewer' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const viewport = dialog.locator('.media-viewer-viewport');
  await viewport.focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  assert.ok(await viewport.evaluate((r) => r.scrollLeft > 0));
  await screenshot('07-newspaper-viewer-neutral-sample.png', dialog);
  await page.keyboard.press('Escape');
  assert.equal(await dialog.count(), 0);
  assert.equal(
    await page
      .getByRole('button', { name: 'Open enlarged viewer' })
      .evaluate((e) => e === document.activeElement),
    true,
  );
  results.push(
    'Four detail routes; 3 video references; inert local click state; original clipping pixels withheld; contain/zoom/reset/modal/Escape/keyboard pan',
  );
  await go('/hi/media-community');
  await page.getByRole('searchbox').fill('आकाशवाणी');
  assert.equal(await page.locator('.media-grid .media-card').count(), 1);
  await page.getByRole('button', { name: 'रेडियो', exact: true }).click();
  await screenshot('08-archive-hindi.png');
  assert.equal(await page.locator('html').getAttribute('lang'), 'hi-IN');
  await page.setViewportSize({ width: 390, height: 1000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await go('/hi/media-community/free-health-checkup-camp-2023');
  await page.getByRole('button', { name: 'वीडियो का नमूना देखें' }).first().click();
  assert.equal(await page.locator('iframe').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await screenshot('09-story-hindi-mobile.png');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go('/en/doctors/dr-ambedkar-ranjan');
  assert.equal(await page.locator('a[href*="book?doctor="]').count(), 0);
  assert.equal(await page.locator('.media-rail .media-card').count(), 4);
  await screenshot('10-doctor-related-media.png', page.locator('.media-home'));
  results.push(
    'EN/HI category/search/empty state, six timeline references, Hindi artwork overlays, mobile story and unchanged disabled draft booking',
  );
  // Deny sensitive files even in explicit development; safe samples have no-store responses.
  const safe = await page.request.get(
    'http://127.0.0.1:3610/api/development-media/media-2022-hospital-coverage-card',
  );
  assert.equal(safe.status(), 200);
  assert.ok(safe.headers()['cache-control'].includes('no-store'));
  const manifest = JSON.parse(fs.readFileSync('docs/website-content/asset-manifest.json', 'utf8'));
  const safeIds = manifest.assets
    .filter(
      (a) =>
        a.preparedInPhase === 2 &&
        a.sourcePixelsUsed === false &&
        ['card', 'card-mobile', 'social', 'video-poster'].includes(a.variant),
    )
    .map((a) => a.id);
  assert.equal(safeIds.length, 15);
  for (const id of safeIds)
    assert.equal(
      (await page.request.get('http://127.0.0.1:3610/api/development-media/' + id)).status(),
      200,
      id,
    );
  for (const id of [
    'media-2022-hospital-coverage-source-viewer',
    'media-2023-prison-health-camp-source-viewer',
    'asset-profile-clipping',
    'contact-sheet',
    '..%2Fevidence',
  ])
    assert.equal((await page.request.get('http://127.0.0.1:3610/api/development-media/' + id)).status(), 404);
  assert.equal(
    (
      await page.request.get(
        'http://127.0.0.1:3610/_next/image?url=%2Fapi%2Fdevelopment-media%2Fmedia-2022-hospital-coverage-card&w=640&q=75',
      )
    ).status(),
    404,
  );
  assert.deepEqual(requests, []);
  results.push(
    'Development asset API permits manifest-selected neutral graphics only; original/clipping/traversal/optimizer requests denied',
  );
  // Test actual approved-player branches using an offline React fixture, never publishing a CMS record.
  await page.setContent(
    '<main class="media-story" style="padding:30px"><div id="media-fixture"></div></main>',
  );
  await page.addStyleTag({
    content:
      fs.readFileSync('apps/website/app/media-community.css', 'utf8') +
      'body{font-family:Arial,sans-serif;line-height:1.7} .site-container{width:min(1180px,calc(100% - 48px));margin:auto} .site-section{padding-block:48px}',
  });
  await page.addScriptTag({ content: fixture() });
  const video = {
    id: 'J6gssk8mtfc',
    title: { en: 'Offline player fixture', hi: 'नमूना' },
    publisher: { en: 'Synthetic test publisher', hi: 'नमूना' },
    embed: true,
  };
  await page.evaluate((v) => window.renderMediaFixture('ClickToLoadVideo', { video: v }), video);
  await page.getByRole('button', { name: 'Load video' }).waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
  let mockedFrames = 0;
  await page.route('https://www.youtube-nocookie.com/embed/**', (route) => {
    mockedFrames++;
    return route.fulfill({
      contentType: 'text/html',
      body: '<meta charset="utf-8"><style>body{color:white;font:16px Arial,sans-serif;padding:24px}</style><p>Offline provider response - no real playback</p>',
    });
  });
  await page.getByRole('button', { name: 'Load video' }).click();
  await page.getByText('Video unavailable in the player?', { exact: false }).waitFor();
  assert.equal(
    await page.locator('iframe').getAttribute('src'),
    'https://www.youtube-nocookie.com/embed/J6gssk8mtfc',
  );
  assert.equal(mockedFrames, 1);
  await screenshot('11-offline-approved-player-fixture.png');
  await page.evaluate(() => window.fixtureRoot.unmount());
  await page.evaluate(() => {
    delete window.fixtureRoot;
  });
  await page.clock.install();
  await page.unroute('https://www.youtube-nocookie.com/embed/**');
  await page.route('https://www.youtube-nocookie.com/embed/**', () => {});
  await page.evaluate((v) => window.renderMediaFixture('ClickToLoadVideo', { video: v }), video);
  await page.getByRole('button', { name: 'Load video' }).click();
  await page.clock.fastForward(16000);
  await page.getByText('The player could not load.', { exact: false }).waitFor();
  assert.equal(await page.locator('iframe').count(), 0);
  assert.equal(
    await page.getByRole('link', { name: 'Watch source on YouTube (new window)' }).getAttribute('href'),
    'https://www.youtube.com/watch?v=J6gssk8mtfc',
  );
  results.push(
    'Real video component in isolated synthetic fixture: no initial iframe, exact nocookie URL on click, mocked load and timeout fallback; no live provider playback claimed',
  );
  await page.evaluate(() => window.renderMediaFixture('MediaArchive', { stories: [] }));
  await page.getByRole('heading', { name: 'No stories to show' }).waitFor();
  await screenshot('12-empty-archive-offline-fixture.png');
  await page.evaluate(() => window.renderMediaFixture('MediaCarousel', { stories: [] }));
  assert.equal(await page.locator('.media-home').count(), 0);
  const syntheticStory = {
    slug: 'synthetic-approved-story',
    title: { en: 'Synthetic sharing test', hi: 'नमूना' },
    summary: { en: 'Offline fixture', hi: 'नमूना' },
    body: { en: 'Not published', hi: 'नमूना' },
    publisher: { en: 'Synthetic publisher', hi: 'नमूना' },
    categories: ['Newspaper'],
    dates: [],
    draft: false,
    provisional: false,
    clips: [],
    videos: [],
    sources: [],
    timeline: [],
    order: 1,
    featured: false,
  };
  await page.evaluate((s) => {
    window.sharedFixture = null;
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data) => {
        window.sharedFixture = data;
      },
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (data) => {
          window.copiedFixture = data;
        },
      },
    });
    window.renderMediaFixture('MediaStoryPage', {
      story: s,
      related: [],
      origin: 'https://hospital.example',
    });
  }, syntheticStory);
  await page.getByRole('button', { name: 'Copy link', exact: true }).click();
  assert.equal(
    await page.evaluate(() => window.copiedFixture),
    'https://hospital.example/en/media-community/synthetic-approved-story',
  );
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  assert.equal((await page.evaluate(() => window.sharedFixture)).title, syntheticStory.title.en);
  const whatsapp = new URL(await page.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href'));
  assert.equal(whatsapp.hostname, 'wa.me');
  assert.equal(whatsapp.pathname, '/');
  assert.ok(
    whatsapp.searchParams
      .get('text')
      .includes('https://hospital.example/en/media-community/synthetic-approved-story'),
  );
  results.push(
    'Offline approved-content fixtures: empty archive, fully hidden empty carousel, explicit copy/native-share payload and generic WhatsApp sharing URL',
  );
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(output, 'interaction-results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-01',
        results,
        externalRequestsFromOrdinaryPages: requests,
        browserErrors: errors,
        note: 'All external requests blocked; synthetic provider response and timeout tested offline. Screenshots contain neutral artwork only.',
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
