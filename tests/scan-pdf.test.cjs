const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  buildScanPdf,
  extractScanPages,
  jpegInfo,
  MAX_SCAN_PAGES,
  SCAN_PRODUCER,
} = require('../packages/core/documents/scan-pdf.ts');

/** Smallest byte sequence our code treats as a JPEG: SOI, one SOF0 segment, filler, EOI. */
function fakeJpeg(width, height, components = 3, filler = []) {
  const sof = [
    0xff,
    0xc0,
    0x00,
    8 + components * 3,
    8,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    components,
  ];
  for (let i = 0; i < components; i++) sof.push(i + 1, 0x11, 0);
  return Uint8Array.from([0xff, 0xd8, ...sof, ...filler, 0xff, 0xd9]);
}
const text = (bytes) => Buffer.from(bytes).toString('latin1');

test('jpegInfo reads dimensions and components, and rejects non-JPEG bytes', () => {
  assert.deepEqual(jpegInfo(fakeJpeg(1200, 1600)), { width: 1200, height: 1600, components: 3 });
  assert.deepEqual(jpegInfo(fakeJpeg(40, 30, 1)), { width: 40, height: 30, components: 1 });
  assert.throws(() => jpegInfo(Uint8Array.from([1, 2, 3, 4])), /INVALID_JPEG/);
  assert.throws(() => jpegInfo(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])), /INVALID_JPEG/);
});

test('buildScanPdf writes a structurally valid PDF with one page per image', () => {
  const pdf = buildScanPdf([fakeJpeg(1200, 1600), fakeJpeg(1600, 1200)]);
  const s = text(pdf);
  assert.ok(s.startsWith('%PDF-1.4\n'));
  assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/Count 2/);
  assert.equal((s.match(/\/Type \/Page /g) || []).length, 2);
  assert.ok(s.includes(`/Producer (${SCAN_PRODUCER})`));
  // The page box follows the image's aspect ratio: portrait stays portrait, landscape stays landscape.
  const boxes = [...s.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [+m[1], +m[2]]);
  assert.equal(boxes.length, 2);
  assert.ok(boxes[0][1] > boxes[0][0]);
  assert.ok(boxes[1][0] > boxes[1][1]);
});

test('xref offsets point at the objects they describe', () => {
  const pdf = buildScanPdf([fakeJpeg(800, 1000), fakeJpeg(800, 1000), fakeJpeg(800, 1000)]);
  const s = text(pdf);
  const start = Number(s.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.ok(s.slice(start).startsWith('xref\n'));
  const size = Number(s.match(/\/Size (\d+)/)[1]);
  const rows = s
    .slice(start)
    .split('\n')
    .slice(2, 2 + size);
  assert.equal(rows.length, size);
  assert.match(rows[0], /^0000000000 65535 f ?$/);
  rows.slice(1).forEach((row, i) => {
    const offset = Number(row.slice(0, 10));
    assert.ok(s.slice(offset).startsWith(`${i + 1} 0 obj\n`), `object ${i + 1} at ${offset}`);
  });
});

test('extractScanPages returns the exact embedded JPEG bytes, in order', () => {
  const pages = [fakeJpeg(1200, 1600, 3, [1, 2, 3, 4, 5]), fakeJpeg(900, 1200, 3, [9, 8, 7])];
  const out = extractScanPages(buildScanPdf(pages));
  assert.equal(out.length, 2);
  assert.deepEqual(Buffer.from(out[0]), Buffer.from(pages[0]));
  assert.deepEqual(Buffer.from(out[1]), Buffer.from(pages[1]));
});

test('image bytes that imitate PDF syntax cannot forge or hide pages', () => {
  const hostile = Buffer.from('/Filter /DCTDecode /Length 5 >>\nstream\nAAAAA\nendstream endobj');
  const pages = [fakeJpeg(700, 900, 3, [...hostile]), fakeJpeg(700, 900)];
  const out = extractScanPages(buildScanPdf(pages));
  assert.equal(out.length, 2);
  assert.deepEqual(Buffer.from(out[0]), Buffer.from(pages[0]));
});

test('foreign, truncated and tampered PDFs are not treated as scans', () => {
  const foreign = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< >>\n%%EOF\n');
  assert.equal(extractScanPages(foreign), null);
  assert.equal(extractScanPages(Uint8Array.from([1, 2, 3])), null);
  const good = buildScanPdf([fakeJpeg(600, 800)]);
  assert.equal(extractScanPages(good.subarray(0, Math.floor(good.length / 2))), null);
  const lying = Buffer.from(good);
  const at = lying.indexOf('/Length ', lying.indexOf('/DCTDecode')) + 8;
  lying.write('999999', at, 'latin1');
  assert.equal(extractScanPages(lying), null);
});

test('page count is bounded', () => {
  assert.equal(MAX_SCAN_PAGES, 5);
  assert.throws(() => buildScanPdf([]), /INVALID_REQUEST/);
  assert.throws(
    () => buildScanPdf(Array.from({ length: MAX_SCAN_PAGES + 1 }, () => fakeJpeg(100, 100))),
    /INVALID_REQUEST/,
  );
});
