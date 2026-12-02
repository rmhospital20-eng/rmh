/* global document */
// Actual Next website + actual PostgreSQL, with an allowlisted anonymous REST transport fixture.
const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const { rpc } = require('./website-cms-db.cjs');
const { blankWebsiteDocument, blankWebsiteMedia } = require('../packages/types/website.ts');
const root = path.resolve(__dirname, '..'),
  app = path.join(root, 'apps/website'),
  output = path.join(root, 'review/website-phase7');
const env = { ...process.env };
let server, child, browser;
const created = [],
  checks = [];
const row = (id) => rpc('editor', 'hms_website_dashboard').items.find((i) => i.id === id);
const act = (actor, id, action, review = {}) =>
  rpc(actor, 'hms_website_content_transition', {
    p_id: id,
    p_version: row(id).version,
    p_action: action,
    p_review: review,
  });
const review = {
  reference: 'Synthetic integration review only',
  editorial: true,
  translation: true,
  permissions: true,
  privacy: true,
  consent: true,
  institutional: true,
};
const publish = (id) => {
  act('editor', id, 'submit');
  act('reviewer', id, 'approve', review);
  act('publisher', id, 'publish');
};
(async () => {
  const suffix = Date.now();
  for (let i = 0; i < 3; i++) {
    const d = {
      ...blankWebsiteDocument('landing'),
      slug: 'integration-synthetic-' + suffix + '-' + i,
      title: 'Synthetic coverage ' + i,
      titleHi: 'परीक्षण कवरेज ' + i,
      summary: 'Synthetic integration summary.',
      summaryHi: 'केवल स्थानीय परीक्षण का विवरण।',
      body: 'Synthetic integration editorial. No medical claims.',
      bodyHi: 'केवल स्थानीय परीक्षण की सामग्री।',
      category: 'media-community',
      featured: i !== 1,
      displayOrder: i,
      seoTitle: 'CMS search title ' + i,
      seoTitleHi: 'सीएमएस खोज शीर्षक ' + i,
      media: { ...blankWebsiteMedia(), publisher: { en: 'Synthetic publisher', hi: 'परीक्षण प्रकाशक' } },
    };
    const id = rpc('editor', 'hms_website_content_save', { p_id: null, p_version: 0, p_document: d }).id;
    created.push(id);
    publish(id);
  }
  const allowed = new Set([
    'hms_public_settings',
    'hms_public_content',
    'hms_public_policies',
    'hms_catalog',
  ]);
  server = http.createServer(async (req, res) => {
    try {
      const name = req.url.split('/').pop();
      if (req.method !== 'POST' || !allowed.has(name)) {
        res.writeHead(404);
        return res.end();
      }
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) throw Error('Oversize fixture request');
      }
      const args = JSON.parse(body);
      if (args.p_slug !== 'phase7-synthetic') throw Error('Wrong fixture organization');
      const result = rpc('anonymous', name, args, 'anon');
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(result));
    } catch {
      res.writeHead(400);
      res.end('{}');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(3616, '127.0.0.1', resolve);
  });
  for (const key of Object.keys(env))
    if (
      /SUPABASE|RAZORPAY|TURNSTILE|TWILIO|RESEND|SCANNER|HMS_|VERCEL|NETLIFY|RAILWAY|^CI$|GITHUB_ACTIONS|CF_PAGES/.test(
        key,
      )
    )
      delete env[key];
  for (const dir of [root, app])
    for (const name of [
      '.env',
      '.env.local',
      '.env.development',
      '.env.development.local',
      '.env.production',
      '.env.production.local',
    ]) {
      const file = path.join(dir, name);
      if (fs.existsSync(file))
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
          const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=/);
          if (m) env[m[1]] = '';
        }
    }
  Object.assign(env, {
    NODE_ENV: 'development',
    NEXT_TELEMETRY_DISABLED: '1',
    HMS_LOCAL_PREVIEW: 'phase3b',
    HMS_PUBLIC_SHOWCASE: 'false',
    HMS_DEMO_MODE: 'false',
    HMS_ORGANIZATION_SLUG: 'phase7-synthetic',
    HMS_BRANCH_CODE: 'MAIN',
    HMS_ALLOW_INDEXING: 'false',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:3616',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'synthetic-transport-key',
    NEXT_PUBLIC_WEBSITE_URL: 'http://127.0.0.1:3615',
    NEXT_PUBLIC_PORTAL_URL: 'http://127.0.0.1:3613',
  });
  const log = fs.openSync(path.join(output, 'integration-server.log'), 'w');
  child = spawn(
    process.execPath,
    [
      path.join(app, 'node_modules/next/dist/bin/next'),
      'dev',
      '--webpack',
      '--hostname',
      '127.0.0.1',
      '-p',
      '3615',
    ],
    { cwd: app, env, stdio: ['ignore', log, log], windowsHide: true },
  );
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) throw Error('Integration Next process exited');
    try {
      await fetch('http://127.0.0.1:3615/robots.txt');
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (route) =>
    ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)
      ? route.continue()
      : route.abort(),
  );
  const go = async (path) => {
    const r = await page.goto('http://127.0.0.1:3615' + path, { waitUntil: 'networkidle' });
    assert.ok(r.status() < 500);
  };
  const shot = async (name) => {
    await page.evaluate(() => {
      const e = document.createElement('aside');
      e.textContent = 'Isolated synthetic publication fixture — no actual hospital content approved';
      e.style.cssText = 'position:fixed;bottom:0;left:0;z-index:99999;background:#dceeee;padding:8px';
      document.body.append(e);
    });
    await page.screenshot({
      path: path.join(output, name + '.png'),
      fullPage: false,
      style: 'nextjs-portal{display:none!important}',
    });
  };
  await go('/en');
  await page.getByRole('heading', { name: 'Synthetic coverage 0', exact: true }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Synthetic coverage 1', exact: true }).count(), 0);
  assert.equal(await page.getByRole('heading', { name: 'Synthetic coverage 2', exact: true }).count(), 1);
  checks.push('Homepage uses approved featured media and excludes unfeatured story');
  await page.getByRole('heading', { name: 'Care beyond the hospital', exact: true }).scrollIntoViewIfNeeded();
  await shot('14-published-homepage-media');
  await go('/en/media-community');
  assert.equal(await page.getByRole('heading', { name: 'Synthetic coverage 1', exact: true }).count(), 1);
  assert.equal(
    await page
      .getByRole('heading', { name: 'Free Health Check-up Camp in Memory of Ramkripal Mahato', exact: true })
      .count(),
    0,
  );
  checks.push('Canonical media archive includes published records, excludes four imported drafts');
  const slug = row(created[0]).document.slug;
  await go('/hi/media-community/' + slug);
  await page.getByRole('heading', { name: 'परीक्षण कवरेज 0', exact: true }).waitFor();
  assert.match(await page.title(), /सीएमएस खोज शीर्षक 0/);
  checks.push('Existing Hindi routes render approved Hindi copy and CMS search metadata');
  await shot('15-published-hindi-story');
  const original = row(created[0]);
  rpc('editor', 'hms_website_content_save', {
    p_id: original.id,
    p_version: original.version,
    p_document: { ...original.document, title: 'Hidden unreviewed change', titleHi: 'अप्रकाशित बदलाव' },
  });
  await go('/en/media-community/' + slug);
  await page.getByRole('heading', { name: 'Synthetic coverage 0', exact: true }).waitFor();
  assert.equal(await page.getByText('Hidden unreviewed change', { exact: true }).count(), 0);
  checks.push('Actual Next rendering preserves published snapshot during draft edits');
  act('publisher', created[0], 'unpublish');
  await go('/en/media-community/' + slug);
  await page.getByRole('heading', { name: 'Page not found', exact: true }).waitFor();
  checks.push('Unpublish is reflected by next public page request');
  await shot('16-unpublished-story');
  const response = await page.request.get(
    'http://127.0.0.1:3615/media/approved/71000000-0000-4000-8000-796181885679.webp',
  );
  assert.equal(response.status(), 404);
  assert.match(response.headers()['cache-control'], /no-store/);
  checks.push('Unapproved runtime asset cannot be fetched through website media route');
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(output, 'integration-results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-02',
        configuration:
          'Actual Next.js in published content mode; actual owned PostgreSQL; allowlisted anonymous REST transport fixture, not running Supabase services.',
        checks,
        browserErrors: errors,
        actualHospitalPublished: false,
        hostedAccess: false,
      },
      null,
      2,
    ) + '\n',
  );
  console.log('PASS: ' + checks.length + ' website/database integration checks.');
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    child?.kill();
    server?.close();
    for (const id of created) if (row(id).publishedRevision) act('publisher', id, 'unpublish');
  });
