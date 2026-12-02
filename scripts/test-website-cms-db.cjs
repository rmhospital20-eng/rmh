// Real PostgreSQL calls against the marked disposable cluster; no production/backend credentials.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { sql, asActor, rpc, quote, actors, org, branch, config } = require('./website-cms-db.cjs');
const { blankWebsiteDocument, blankWebsiteMedia } = require('../packages/types/website.ts');
const { projectPublishedMedia } = require('../packages/types/public-media.ts');
if (!config.database?.startsWith('phase7_'))
  throw Error('Initialize the owned disposable CMS database first.');
if (sql("SELECT count(*) FROM hms.organizations WHERE slug='phase7-synthetic';") === '0')
  sql(fs.readFileSync('tests/website-cms-actors.sql', 'utf8'));
const checks = [],
  run = (name, fn) => {
    fn();
    checks.push(name);
    console.log('PASS: ' + name);
  };
const denied = (
  fn,
  pattern = /FORBIDDEN|permission denied|NOT_FOUND|VERSION_CONFLICT|WEBSITE_VALIDATION|REQUIRED|LOCKED|SLUG_ALREADY_EXISTS/,
) => assert.throws(fn, (e) => pattern.test(String(e.stderr || e.message)));
const suffix = Date.now();
const doc = (slug, extra = {}) => ({
  ...blankWebsiteDocument('page'),
  slug: slug + '-' + suffix,
  title: 'Synthetic CMS contract content',
  titleHi: 'परीक्षण सामग्री',
  summary: 'Synthetic description',
  summaryHi: 'परीक्षण विवरण',
  body: 'Synthetic content for CMS contracts. No clinical or hospital claim.',
  bodyHi: 'यह केवल स्थानीय परीक्षण सामग्री है।',
  ...extra,
});
const dashboard = (actor) => rpc(actor, 'hms_website_dashboard');
const item = (id) => dashboard('editor').items.find((i) => i.id === id);
const save = (actor, id, document, version = id ? item(id).version : 0) =>
  rpc(actor, 'hms_website_content_save', { p_id: id, p_version: version, p_document: document });
const transition = (actor, id, action, review = {}, version = item(id).version) =>
  rpc(actor, 'hms_website_content_transition', {
    p_id: id,
    p_version: version,
    p_action: action,
    p_review: review,
  });
const review = {
  reference: 'Synthetic fixture review only',
  editorial: true,
  translation: true,
  permissions: true,
  privacy: true,
  consent: true,
  institutional: true,
  availability: true,
  embedding: true,
  resolveProvisional: true,
};
const publish = (id) => {
  transition('editor', id, 'submit');
  transition('reviewer', id, 'approve', review);
  transition('publisher', id, 'publish');
};
const publicItems = () => rpc('anonymous', 'hms_public_content', { p_slug: 'phase7-synthetic' }, 'anon');
const operations = () =>
  sql(
    "SELECT json_build_object('patients',(SELECT count(*) FROM hms.patients),'doctors',(SELECT count(*) FROM hms.doctors),'appointments',(SELECT count(*) FROM hms.appointments),'hospitalSettings',(SELECT count(*) FROM hms.hospital_settings),'invoices',(SELECT count(*) FROM hms.invoices),'payments',(SELECT count(*) FROM hms.payments))::text;",
  );
const before = operations();
let id,
  firstVersion,
  mediaId,
  assetId = '71000000-0000-4000-8000-' + String(suffix).slice(-12).padStart(12, '0');
run('Anonymous, nonmember and cross-organization access denied', () => {
  denied(() => asActor('anonymous', `SELECT public.hms_website_dashboard('${org}','${branch}');`, 'anon'));
  denied(() => dashboard('outsider'));
  denied(() =>
    rpc('editor', 'hms_website_dashboard', {
      p_org: '70000000-0000-4000-8000-000000000002',
      p_branch: '70000000-0000-4000-8000-000000000012',
    }),
  );
});
run('Existing permission split retained; publisher cannot author', () => {
  denied(() => save('publisher', null, doc('publisher-must-not-author')));
  assert.ok(dashboard('editor'));
  assert.ok(dashboard('reviewer'));
  assert.ok(dashboard('publisher'));
});
run('Draft create, bilingual save, duplicate slug and stale edit checks', () => {
  const d = doc('safe-content');
  id = save('editor', null, d).id;
  assert.equal(item(id).status, 'draft');
  denied(() => save('editor', null, d), /SLUG_ALREADY_EXISTS/);
  const stale = item(id).version;
  save('editor', id, { ...d, title: 'Updated synthetic title' });
  denied(() => save('editor', id, d, stale), /VERSION_CONFLICT/);
  assert.ok(!publicItems().some((i) => i.slug === d.slug));
});
run('Unknown fields, private evidence, scripts and bad associations rejected by direct RPC', () => {
  for (const patch of [
    { launchReady: true },
    { body: 'Internal SRC-OWNER file C:/Users/private.jpg' },
    { body: 'Internal SRC-RADIO-2025 record' },
    { body: '<iframe src="https://evil.invalid"></iframe>' },
    { doctorId: '70000000-0000-4000-8000-000000009999' },
    { departmentId: '70000000-0000-4000-8000-000000009999' },
  ])
    denied(() => save('editor', null, doc('invalid-' + checks.length, { ...patch })), /WEBSITE_VALIDATION/);
  denied(
    () => save('editor', null, doc('doctor-fake', { slug: 'doctor-nonexistent' })),
    /WEBSITE_VALIDATION/,
  );
});
run('Direct publication and self-review cannot bypass the existing workflow', () => {
  denied(() => transition('editor', id, 'publish'));
  const mixed = save('mixed', null, doc('mixed-author')).id;
  transition('mixed', mixed, 'submit');
  denied(() => transition('mixed', mixed, 'approve', review));
  denied(() => transition('publisher', id, 'approve', review));
});
run('Independent review and publication promote a specific revision', () => {
  publish(id);
  firstVersion = item(id).version;
  assert.equal(item(id).status, 'published');
  assert.ok(publicItems().some((i) => i.slug === item(id).document.slug));
});
run('Editing published copy preserves public snapshot and globally monotonic version token', () => {
  const d = item(id).document,
    old = publicItems().find((i) => i.slug === d.slug);
  save('editor', id, { ...d, title: 'Unreviewed working change' });
  assert.equal(item(id).status, 'draft');
  assert.ok(item(id).version > firstVersion);
  assert.equal(publicItems().find((i) => i.slug === d.slug).title, old.title);
  denied(() => transition('publisher', id, 'publish', {}, firstVersion), /VERSION_CONFLICT/);
});
run('Material English edit resets current revision and Hindi approval', () => {
  transition('editor', id, 'submit');
  transition('reviewer', id, 'approve', review);
  const approved = item(id).version;
  save('editor', id, { ...item(id).document, body: 'Changed English synthetic text.' });
  assert.equal(item(id).status, 'draft');
  assert.equal(item(id).translationStatus, 'draft');
  assert.equal(item(id).reviewedBy, null);
  denied(() => transition('publisher', id, 'publish', {}, approved), /VERSION_CONFLICT/);
});
run('Unpublish invalidates stale workflow tokens and removes public content', () => {
  transition('editor', id, 'submit');
  transition('reviewer', id, 'approve', review);
  const stale = item(id).version;
  transition('publisher', id, 'unpublish');
  assert.ok(!publicItems().some((i) => i.slug === item(id).document.slug));
  denied(() => transition('publisher', id, 'publish', {}, stale), /VERSION_CONFLICT/);
});
run('Expired and future announcements excluded server-side', () => {
  for (const [kind, start, end] of [
    [
      'expired',
      new Date(Date.now() - 172800000).toISOString(),
      new Date(Date.now() - 86400000).toISOString(),
    ],
    ['future', new Date(Date.now() + 86400000).toISOString(), ''],
  ]) {
    const d = doc(kind, { kind: 'landing', startsAt: start, expiresAt: end });
    const x = save('editor', null, d).id;
    publish(x);
    assert.ok(!publicItems().some((i) => i.slug === d.slug));
  }
});
run('Placeholder public settings rejected; previous published copy retained', () => {
  sql(
    `INSERT INTO hms.website_settings(organization_id,branch_id,draft,published,status,edited_by) VALUES('${org}','${branch}','{}','{"name":"Synthetic launch gate only"}','published','${actors.publisher}') ON CONFLICT(organization_id,branch_id) DO UPDATE SET published=coalesce(hms.website_settings.published,excluded.published);`,
  );
  const current = rpc('publisher', 'hms_product_settings', { p_action: 'read' });
  const draft = {
    name: 'Synthetic only',
    legalOperator: 'Synthetic operator',
    address: 'Synthetic location',
    phone: '+910000000000',
    email: 'care@fixture.example',
    hours: 'Synthetic hours',
    privacyEmail: 'privacy@fixture.example',
    grievanceContact: 'Synthetic contact',
    processorSummary: 'Synthetic processors',
    retentionSummary: 'Synthetic retention',
    arrivalInstructions: 'Synthetic instructions',
    _expectedUpdatedAt: current.updated_at,
  };
  rpc('publisher', 'hms_product_settings', { p_action: 'save', p_data: draft });
  const saved = rpc('publisher', 'hms_product_settings', { p_action: 'read' });
  denied(
    () => rpc('publisher', 'hms_product_settings', { p_action: 'save', p_data: draft }),
    /VERSION_CONFLICT/,
  );
  rpc('publisher', 'hms_product_settings', {
    p_action: 'submit',
    p_data: { _expectedUpdatedAt: saved.updated_at },
  });
  const queued = rpc('reviewer', 'hms_product_settings', { p_action: 'read' });
  denied(
    () =>
      rpc('reviewer', 'hms_product_settings', {
        p_action: 'approve',
        p_data: { _expectedUpdatedAt: queued.updated_at },
      }),
    /CONTACT_VALIDATION_REQUIRED/,
  );
  assert.deepEqual(queued.published, current.published);
});
run('Asset registration is server-only and missing upload is rejected', () => {
  denied(
    () => rpc('editor', 'hms_website_asset_register', { p_actor: actors.editor, p_id: assetId, p_data: {} }),
    /permission denied/,
  );
  denied(() =>
    rpc('editor', 'hms_website_upload_authorize', { p_org: '70000000-0000-4000-8000-000000000002' }),
  );
  const data = {
    name: 'Synthetic neutral test image',
    category: 'Website illustrations',
    alt: 'A neutral synthetic test image',
    altHi: 'स्थानीय परीक्षण का तटस्थ चित्र',
    source: 'Synthetic fixture only',
    width: 80,
    height: 60,
    bytes: 100,
    digest: 'a'.repeat(64),
  };
  denied(
    () =>
      rpc(
        'editor',
        'hms_website_asset_register',
        { p_actor: actors.editor, p_id: assetId, p_data: data },
        'service_role',
      ),
    /ASSET_UPLOAD_INCOMPLETE/,
  );
  sql(
    `INSERT INTO storage.objects(bucket_id,name) VALUES('hms-website-media',${quote(org + '/' + assetId + '.webp')});`,
  );
  rpc(
    'editor',
    'hms_website_asset_register',
    { p_actor: actors.editor, p_id: assetId, p_data: data },
    'service_role',
  );
  assert.equal(dashboard('editor').assets.find((a) => a.id === assetId).status, 'pending');
});
run('Asset review, release and metadata changes have independent approvals', () => {
  const asset = () => dashboard('editor').assets.find((a) => a.id === assetId);
  const action = (actor, action, review = {}) =>
    rpc(actor, 'hms_website_asset_transition', {
      p_id: assetId,
      p_version: asset().version,
      p_action: action,
      p_review: review,
    });
  denied(() => action('editor', 'release'));
  action('reviewer', 'review', {
    reference: review.reference,
    permissions: true,
    privacy: true,
    consent: true,
    institutional: true,
  });
  action('publisher', 'release');
  assert.equal(asset().status, 'approved');
  rpc('editor', 'hms_website_asset_metadata', {
    p_id: assetId,
    p_version: asset().version,
    p_data: {
      name: asset().name,
      category: asset().category,
      alt: 'Changed synthetic alt text',
      altHi: asset().altHi,
      source: asset().source,
    },
  });
  assert.equal(asset().status, 'pending');
  assert.equal(asset().reviewedBy, null);
  action('reviewer', 'review', {
    reference: review.reference,
    permissions: true,
    privacy: true,
    consent: true,
    institutional: true,
  });
  action('publisher', 'release');
});
run('Removing a runtime page image clears its published placement', () => {
  const d = doc('image-removal');
  d.assetId = assetId;
  d.mediaSlot = d.slug + '-content';
  const page = save('editor', null, d).id;
  publish(page);
  assert.ok(publicItems().find((i) => i.slug === d.slug).mediaPath);
  save('editor', page, { ...item(page).document, assetId: '', mediaSlot: '' });
  publish(page);
  assert.equal(publicItems().find((i) => i.slug === d.slug).mediaPath, null);
  transition('publisher', page, 'unpublish');
});
run('Provisional media, video checks and asset references cannot be forged', () => {
  const m = {
    ...blankWebsiteMedia(),
    publisher: { en: 'Synthetic publisher', hi: 'परीक्षण प्रकाशक' },
    provisional: true,
    imageAssetId: assetId,
    videos: [
      {
        id: 'abcDEF12345',
        title: { en: 'Synthetic video', hi: 'परीक्षण वीडियो' },
        publisher: { en: 'Synthetic publisher', hi: 'परीक्षण प्रकाशक' },
      },
    ],
  };
  mediaId = save(
    'editor',
    null,
    doc('synthetic-media', { kind: 'landing', category: 'media-community', media: m }),
  ).id;
  denied(
    () =>
      save(
        'editor',
        null,
        doc('forged-media', {
          kind: 'landing',
          category: 'media-community',
          media: { ...m, productionApproved: true },
        }),
      ),
    /WEBSITE_VALIDATION/,
  );
  transition('editor', mediaId, 'submit');
  denied(
    () => transition('reviewer', mediaId, 'approve', { ...review, resolveProvisional: false }),
    /PROVISIONAL_REVIEW_REQUIRED/,
  );
  denied(
    () => transition('reviewer', mediaId, 'approve', { ...review, availability: false }),
    /VIDEO_REVIEW_REQUIRED/,
  );
  transition('reviewer', mediaId, 'approve', review);
  transition('publisher', mediaId, 'publish');
  const published = publicItems().find((i) => i.slug === item(mediaId).document.slug),
    parsed = JSON.parse(published.body);
  assert.equal(parsed.productionApproved, true);
  assert.ok(!published.body.includes('review_reference'));
  assert.ok(!published.body.includes('digest'));
  assert.ok(projectPublishedMedia(published));
});
run('Policy concurrency and immutable publication use the existing independent workflow', () => {
  for (const kind of ['privacy', 'terms', 'refund']) {
    const document = {
      kind,
      version: 'synthetic-' + suffix,
      title: 'Synthetic fixture only',
      titleHi: 'केवल स्थानीय परीक्षण',
      sections: Array.from({ length: 5 }, (_, i) => ({
        id: 'section-' + i,
        title: 'Fixture section',
        titleHi: 'परीक्षण अनुभाग',
        text: 'Synthetic fixture only. This is not a hospital legal policy.',
        textHi: 'यह केवल स्थानीय परीक्षण की सामग्री है और अस्पताल की कानूनी नीति नहीं है।',
      })),
    };
    const pid = rpc('editor', 'hms_website_policy_save', {
      p_id: null,
      p_expected: null,
      p_document: document,
    });
    const stamp = () => sql(`SELECT updated_at FROM hms.policy_versions WHERE id=${quote(pid)};`);
    const stale = stamp();
    rpc('editor', 'hms_website_policy_save', { p_id: pid, p_expected: stale, p_document: document });
    denied(
      () => rpc('editor', 'hms_website_policy_save', { p_id: pid, p_expected: stale, p_document: document }),
      /VERSION_CONFLICT/,
    );
    const act = (actor, action, extra = {}) =>
      rpc(actor, 'hms_website_policy_transition', {
        p_id: pid,
        p_expected: stamp(),
        p_action: action,
        ...extra,
      });
    act('editor', 'submit');
    act('reviewer', 'approve', {
      p_effective: new Date(Date.now() - 60000).toISOString(),
      p_reference: 'Synthetic fixture approval only',
    });
    act('publisher', 'publish');
    denied(
      () =>
        rpc('editor', 'hms_website_policy_save', { p_id: pid, p_expected: stamp(), p_document: document }),
      /CONTENT_LOCKED/,
    );
  }
});
run('Used approved asset is eligible only while published; revoke blocks delivery', () => {
  const asset = () => dashboard('editor').assets.find((a) => a.id === assetId);
  assert.ok(
    rpc('anonymous', 'hms_website_public_asset', { p_slug: 'phase7-synthetic', p_id: assetId }, 'anon'),
  );
  denied(
    () =>
      rpc('publisher', 'hms_website_asset_transition', {
        p_id: assetId,
        p_version: asset().version,
        p_action: 'archive',
      }),
    /ASSET_IN_USE/,
  );
  denied(
    () =>
      rpc('editor', 'hms_website_asset_metadata', { p_id: assetId, p_version: asset().version, p_data: {} }),
    /ASSET_IN_USE/,
  );
  rpc('publisher', 'hms_website_asset_transition', {
    p_id: assetId,
    p_version: asset().version,
    p_action: 'revoke',
  });
  assert.ok(!publicItems().some((i) => i.slug === item(mediaId).document.slug));
  assert.equal(
    rpc('anonymous', 'hms_website_public_asset', { p_slug: 'phase7-synthetic', p_id: assetId }, 'anon'),
    null,
  );
});
run('Legacy writer execution and direct private-table access are closed', () => {
  denied(
    () =>
      asActor('editor', `SELECT public.hms_content_transition('${org}','${branch}','${id}','published');`),
    /permission denied/,
  );
  denied(() => asActor('editor', `SELECT * FROM hms.website_content_revisions;`), /permission denied/);
  denied(() => asActor('anonymous', `SELECT * FROM storage.objects;`, 'anon'), /permission denied/);
});
run('Operational records unchanged and successful actions audited', () => {
  assert.equal(operations(), before);
  assert.ok(Number(sql("SELECT count(*) FROM hms.audit_logs WHERE action LIKE 'website.%';")) > 10);
  assert.equal(sql('SELECT count(*) FROM hms.doctors;'), '0');
  assert.equal(sql('SELECT count(*) FROM hms.patients;'), '0');
});
fs.writeFileSync(
  'review/website-phase7/database-results.json',
  JSON.stringify(
    {
      reviewedOn: '2026-12-02',
      database:
        'Actual disposable PostgreSQL 18; baseline and Phase 7 migrations applied. Auth/Storage table shapes are harness fixtures, not running Supabase services.',
      checks,
      operationalRecordsUnchanged: true,
      actualHospitalContentPublished: false,
      hostedBackendAccess: false,
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS: ${checks.length} real PostgreSQL CMS workflow/security contract groups.`);
