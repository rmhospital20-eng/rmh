/* global window, document */
// UI transport fixture backed by real owned PostgreSQL RPCs. Not a Supabase Auth/Storage provider test.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const { rpc } = require('./website-cms-db.cjs');
const fixture = require('./website-cms-component-fixture.cjs');
const { blankWebsiteDocument } = require('../packages/types/website.ts');
const output = path.resolve('review/website-phase7');
const perms = {
  editor: ['cms.manage'],
  reviewer: ['cms.review'],
  publisher: ['cms.publish', 'settings.manage', 'audit.read'],
  outsider: [],
};
let actor = 'editor',
  browser;
(async () => {
  const checks = [],
    errors = [],
    shots = [];
  let mount = 0;
  const unique = Date.now(),
    slug = 'cms-visual-synthetic-' + unique;
  const d = {
    ...blankWebsiteDocument('page'),
    slug: 'home-hero',
    title: 'Synthetic homepage heading',
    titleHi: 'परीक्षण मुखपृष्ठ',
    body: 'Local fixture text for homepage content management.',
    bodyHi: 'यह केवल स्थानीय परीक्षण के मुखपृष्ठ की सामग्री है।',
  };
  if (!rpc('editor', 'hms_website_dashboard').items.some((i) => i.document.slug === 'home-hero'))
    rpc('editor', 'hms_website_content_save', { p_id: null, p_version: 0, p_document: d });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.error('Browser error:', e.message);
  });
  page.on('dialog', (dialog) => dialog.accept());
  const css = [
    'packages/ui/styles.css',
    'apps/portal/app/portal.css',
    'apps/portal/app/website-management.css',
  ]
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname === '/cms-fixture')
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><meta charset="utf-8"><title>Isolated CMS UI review</title><style>${css}</style><aside style="padding:12px;background:#e2eeee">Isolated synthetic CMS review · actual client components · local SQL RPC transport · no provider authentication</aside><main style="padding:24px;max-width:1600px;margin:auto" id="cms-fixture"></main><script>${fixture().replaceAll('</script', '<\\/script')}</script>`,
      });
    const body = route.request().postDataJSON(),
      p = url.pathname;
    try {
      let result;
      if (p === '/api/v2/product/website') result = rpc(actor, 'hms_website_dashboard');
      else if (p === '/api/v2/product/website/save')
        result = rpc(actor, 'hms_website_content_save', {
          p_id: body.id,
          p_version: body.version,
          p_document: body.document,
        });
      else if (p === '/api/v2/product/website/transition')
        result = rpc(actor, 'hms_website_content_transition', {
          p_id: body.id,
          p_version: body.version,
          p_action: body.action,
          p_review: body.review || {},
        });
      else if (p === '/api/v2/product/settings')
        result = rpc(actor, 'hms_product_settings', { p_action: 'read' });
      else if (p.startsWith('/api/v2/website-assets/'))
        return route.fulfill({ status: 404, body: '' }); // no invented Storage byte delivery
      else
        return route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"error":"Unsupported fixture transport"}',
        });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
    } catch (e) {
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error:
            String(e.stderr || e.message).match(/FORBIDDEN|VERSION_CONFLICT/)?.[0] || 'Fixture RPC rejected',
        }),
      });
    }
  });
  await page.goto('http://127.0.0.1:3614/cms-fixture');
  const as = async (who) => {
    actor = who;
    await page.evaluate(({ permissions, key }) => window.mountCms(permissions, key), {
      permissions: perms[who],
      key: ++mount,
    });
    await page.getByRole('heading', { name: 'Website Management', exact: true }).waitFor();
    await page.getByText('Loading authorized website records…').waitFor({ state: 'hidden' });
  };
  const nav = async (name) => {
    await page
      .getByRole('navigation', { name: 'Website management sections' })
      .getByRole('button', { name, exact: true })
      .click();
  };
  const shot = async (name) => {
    shots.push(name + '.png');
    await page.screenshot({ path: path.join(output, name + '.png'), fullPage: false });
  };
  await as('editor');
  await shot('01-cms-overview');
  checks.push('Actual dashboard records and navigation render');
  await nav('Homepage');
  await page.getByRole('button', { name: 'Hero heading and supporting text', exact: true }).click();
  await shot('03-homepage-bilingual-editor');
  await nav('Media & Community');
  await page
    .getByRole('cell', {
      name: 'Migraine Awareness Programme with Dr. Ambedkar Ranjan landing',
      exact: false,
    })
    .first()
    .waitFor();
  await shot('04-media-list');
  await page.getByLabel('Search website content').fill('free-health-checkup');
  await page.getByRole('button', { name: 'Open / preview', exact: true }).click();
  await page.getByLabel('English public editorial').waitFor();
  await shot('05-media-story-bilingual');
  await page.getByRole('heading', { name: 'YouTube videos', exact: true }).scrollIntoViewIfNeeded();
  await shot('06-youtube-management');
  const video = page.getByLabel('YouTube URL or 11-character ID').first();
  await video.fill('https://youtu.be/1f6AQOg5doI');
  await assert.equal(await video.inputValue(), '1f6AQOg5doI');
  checks.push('Media form parses YouTube URL into exact ID');
  await page.getByRole('button', { name: 'Preview Hindi', exact: true }).click();
  await page.locator('.website-private-preview').waitFor();
  await page.locator('.website-private-preview').scrollIntoViewIfNeeded();
  await shot('09-private-hindi-preview');
  checks.push('Private working Hindi preview renders without a public draft URL');
  await nav('Media library');
  await shot('07-private-media-library');
  await nav('Overview');
  await page.getByRole('button', { name: 'Create content', exact: true }).click();
  for (const [label, value] of [
    ['Canonical slug', slug],
    ['English title', 'Synthetic UI publication'],
    ['Hindi title', 'परीक्षण प्रकाशन'],
    ['English content', 'Synthetic UI fixture content. No hospital or medical claims.'],
    ['Hindi content', 'यह केवल स्थानीय परीक्षण की सामग्री है।'],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await page.getByRole('button', { name: 'Save draft', exact: true }).click();
  await page.getByRole('button', { name: 'Submit saved revision', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Submit saved revision', exact: true }).click();
  await page.getByText('Content workflow updated.', { exact: true }).waitFor();
  checks.push('Form creates and submits a saved bilingual draft through actual SQL');
  await as('reviewer');
  await nav('Approval queue');
  await page.getByLabel('Search website content').fill(slug);
  await shot('08-approval-queue');
  await page.getByRole('button', { name: 'Open / preview', exact: true }).click();
  await page
    .getByLabel('Review reference (private; do not attach consent documents here)')
    .fill('Synthetic UI review only');
  await page.getByLabel('I completed the required editorial/medical review.').check();
  await page.getByLabel('I reviewed the supplied Hindi text against this revision.').check();
  await page.getByRole('button', { name: 'Record independent approval', exact: true }).click();
  await page.getByText('Content workflow updated.', { exact: true }).waitFor();
  await as('publisher');
  await nav('Hospital information');
  await page
    .getByRole('heading', { name: 'Hospital information and launch requirements', exact: true })
    .waitFor();
  await shot('02-hospital-information');
  await nav('Approval queue');
  await page.getByLabel('Search website content').fill(slug);
  await page.getByRole('button', { name: 'Open / preview', exact: true }).click();
  await page.getByRole('button', { name: 'Publish approved revision', exact: true }).click();
  await page.getByText('Content workflow updated.', { exact: true }).waitFor();
  await shot('10-synthetic-published');
  assert.ok(
    rpc('anonymous', 'hms_public_content', { p_slug: 'phase7-synthetic' }, 'anon').some(
      (i) => i.slug === slug,
    ),
  );
  await page.getByRole('button', { name: 'Unpublish', exact: true }).click();
  await page.getByText('Content workflow updated.', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Unpublish', exact: true }).waitFor({ state: 'hidden' });
  await shot('11-synthetic-unpublished');
  assert.ok(
    !rpc('anonymous', 'hms_public_content', { p_slug: 'phase7-synthetic' }, 'anon').some(
      (i) => i.slug === slug,
    ),
  );
  checks.push('Independent reviewer and publisher UI; real publication and unpublish projections');
  await as('editor');
  await page.getByLabel('Search website content').fill('no-such-content-fixture');
  await page.getByText('No content matches this view.', { exact: false }).waitFor();
  await shot('12-empty-search');
  checks.push('Search and empty state');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.website-mobile-section select').selectOption('media');
  await shot('13-mobile-media');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  checks.push('Mobile section navigation without horizontal page overflow');
  await as('outsider');
  await page.getByRole('alert').filter({ hasText: 'FORBIDDEN' }).waitFor();
  checks.push('Nonmember runtime error state');
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(output, 'ui-results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-02',
        transport:
          'Isolated Playwright HTTP fixture, real client components and real PostgreSQL RPCs; not Supabase Auth/Storage provider E2E.',
        checks,
        screenshots: shots,
        browserErrors: errors,
      },
      null,
      2,
    ) + '\n',
  );
  console.log('PASS: ' + checks.length + ' CMS UI checks; ' + shots.length + ' screenshots.');
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
  });
