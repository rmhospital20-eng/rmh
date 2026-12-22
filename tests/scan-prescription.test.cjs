const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');

// Run with `--conditions=react-server` (see the test:scan script): that is how Next resolves `server-only` on the server,
// where it is an empty module. Without the condition the package throws by design.
const portal = path.join(__dirname, '..', 'apps', 'portal');
const sharp = require(require.resolve('sharp', { paths: [portal] }));
const { extractScanPages } = require('../packages/core/documents/scan-pdf.ts');
let scanPagesToPdf;
before(() => {
  ({ scanPagesToPdf } = require('../apps/portal/lib/server/scan-prescription.ts'));
});

const asFile = (bytes, name, type) => new File([bytes], name, { type });
/** Random pixels compress badly, which makes them the worst case for the size ceiling. */
const noise = (width, height, quality = 92) =>
  sharp(crypto.randomBytes(width * height * 3), { raw: { width, height, channels: 3 } })
    .jpeg({ quality })
    .toBuffer();
const code = (promise) =>
  promise.then(
    () => 'ok',
    (e) => e.message,
  );

test('large phone photos become one small PDF with an upright, metadata-free JPEG per page', async () => {
  // Larger than the 1800 px target and detailed, but inside the 4 MB that one request part may carry.
  const a = await noise(3000, 2250, 45),
    b = await noise(2250, 3000, 45);
  assert.ok(a.length > 1.5 * 1024 * 1024 && a.length < 4 * 1024 * 1024, 'input photo is realistically large');
  const pdf = await scanPagesToPdf([asFile(a, 'a.jpg', 'image/jpeg'), asFile(b, 'b.jpg', 'image/jpeg')]);
  assert.ok(pdf.length < 3.8 * 1024 * 1024);
  const pages = extractScanPages(pdf);
  assert.equal(pages.length, 2);
  const first = await sharp(pages[0]).metadata();
  assert.equal(first.format, 'jpeg');
  assert.ok(Math.max(first.width, first.height) <= 1800);
  assert.equal(first.exif, undefined, 'no EXIF/GPS survives');
});

test('EXIF orientation is applied, so a sideways photo is stored upright', async () => {
  const sideways = await sharp({ create: { width: 400, height: 200, channels: 3, background: '#888' } })
    .jpeg()
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const pdf = await scanPagesToPdf([asFile(sideways, 'x.jpg', 'image/jpeg')]);
  const page = await sharp(extractScanPages(pdf)[0]).metadata();
  assert.deepEqual([page.width, page.height], [200, 400]);
});

test('transparent PNGs are flattened onto white and stored as three-channel JPEG', async () => {
  const png = await sharp({
    create: { width: 300, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
  const pdf = await scanPagesToPdf([asFile(png, 'p.png', 'image/png')]);
  const page = sharp(extractScanPages(pdf)[0]);
  assert.equal((await page.metadata()).channels, 3);
  const { data } = await page.raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 240 && data[1] > 240 && data[2] > 240, 'transparent area became white');
});

test('bytes that are not JPEG or PNG are rejected whatever type the browser claims', async () => {
  const text = Buffer.from('<script>alert(1)</script>');
  assert.equal(await code(scanPagesToPdf([asFile(text, 'a.jpg', 'image/jpeg')])), 'INVALID_REQUEST');
  const pdfBytes = Buffer.from('%PDF-1.4\n');
  assert.equal(await code(scanPagesToPdf([asFile(pdfBytes, 'a.png', 'image/png')])), 'INVALID_REQUEST');
});

test('a truncated image is rejected rather than stored', async () => {
  const whole = await noise(800, 600);
  const cut = whole.subarray(0, Math.floor(whole.length / 2));
  assert.equal(await code(scanPagesToPdf([asFile(cut, 'c.jpg', 'image/jpeg')])), 'INVALID_REQUEST');
});

test('a decompression bomb (huge pixel count, tiny file) is rejected', async () => {
  const bomb = await sharp({ create: { width: 7000, height: 6000, channels: 3, background: '#fff' } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  assert.ok(bomb.length < 1024 * 1024);
  assert.equal(await code(scanPagesToPdf([asFile(bomb, 'b.png', 'image/png')])), 'INVALID_REQUEST');
});

test('zero pages, six pages and an empty file are rejected', async () => {
  const tiny = await noise(64, 64);
  assert.equal(await code(scanPagesToPdf([])), 'INVALID_REQUEST');
  const six = Array.from({ length: 6 }, () => asFile(tiny, 't.jpg', 'image/jpeg'));
  assert.equal(await code(scanPagesToPdf(six)), 'INVALID_REQUEST');
  assert.equal(
    await code(scanPagesToPdf([asFile(Buffer.alloc(0), 'e.jpg', 'image/jpeg')])),
    'INVALID_REQUEST',
  );
});

test('pages that cannot fit under the ceiling fail with SCAN_TOO_LARGE after trying the smaller tier', async () => {
  const pages = await Promise.all(Array.from({ length: 3 }, () => noise(2000, 1500, 50)));
  const files = pages.map((p, i) => asFile(p, `p${i}.jpg`, 'image/jpeg'));
  assert.equal(await code(scanPagesToPdf(files, 100 * 1024)), 'SCAN_TOO_LARGE');
  assert.equal(await code(scanPagesToPdf(files)), 'ok', 'the same pages fit the real ceiling');
});
