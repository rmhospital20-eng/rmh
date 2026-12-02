// Additional fail-closed delivery checks against the isolated production review server on 3612.
const assert = require('node:assert/strict'),
  fs = require('node:fs');
const { rpc } = require('./website-cms-db.cjs');
(async () => {
  const checks = [],
    id = '71000000-0000-4000-8000-000000000099';
  for (const path of [
    '/media/approved/' + id + '.webp',
    '/_next/image?url=' + encodeURIComponent('/media/approved/' + id + '.webp') + '&w=640&q=75',
  ]) {
    const r = await fetch('http://127.0.0.1:3612' + path);
    assert.equal(r.status, 404);
    assert.match(r.headers.get('cache-control'), /no-store/);
    checks.push(path + ': 404, no-store');
  }
  const canonical = [
    'migraine-awareness-akashvani-2025',
    'free-health-checkup-camp-2023',
    'dr-ambedkar-ranjan-media-coverage-2022',
    'sasaram-prison-health-camp-coverage-2023',
  ];
  const data = rpc('editor', 'hms_website_dashboard'),
    drafts = data.items.filter((i) => canonical.includes(i.document.slug));
  assert.equal(drafts.length, 4);
  assert.ok(drafts.every((i) => i.status === 'draft' && !i.publishedRevision));
  assert.ok(drafts.find((i) => i.document.slug.startsWith('sasaram')).document.media.provisional);
  checks.push('Four canonical hospital dossiers remain drafts; prison coverage remains provisional');
  assert.ok(
    !rpc('anonymous', 'hms_public_content', { p_slug: 'phase7-synthetic' }, 'anon').some((i) =>
      canonical.includes(i.slug),
    ),
  );
  checks.push('Anonymous projection contains none of the imported hospital dossiers');
  const read = (name) => JSON.parse(fs.readFileSync('review/website-phase7/' + name, 'utf8'));
  const sql = read('database-results.json'),
    ui = read('ui-results.json'),
    integration = read('integration-results.json'),
    production = read('production-isolation.json');
  const result = {
    reviewedOn: '2026-12-02',
    status:
      'Repository implementation and focused local validation complete; configured Supabase activation and provider-backed Auth/Storage acceptance outstanding.',
    databaseGroups: sql.checks.length,
    uiGroups: ui.checks.length,
    integrationGroups: integration.checks.length,
    targetedUnitTests: 16,
    productionHttpChecks: production.checks.length,
    clientBundlesScanned: production.clientJavaScriptFilesScanned,
    serverTracesScanned: production.serverTraceFilesScanned,
    additionalChecks: checks,
    portalTypecheck: 'passed',
    websiteTypecheck: 'passed',
    targetedLint: 'passed; existing Pages-directory configuration notice only',
    portalProductionBuild: 'passed',
    websiteProductionBuild: 'passed',
    frozenContentValidation: 'passed; existing 92 local hashes and 43 release checks preserved',
    runtimeStorageProviderVerified: false,
    actualHospitalContentPublished: false,
    operationalConfigurationChanged: false,
    hostedBackendAccess: false,
    phase8Started: false,
  };
  fs.writeFileSync('review/website-phase7/validation-summary.json', JSON.stringify(result, null, 2) + '\n');
  console.log('PASS: ' + checks.length + ' additional delivery/dossier checks.');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
