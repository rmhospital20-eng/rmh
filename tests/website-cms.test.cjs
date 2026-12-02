const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createRequire } = require('node:module');
const { youtubeId, websiteIssues } = require('../packages/validation/website.ts');
const { blankWebsiteDocument } = require('../packages/types/website.ts');
const portalRequire = createRequire(path.resolve('apps/portal/package.json'));
function serverModule(file, overrides = {}) {
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', 'require', source)(module, module.exports, (name) =>
    name === 'server-only' ? {} : name in overrides ? overrides[name] : portalRequire(name),
  );
  return module.exports;
}
test('YouTube parsing accepts known syntax and rejects arbitrary embeds/hosts', () => {
  for (const u of [
    '1f6AQOg5doI',
    'https://youtu.be/1f6AQOg5doI?t=5',
    'https://www.youtube.com/watch?v=1f6AQOg5doI',
    'https://youtube.com/shorts/1f6AQOg5doI',
    'https://www.youtube-nocookie.com/embed/1f6AQOg5doI',
  ])
    assert.equal(youtubeId(u), '1f6AQOg5doI');
  for (const u of [
    'https://youtube.com.evil.org/watch?v=1f6AQOg5doI',
    'https://evil.org/embed/1f6AQOg5doI',
    'javascript:alert(1)',
    'http://youtu.be/1f6AQOg5doI',
    'https://user@youtube.com/watch?v=1f6AQOg5doI',
    '<iframe src="https://youtube.com/embed/1f6AQOg5doI">',
    'https://youtu.be:443/1f6AQOg5doI/extra',
  ])
    assert.equal(youtubeId(u), null);
});
test('Public HTTPS source links pass while private evidence and forged metadata fail', () => {
  const d = {
    ...blankWebsiteDocument(),
    slug: 'safe-test',
    title: 'Safe title',
    body: 'Source https://www.youtube.com/watch?v=1f6AQOg5doI',
  };
  assert.deepEqual(websiteIssues(d), []);
  assert.ok(websiteIssues({ ...d, body: 'C:/Users/private/evidence.jpg' }).length);
  const { websiteDocumentSchema } = serverModule('apps/portal/lib/server/website.ts', {
    '@hms/validation/website': { websiteIssues },
    './supabase': {},
  });
  assert.equal(websiteDocumentSchema.safeParse({ ...d, productionApproved: true }).success, false);
  assert.equal(websiteDocumentSchema.safeParse(d).success, true);
});
test('Real raster decoder strips metadata, preserves framing and rejects unsafe bytes', async () => {
  const sharp = portalRequire('sharp'),
    { websiteDerivative, WEBSITE_IMAGE_LIMIT } = serverModule('apps/portal/lib/server/website-assets.ts');
  const input = await sharp({ create: { width: 80, height: 60, channels: 3, background: '#087e83' } })
    .jpeg()
    .withExif({ IFD0: { Artist: 'Private fixture metadata' } })
    .toBuffer();
  const result = await websiteDerivative(input),
    metadata = await sharp(result.bytes).metadata();
  assert.equal(metadata.width, 80);
  assert.equal(metadata.height, 60);
  assert.equal(metadata.format, 'webp');
  assert.ok(!metadata.exif);
  assert.ok(!metadata.xmp);
  assert.match(result.digest, /^[a-f0-9]{64}$/);
  for (const bytes of [
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    ),
    Buffer.from('<html>unsafe</html>'),
    Buffer.alloc(WEBSITE_IMAGE_LIMIT + 1),
    Buffer.alloc(0),
  ])
    await assert.rejects(websiteDerivative(bytes));
});
