/* global document, innerWidth */
const { chromium } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const output = path.resolve('review/website-phase3');
fs.mkdirSync(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  const results = [];
  const go = async (route) => {
    const r = await page.goto('http://127.0.0.1:3610' + route, { waitUntil: 'domcontentloaded' });
    assert.equal(r.status(), 200);
    await page.locator('h1').first().waitFor();
  };
  await go('/en');
  await page
    .locator('.principal-introduction')
    .screenshot({ path: path.join(output, 'home-principal-desktop.png') });
  assert.equal(await page.getByText('Dr. Ananya Sharma', { exact: true }).count(), 0);
  assert.equal(await page.locator('a[href*="book?doctor="]').count(), 0);
  results.push(
    'Desktop principal section: owner identity, neutral portrait, no fictional doctors or draft booking link',
  );
  await page.setViewportSize({ width: 390, height: 1000 });
  await page
    .locator('.principal-introduction')
    .screenshot({ path: path.join(output, 'home-principal-mobile.png') });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  results.push('390px principal layout: no horizontal overflow');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await go('/en/doctors');
  assert.equal(await page.locator('.doctor-directory-card').count(), 1);
  await page.screenshot({ path: path.join(output, 'doctor-directory.png'), fullPage: true });
  await go('/en/doctors/dr-ambedkar-ranjan');
  assert.equal(await page.locator('a[href*="book?doctor="]').count(), 0);
  await page.screenshot({ path: path.join(output, 'principal-profile.png'), fullPage: true });
  await go('/en/about');
  await page.screenshot({ path: path.join(output, 'about-leadership.png'), fullPage: true });
  await go('/hi/doctors/dr-ambedkar-ranjan');
  await page.getByRole('heading', { name: 'डॉ. अंबेडकर रंजन', exact: true }).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'hi-IN');
  await page.screenshot({ path: path.join(output, 'principal-profile-hindi.png'), fullPage: true });
  const profileLinks = await page
    .locator('a[href*="/doctors/"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  assert.ok(profileLinks.every((href) => /lang=hi|\/hi\//.test(href)));
  results.push(
    'Directory, detailed profile, About and Hindi profile render; language-aware profile links retained',
  );
  await page.setViewportSize({ width: 390, height: 1000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  results.push('Hindi profile mobile layout: no horizontal overflow');
  fs.writeFileSync(
    path.join(output, 'results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-01',
        results,
        source: 'Actual isolated local Next development server; all non-loopback requests blocked',
      },
      null,
      2,
    ) + '\n',
  );
  await browser.close();
  console.log('PASS: ' + results.join('; '));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
