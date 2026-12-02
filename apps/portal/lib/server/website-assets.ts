import 'server-only';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
export const WEBSITE_IMAGE_LIMIT = 8 * 1024 * 1024;
/** Decode real raster bytes; re-encode a derivative with no retained metadata, script or original filename. */
export async function websiteDerivative(bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > WEBSITE_IMAGE_LIMIT) throw new Error('INVALID_IMAGE');
  const image = sharp(bytes, { limitInputPixels: 32000000, failOn: 'warning' });
  const metadata = await image.metadata();
  if (metadata.format === 'heif' && metadata.compression !== 'av1') throw new Error('INVALID_IMAGE');
  if (
    !['jpeg', 'png', 'webp', 'avif', 'heif'].includes(metadata.format || '') ||
    !metadata.width ||
    !metadata.height ||
    metadata.width > 12000 ||
    metadata.height > 12000 ||
    (metadata.pages || 1) > 1
  )
    throw new Error('INVALID_IMAGE');
  const result = await image.rotate().webp({ quality: 92 }).toBuffer({ resolveWithObject: true });
  if (result.data.byteLength > WEBSITE_IMAGE_LIMIT) throw new Error('INVALID_IMAGE');
  return {
    bytes: result.data,
    width: result.info.width,
    height: result.info.height,
    digest: createHash('sha256').update(result.data).digest('hex'),
  };
}
export async function limitedBody(req: Request, limit: number) {
  if (Number(req.headers.get('content-length') || 0) > limit || !req.body) throw new Error('INVALID_IMAGE');
  const reader = req.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Error('INVALID_IMAGE');
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
