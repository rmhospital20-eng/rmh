/**
 * Minimal, dependency-free PDF writer for scanned prescription pages, plus an extractor that only trusts
 * PDFs this module built. Each page is one JPEG embedded as a DCTDecode image; nothing else (no scripts, no
 * forms, no attachments), so the output is inert. Pure functions: no I/O, safe on the client or the server.
 */
export const MAX_SCAN_PAGES = 5;
export const SCAN_PRODUCER = 'HMS prescription scan';
/** A4 long edge in PDF points; each page keeps the photo's own aspect ratio. */
const LONG_EDGE = 842;
const ascii = new TextEncoder();
const IMAGE_FILTER = '/Filter /DCTDecode /Length ';
const IMAGE_FILTER_BYTES = ascii.encode(IMAGE_FILTER);

export type JpegInfo = { width: number; height: number; components: 1 | 3 };

/** Read size and colour components from the JPEG's start-of-frame header; throws INVALID_JPEG otherwise. */
export function jpegInfo(bytes: Uint8Array): JpegInfo {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('INVALID_JPEG');
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) throw new Error('INVALID_JPEG');
    while (bytes[i] === 0xff && i + 1 < bytes.length) i++;
    const marker = bytes[i++];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) break;
    const length = (bytes[i] << 8) | bytes[i + 1];
    if (length < 2) throw new Error('INVALID_JPEG');
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      if (length < 8 || i + 7 >= bytes.length) throw new Error('INVALID_JPEG');
      const height = (bytes[i + 3] << 8) | bytes[i + 4];
      const width = (bytes[i + 5] << 8) | bytes[i + 6];
      const components = bytes[i + 7];
      if (!width || !height || (components !== 1 && components !== 3)) throw new Error('INVALID_JPEG');
      return { width, height, components };
    }
    i += length;
  }
  throw new Error('INVALID_JPEG');
}

const num = (n: number) => String(Math.round(n * 100) / 100);

/** Build one PDF with a page per JPEG (1 to MAX_SCAN_PAGES). Input must already be sanitised JPEG bytes. */
export function buildScanPdf(jpegs: Uint8Array[]): Uint8Array<ArrayBuffer> {
  if (jpegs.length < 1 || jpegs.length > MAX_SCAN_PAGES) throw new Error('INVALID_REQUEST');
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? ascii.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: () => void) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    body();
    push('endobj\n');
  };
  push('%PDF-1.4\n');
  push(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  const pageId = (i: number) => 4 + 3 * i;
  object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>\n'));
  object(2, () =>
    push(
      `<< /Type /Pages /Count ${jpegs.length} /Kids [${jpegs.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>\n`,
    ),
  );
  object(3, () => push(`<< /Producer (${SCAN_PRODUCER}) >>\n`));
  jpegs.forEach((jpeg, i) => {
    const { width, height, components } = jpegInfo(jpeg);
    const scale = LONG_EDGE / Math.max(width, height);
    const w = num(width * scale),
      h = num(height * scale);
    const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q\n`;
    object(pageId(i), () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${pageId(i) + 2} 0 R >> >> /Contents ${pageId(i) + 1} 0 R >>\n`,
      ),
    );
    object(pageId(i) + 1, () => {
      push(`<< /Length ${content.length} >>\nstream\n`);
      push(content);
      push('endstream\n');
    });
    object(pageId(i) + 2, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /${components === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 ${IMAGE_FILTER}${jpeg.length} >>\nstream\n`,
      );
      push(jpeg);
      push('\nendstream\n');
    });
  });
  const size = 4 + 3 * jpegs.length;
  const xref = length;
  push(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let id = 1; id < size; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${size} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

const PRODUCER_BYTES = ascii.encode(`/Producer (${SCAN_PRODUCER})`);
const STREAM_START = ascii.encode('>>\nstream\n');
const STREAM_END = ascii.encode('\nendstream\n');

function find(haystack: Uint8Array, needle: Uint8Array, from = 0) {
  outer: for (let i = from; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}
const matches = (data: Uint8Array, at: number, expected: Uint8Array) =>
  at >= 0 && at + expected.length <= data.length && expected.every((b, k) => data[at + k] === b);

/**
 * Pull the page JPEGs back out of a PDF produced by buildScanPdf. Returns null for any other PDF or for a
 * damaged one, so callers fall back to showing the PDF itself. Declared lengths are followed, never searched
 * inside image data, so image bytes that imitate PDF syntax cannot add or hide pages.
 */
export function extractScanPages(pdf: Uint8Array): Uint8Array<ArrayBuffer>[] | null {
  if (pdf.length < 64 || find(pdf, PRODUCER_BYTES) < 0) return null;
  const head = ascii.encode('%PDF-1.4\n');
  const tail = ascii.encode('%%EOF');
  if (!matches(pdf, 0, head) || !matches(pdf, pdf.length - tail.length - 1, tail)) return null;
  const pages: Uint8Array<ArrayBuffer>[] = [];
  let from = 0;
  for (;;) {
    const at = find(pdf, IMAGE_FILTER_BYTES, from);
    if (at < 0) break;
    let i = at + IMAGE_FILTER_BYTES.length,
      declared = 0,
      digits = 0;
    while (pdf[i] >= 0x30 && pdf[i] <= 0x39 && digits < 9) {
      declared = declared * 10 + (pdf[i++] - 0x30);
      digits++;
    }
    if (!digits || pdf[i] !== 0x20 || !matches(pdf, i + 1, STREAM_START)) return null;
    const start = i + 1 + STREAM_START.length;
    const end = start + declared;
    if (declared < 4 || end > pdf.length || !matches(pdf, end, STREAM_END)) return null;
    const page = pdf.subarray(start, end);
    if (
      page[0] !== 0xff ||
      page[1] !== 0xd8 ||
      page[end - start - 2] !== 0xff ||
      page[end - start - 1] !== 0xd9
    )
      return null;
    pages.push(page.slice());
    if (pages.length > MAX_SCAN_PAGES) return null;
    from = end + STREAM_END.length;
  }
  return pages.length ? pages : null;
}
