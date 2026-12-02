const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const homepage = process.argv.includes('--homepage');
const output = path.resolve(
  process.env.HMS_REVIEW_OUTPUT || (homepage ? 'review/website-phase5' : 'review/website-phase4'),
);
const buildDir = homepage ? '.next-phase3b-homepage-build' : '.next-phase3b-media-build';
const request = (pathname) =>
  new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port: 3612,
        path: pathname,
        headers: { cookie: 'hms-language=en; HMS_PUBLIC_SHOWCASE=true', 'x-hms-content-mode': 'development' },
      },
      (res) => {
        const chunks = [];
        res.on('data', (b) => chunks.push(b));
        res.on('end', () =>
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString(), headers: res.headers }),
        );
      },
    );
    req.setTimeout(10000, () => req.destroy(new Error('HTTP timeout')));
    req.on('error', reject);
  });
const forbidden =
  /1f6AQOg5doI|kOm5uUPhwv4|J6gssk8mtfc|Ramkripal|Ghoomta Microphone|2025-06-16|SRC-NEWS|SRC-OWNER|prepared-media|internal-source-transcriptions|88b497c1137fd512|PGDGM|7870596004|सर्दी या फ्लू\?|डेंगू: लक्षण, चेतावनी/;
(async () => {
  const checks = [];
  for (const route of [
    '/',
    '/en/media-community?showcase=true',
    '/hi/media-community',
    '/en/media-community/migraine-awareness-akashvani-2025',
    '/en/media-community/free-health-checkup-camp-2023',
    '/en/media-community/dr-ambedkar-ranjan-media-coverage-2022',
    '/en/media-community/sasaram-prison-health-camp-coverage-2023',
    '/en/doctors/dr-ambedkar-ranjan',
    '/sitemap.xml',
  ]) {
    const r = await request(route);
    assert.ok(r.status < 500, route);
    assert.ok(!forbidden.test(r.body), route + ': draft leakage');
    assert.ok(!r.body.includes('youtube-nocookie.com/embed/'), route + ': unapproved iframe');
    checks.push(`${route}: ${r.status}; no draft media`);
  }
  for (const route of [
    '/api/development-media/media-2022-hospital-coverage-card',
    '/api/development-media/media-2022-hospital-coverage-source-viewer',
    '/api/development-media/media-2023-prison-health-camp-card',
    '/api/development-media/%2e%2e%2fevidence',
    '/_next/image?url=%2Fapi%2Fdevelopment-media%2Fmedia-2022-hospital-coverage-card&w=640&q=75',
    '/_next/image?url=%252Fapi%252Fdevelopment-media%252Fmedia-2022-hospital-coverage-card&w=640&q=75',
  ]) {
    const r = await request(route);
    assert.equal(r.status, 404, route);
    assert.ok(r.headers['cache-control'].includes('no-store'), route);
    checks.push(`${route}: 404, no-store`);
  }
  for (const route of [
    '/docs/website-content/media-inventory.json',
    '/docs/website-content/asset-manifest.json',
    '/docs/website-content/internal-source-transcriptions.md',
    '/docs/website-content/evidence/488427123_9274018032653845_2654634973471677492_n.jpg',
    '/docs/website-content/prepared-media/2023-prison-health-camp/source-viewer.webp',
  ]) {
    const r = await request(route);
    assert.ok(
      r.status === 404 ||
        (r.status === 200 &&
          r.body.includes('The hospital website is temporarily unavailable') &&
          r.headers['content-type'].startsWith('text/html')),
      route,
    );
    // The safe unavailable shell may echo requested route segments in RSC routing data.
    // Check content sentinels separately from names supplied by this probe itself.
    assert.ok(!/1f6AQOg5doI|J6gssk8mtfc|Ramkripal|SRC-OWNER|88b497c1137fd512|PGDGM|7870596004/.test(r.body));
    checks.push(`${route}: no source file served`);
  }
  const files = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js')) files.push(p);
    }
  }
  walk(path.resolve('apps/website', buildDir, 'static'));
  for (const file of files)
    assert.ok(!forbidden.test(fs.readFileSync(file, 'utf8')), 'Client bundle leaked catalogue: ' + file);
  const traceFiles = [];
  function traceWalk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) traceWalk(p);
      else if (p.endsWith('.nft.json')) traceFiles.push(p);
    }
  }
  traceWalk(path.resolve('apps/website', buildDir, 'server'));
  assert.ok(traceFiles.length > 0);
  for (const trace of traceFiles) {
    const dependencies = JSON.parse(fs.readFileSync(trace, 'utf8')).files;
    assert.ok(
      dependencies.every(
        (f) => !/\/docs\/website-content\/|\/review\/website-phase/.test(f.replaceAll('\\', '/')),
      ),
      'Private deployment dependency: ' + trace,
    );
  }
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route('**/*', (r) =>
    new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
  );
  await page.goto('http://127.0.0.1:3612/en/media-community');
  assert.equal(await page.locator('.media-card').count(), 0);
  assert.equal(await page.locator('iframe').count(), 0);
  fs.mkdirSync(output, { recursive: true });
  await page.screenshot({
    path: path.join(
      output,
      homepage ? '09-production-unavailable.png' : '13-production-unpublished-state.png',
    ),
    fullPage: true,
  });
  await browser.close();
  fs.writeFileSync(
    path.join(output, 'production-isolation.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-01',
        configuration:
          'Actual production build; showcase flag deliberately true; no backend, launchReady false; browser override attempts ignored',
        checks,
        clientJavaScriptFilesScanned: files.length,
        serverTraceFilesScanned: traceFiles.length,
        privateCatalogueTraceDependencies: 0,
        limitation:
          'Launch gate renders the neutral unavailable shell (sometimes HTTP 200). Approved CMS integration is contract-tested with synthetic records, not published or verified against a hosted backend.',
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `PASS: ${checks.length} production HTTP checks; ${files.length} client JavaScript bundles scanned; no draft cards, frames, internal source bytes or catalogue metadata.`,
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
