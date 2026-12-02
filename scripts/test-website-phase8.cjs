/* global document */
// Real owned Supabase Auth/PostgreSQL/Storage acceptance; synthetic data only, no external payment/message calls.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { spawn } = require('node:child_process');
const { chromium } = require('@playwright/test');
const S = require('./website-phase8-stack.cjs');
const { createFixtures, portalRequire } = require('./website-phase8-fixtures.cjs');
const { blankWebsiteDocument } = require('../packages/types/website.ts');
const output = path.join(S.root, 'review/website-phase8'),
  checks = [],
  children = [];
let browser, F;
const record = (name) => {
  checks.push(name);
  console.log('PASS: ' + name);
};
async function launch(appName, port, F) {
  const app = path.join(S.root, 'apps', appName),
    env = S.cleanEnv();
  for (const dir of [S.root, app])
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
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    HMS_LOCAL_PREVIEW: 'phase3b-build',
    HMS_PUBLIC_SHOWCASE: 'false',
    HMS_DEMO_MODE: 'false',
    HMS_ALLOW_INDEXING: 'false',
    NEXT_PUBLIC_SUPABASE_URL: F.env.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: F.env.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: appName === 'portal' ? F.env.SERVICE_ROLE_KEY : '',
    HMS_ORGANIZATION_SLUG: F.slug,
    HMS_BRANCH_CODE: 'MAIN',
    NEXT_PUBLIC_WEBSITE_URL: 'http://127.0.0.1:3618',
    NEXT_PUBLIC_PORTAL_URL: 'http://127.0.0.1:3617',
    HMS_RAZORPAY_MODE: 'disabled',
    RAZORPAY_WEBHOOK_SECRET: 'phase8-offline-signature-fixture',
    HMS_ENABLE_REAL_PAYMENTS: 'false',
    HMS_NOTIFY_SMS: 'false',
    HMS_NOTIFY_EMAIL: 'false',
    HMS_NOTIFY_WHATSAPP: 'false',
    HMS_CALLBACK_ENABLED: 'false',
    HMS_AUTO_POLICY_REFUNDS: 'false',
    HMS_RECONCILIATION_ENABLED: 'false',
  });
  console.log(
    'Building isolated ' + appName + ' against the owned local stack; external providers disabled.',
  );
  const buildLog = fs.openSync(path.join(output, appName + '-build.log'), 'w');
  await new Promise((resolve, reject) => {
    const builder = spawn(
      process.execPath,
      [path.join(app, 'node_modules/next/dist/bin/next'), 'build', '--webpack'],
      { cwd: app, env, stdio: ['ignore', buildLog, buildLog], windowsHide: true },
    );
    children.push(builder);
    const progress = setInterval(
      () => console.log('Isolated ' + appName + ' compilation is running.'),
      45000,
    );
    builder.on('close', (code) => {
      clearInterval(progress);
      if (code === 0) resolve();
      else reject(Error('Isolated ' + appName + ' build failed; see its local build log.'));
    });
  });
  record('Isolated ' + appName + ' production build; configured remote/provider environments excluded');
  const log = fs.openSync(path.join(output, appName + '-server.log'), 'w'),
    child = spawn(
      process.execPath,
      [
        path.join(app, 'node_modules/next/dist/bin/next'),
        'start',
        '--hostname',
        '127.0.0.1',
        '-p',
        String(port),
      ],
      { cwd: app, env, stdio: ['ignore', log, log], windowsHide: true },
    );
  children.push(child);
  return child;
}
async function wait(port, child) {
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw Error('Local Next server exited');
    try {
      await fetch('http://127.0.0.1:' + port + '/robots.txt');
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw Error('Local Next startup timeout');
}
async function cookies(context, user, F) {
  const { createServerClient } = portalRequire('@supabase/ssr'),
    jar = new Map();
  const client = createServerClient(F.env.API_URL, F.env.ANON_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (values) => values.forEach((c) => jar.set(c.name, c.value)),
    },
  });
  F.ok(
    await client.auth.setSession({
      access_token: user.session.access_token,
      refresh_token: user.session.refresh_token,
    }),
  );
  await context.addCookies(
    [...jar].map(([name, value]) => ({
      name,
      value,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    })),
  );
}
(async () => {
  assert.equal(S.sql('SELECT count(*) FROM supabase_migrations.schema_migrations;'), '45');
  assert.equal(S.sql("SELECT NOT public FROM storage.buckets WHERE id='hms-website-media';"), 't');
  record('Real Supabase migrations 001–045 and private publication bucket');
  F = await createFixtures();
  record('Actual GoTrue password sessions, enrolled/verified TOTP, independent fixture onboarding and roles');
  const { createClient } = portalRequire('@supabase/supabase-js'),
    aal1 = createClient(F.env.API_URL, F.env.ANON_KEY, { auth: { persistSession: false } });
  F.ok(
    await aal1.auth.signInWithPassword({ email: F.users.editor.email, password: F.users.editor.password }),
  );
  assert.ok((await aal1.rpc('hms_website_dashboard', { p_org: F.org, p_branch: F.branch })).error);
  assert.ok((await F.anon.rpc('hms_website_dashboard', { p_org: F.org, p_branch: F.branch })).error);
  assert.ok(
    (await F.users.outsider.client.rpc('hms_website_dashboard', { p_org: F.org, p_branch: F.branch })).error,
  );
  record('Real AAL1, anonymous and cross-organization CMS requests denied');
  const p = await launch('portal', 3617, F),
    w = await launch('website', 3618, F);
  await Promise.all([wait(3617, p), wait(3618, w)]);
  browser = await chromium.launch({ headless: true });
  const contexts = {},
    pages = {};
  for (const who of ['editor', 'reviewer', 'publisher', 'outsider', 'patient', 'otherPatient']) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    ctx.setDefaultTimeout(90000);
    await cookies(ctx, F.users[who], F);
    await ctx.route('**/*', (r) =>
      ['127.0.0.1', 'localhost'].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort(),
    );
    contexts[who] = ctx;
    pages[who] = await ctx.newPage();
    pages[who].setDefaultNavigationTimeout(90000);
  }
  const base = 'http://127.0.0.1:3617',
    call = async (who, url, data) => {
      const r = await contexts[who].request[data === undefined ? 'get' : 'post'](base + url, {
        ...(data === undefined ? {} : { data, headers: { Origin: base } }),
      });
      const body = await r.json().catch(() => null);
      if (!r.ok()) throw Error(url + ' ' + r.status() + ' ' + (body?.error || ''));
      return body;
    };
  const shot = async (who, name) => {
    await pages[who].evaluate(() => {
      document.getElementById('phase8-evidence-label')?.remove();
      const label = document.createElement('aside');
      label.id = 'phase8-evidence-label';
      label.textContent = 'Synthetic acceptance · real local Supabase · offline payment/message fixtures';
      label.style.cssText =
        'pointer-events:none;position:fixed;bottom:0;right:0;background:#dceeee;color:#12354e;padding:6px 10px;z-index:99999;font:13px system-ui';
      document.body.append(label);
    });
    await pages[who].screenshot({
      path: path.join(output, name + '.png'),
      fullPage: false,
      style: 'nextjs-portal{display:none!important}',
    });
  };
  await pages.publisher.goto(base + '/admin/content', { waitUntil: 'domcontentloaded' });
  await pages.publisher.locator('.website-management h1').waitFor();
  await pages.publisher.getByText('Total content', { exact: true }).waitFor();
  await shot('publisher', '01-real-auth-cms');
  for (const [who, role] of [
    ['editor', 'staff'],
    ['reviewer', 'doctor'],
  ]) {
    await pages[who].goto(base + '/' + role + '/content', { waitUntil: 'domcontentloaded' });
    await pages[who].locator('.website-management h1').waitFor();
  }
  record('Actual portal /admin/content and role-specific CMS workspaces load through real MFA sessions');
  const sharp = portalRequire('sharp'),
    image = await sharp({ create: { width: 160, height: 100, channels: 3, background: '#087e83' } })
      .png()
      .withExif({ IFD0: { Artist: 'Synthetic metadata to strip' } })
      .toBuffer();
  const upload = async (alt) =>
    contexts.editor.request.post(base + '/api/v2/website-assets', {
      timeout: 90000,
      headers: { Origin: base },
      multipart: {
        file: { name: 'synthetic.png', mimeType: 'image/png', buffer: image },
        name: 'Synthetic publication image',
        category: 'Website illustrations',
        alt,
        altHi: 'केवल स्थानीय परीक्षण का तटस्थ चित्र',
        source: 'Generated synthetic acceptance fixture',
      },
    });
  const uploaded = await upload('Synthetic neutral geometry');
  assert.equal(uploaded.status(), 201);
  const asset = (await uploaded.json()).id;
  console.log('Checking actual Storage bytes and private preview authorization.');
  const object = F.org + '/' + asset + '.webp';
  const meta = await F.service.storage.from('hms-website-media').download(object);
  F.ok(meta);
  const decoded = await sharp(Buffer.from(await meta.data.arrayBuffer())).metadata();
  assert.equal(decoded.format, 'webp');
  assert.equal(decoded.width, 160);
  assert.equal(decoded.height, 100);
  assert.ok(!decoded.exif);
  assert.equal(
    (
      await contexts.editor.request.get(base + '/api/v2/website-assets/' + asset, { timeout: 180000 })
    ).status(),
    200,
  );
  console.log('Checking foreign-organization private preview denial.');
  assert.equal((await contexts.outsider.request.get(base + '/api/v2/website-assets/' + asset)).status(), 403);
  assert.ok(
    (
      await F.users.editor.client.storage
        .from('hms-website-media')
        .upload(F.org + '/unauthorized-' + Date.now() + '.webp', image, { contentType: 'image/webp' })
    ).error,
  );
  assert.equal((await fetch(base + '/api/website-media/' + asset)).status, 404);
  assert.notEqual(
    (await fetch(F.env.API_URL + '/storage/v1/object/public/hms-website-media/' + object)).status,
    200,
  );
  record(
    'Real API upload, private Storage object, stripped full-frame WebP and private preview; pending anonymous access denied',
  );
  const beforeObjects = S.sql("SELECT count(*) FROM storage.objects WHERE bucket_id='hms-website-media';"),
    invalid = await upload('SRC-RADIO-2025 private evidence');
  assert.notEqual(invalid.status(), 201);
  assert.equal(
    S.sql("SELECT count(*) FROM storage.objects WHERE bucket_id='hms-website-media';"),
    beforeObjects,
  );
  record('Actual failed registry upload compensates by removing its new private Storage object');
  await pages.editor.getByRole('button', { name: 'Refresh records', exact: true }).click();
  await pages.editor.bringToFront();
  await pages.editor
    .getByRole('navigation', { name: 'Website management sections' })
    .getByRole('button', { name: 'Media library', exact: true })
    .click();
  await pages.editor.getByRole('heading', { name: 'Synthetic publication image', exact: true }).waitFor();
  await pages.editor.locator('.website-asset-card').first().scrollIntoViewIfNeeded();
  await pages.editor.getByAltText('Synthetic neutral geometry', { exact: true }).evaluate((img) => {
    img.loading = 'eager';
  });
  await pages.editor.waitForFunction(
    () => {
      const img = document.querySelector('.website-asset-card img');
      return img?.complete && img.naturalWidth > 0;
    },
    undefined,
    { timeout: 90000 },
  );
  await shot('editor', '02-real-private-library');
  const dashboard = () => F.rpc('editor', 'hms_website_dashboard'),
    getAsset = async () => (await dashboard()).assets.find((a) => a.id === asset);
  const assetAction = async (actor, action) =>
    call(actor, '/api/v2/product/website/asset-transition', {
      id: asset,
      version: (await getAsset()).version,
      action,
      review: {
        reference: 'Synthetic rights/privacy review only',
        permissions: true,
        privacy: true,
        consent: true,
        institutional: true,
      },
    });
  await assetAction('reviewer', 'review');
  await assetAction('publisher', 'release');
  const d = {
    ...blankWebsiteDocument('page'),
    slug: 'about',
    title: 'Synthetic acceptance introduction',
    titleHi: 'स्थानीय परीक्षण परिचय',
    summary: 'Synthetic only.',
    summaryHi: 'केवल परीक्षण।',
    body: 'Synthetic CMS publication fixture, not hospital content.',
    bodyHi: 'यह केवल स्थानीय परीक्षण की सामग्री है।',
    assetId: asset,
    mediaSlot: 'about-hero',
  };
  const saved = await call('editor', '/api/v2/product/website/save', { id: null, version: 0, document: d }),
    getRow = async () => (await dashboard()).items.find((i) => i.id === saved.id);
  const transition = async (actor, action) =>
    call(actor, '/api/v2/product/website/transition', {
      id: saved.id,
      version: (await getRow()).version,
      action,
      review: { reference: 'Synthetic independent review only', editorial: true, translation: true },
    });
  await transition('editor', 'submit');
  assert.notEqual(
    (
      await contexts.editor.request.post(base + '/api/v2/product/website/transition', {
        headers: { Origin: base },
        data: { id: saved.id, version: (await getRow()).version, action: 'publish' },
      })
    ).status(),
    200,
  );
  await transition('reviewer', 'approve');
  await transition('publisher', 'publish');
  const publicImage = await fetch(base + '/api/website-media/' + asset);
  assert.equal(publicImage.status, 200);
  assert.match(publicImage.headers.get('cache-control'), /no-store/);
  await pages.patient.goto('http://127.0.0.1:3618/en/about', { waitUntil: 'domcontentloaded' });
  await pages.patient.getByText(d.body, { exact: true }).waitFor();
  assert.equal((await fetch('http://127.0.0.1:3618/media/approved/' + asset + '.webp')).status, 200);
  record(
    'Independent actual Auth review/publish, real public Storage streaming and actual website integration',
  );
  const published = await getRow(),
    stale = published.version;
  await call('editor', '/api/v2/product/website/save', {
    id: saved.id,
    version: stale,
    document: { ...d, body: 'Unreviewed private working change' },
  });
  await pages.patient.reload({ waitUntil: 'domcontentloaded' });
  await pages.patient.getByText(d.body, { exact: true }).waitFor();
  assert.equal(
    await pages.patient.getByText('Unreviewed private working change', { exact: true }).count(),
    0,
  );
  assert.notEqual(
    (
      await contexts.publisher.request.post(base + '/api/v2/product/website/transition', {
        headers: { Origin: base },
        data: { id: saved.id, version: stale, action: 'publish' },
      })
    ).status(),
    200,
  );
  record('Published snapshot survives actual draft editing; stale/direct publication rejected');
  await assetAction('publisher', 'revoke');
  assert.equal((await fetch(base + '/api/website-media/' + asset)).status, 404);
  assert.equal((await fetch('http://127.0.0.1:3618/media/approved/' + asset + '.webp')).status, 404);
  assert.ok(
    !(await F.rpc('anon', 'hms_public_content', { p_slug: F.slug }, false)).some((r) => r.slug === 'about'),
  );
  const replacement = await upload('New synthetic replacement geometry');
  assert.equal(replacement.status(), 201);
  const newId = (await replacement.json()).id;
  assert.equal((await dashboard()).assets.find((a) => a.id === newId).status, 'pending');
  record('Actual revocation unpublishes use and stops bytes; replacement has no inherited approval');
  await transition('publisher', 'archive');
  for (const id of [asset, newId]) {
    const row = (await dashboard()).assets.find((a) => a.id === id);
    await call('publisher', '/api/v2/product/website/asset-transition', {
      id,
      version: row.version,
      action: 'archive',
    });
  }
  record('Synthetic CMS content and asset records archived through supported actions after revocation');
  // Patient/finance acceptance is deliberately additive to the same owned fixture organization.
  const patientChecks = require('./website-phase8-patient-checks.cjs');
  await patientChecks({
    F,
    contexts,
    pages,
    call,
    shot,
    record,
    base,
    sync: async (who) => cookies(contexts[who], F.users[who], F),
  });
  fs.writeFileSync(
    path.join(output, 'runtime-results.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-02',
        actualSupabaseDatabase: true,
        actualSupabaseAuth: true,
        actualSupabaseStorage: true,
        realTOTP: true,
        checks,
        hostedAccess: false,
        actualHospitalContentPublished: false,
        realPaymentOrMessage: false,
        configuration:
          'Owned disposable Supabase; compiled production Next portal and website; real sessions and Storage. Payment/notification adapters use explicitly offline fixtures only.',
      },
      null,
      2,
    ) + '\n',
  );
  console.log('PASS: ' + checks.length + ' Phase 8 runtime groups.');
})()
  .catch((e) => {
    // Playwright call logs can include actual session cookies; report only a bounded first-line error.
    console.error(String(e.message).split('\n')[0].slice(0, 240));
    const action = String(e.message)
      .split('\n')
      .find((line) => /intercepts pointer events|element is not enabled|element is not visible/.test(line));
    if (action) console.error(action.trim().slice(0, 240));
    const location = String(e.stack)
      .split('\n')
      .find((line) => /scripts[\\/](test-website-phase8|website-phase8-patient-checks)/.test(line));
    if (location) console.error(location.trim());
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    for (const c of children) c.kill();
    if (F) {
      for (const key of Object.keys(F.users)) await F.users[key].client.auth.signOut().catch(() => {});
    }
  });
