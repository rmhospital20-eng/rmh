import 'server-only';
import sharp from 'sharp';
import { buildScanPdf, MAX_SCAN_PAGES } from '@hms/core/documents/scan-pdf';

/** Largest PDF we store for a scan. The upload route and the Vercel request body both cap at about 4 MB. */
export const SCAN_PDF_LIMIT = Math.floor(3.8 * 1024 * 1024);
const PAGE_INPUT_LIMIT = 4 * 1024 * 1024;
/** Tried in order; the second tier only runs when the first result is still too large. */
const TIERS = [
  { edge: 1800, quality: 72 },
  { edge: 1500, quality: 60 },
];

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPng = (b: Uint8Array) =>
  b.length > 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => b[i] === value);

/**
 * Turn 1 to MAX_SCAN_PAGES phone photos into one small PDF. Every page is decoded and re-encoded, so the original
 * bytes (EXIF/GPS, embedded profiles, trailing data) never reach storage: it is upright, sRGB, flattened onto white,
 * capped in size and carries no metadata. Throws INVALID_REQUEST for bad input and SCAN_TOO_LARGE when even the
 * smaller tier does not fit.
 */
export async function scanPagesToPdf(
  files: File[],
  limit = SCAN_PDF_LIMIT,
): Promise<Uint8Array<ArrayBuffer>> {
  if (files.length < 1 || files.length > MAX_SCAN_PAGES) throw new Error('INVALID_REQUEST');
  const inputs: Uint8Array<ArrayBuffer>[] = [];
  for (const file of files) {
    if (file.size < 1 || file.size > PAGE_INPUT_LIMIT) throw new Error('INVALID_REQUEST');
    const bytes = new Uint8Array(await file.arrayBuffer());
    // The browser-reported type is ignored: only real JPEG or PNG bytes are decoded.
    if (!isJpeg(bytes) && !isPng(bytes)) throw new Error('INVALID_REQUEST');
    inputs.push(bytes);
  }
  for (const tier of TIERS) {
    let pages: Uint8Array[];
    try {
      pages = await Promise.all(
        inputs.map(
          async (bytes) =>
            new Uint8Array(
              await sharp(bytes, { limitInputPixels: 32_000_000, failOn: 'error' })
                .rotate()
                .flatten({ background: '#ffffff' })
                .toColourspace('srgb')
                .resize({ width: tier.edge, height: tier.edge, fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: tier.quality, mozjpeg: true })
                .toBuffer(),
            ),
        ),
      );
    } catch {
      throw new Error('INVALID_REQUEST');
    }
    const pdf = buildScanPdf(pages);
    if (pdf.length <= limit) return pdf;
  }
  throw new Error('SCAN_TOO_LARGE');
}
