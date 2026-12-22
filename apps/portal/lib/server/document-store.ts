import 'server-only';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { isolatedSyntheticDevelopment } from './local-development';

/**
 * Private object storage for staff-scanned prescriptions on Backblaze B2, through its S3-compatible API.
 *
 * Off unless all five HMS_B2_* settings are present (the Supabase bucket stays the default). The bucket must stay private:
 * nothing here creates a link a browser could keep. Reads go through the portal's own access check, and a failure is an
 * outage (STORAGE_UNAVAILABLE), never "not found" and never a silent switch to another store.
 *
 * Client options follow the AWS SDK v3 announcement for the S3 default-integrity change (v3.729.0), which says the extra
 * checksums can be turned off with `WHEN_REQUIRED`: https://github.com/aws/aws-sdk-js-v3/issues/6810
 * B2 documents no support for those checksum headers, so both directions are set to WHEN_REQUIRED.
 * Backblaze app-key rules (master key unsupported, bucket-restricted keys, writeFiles + deleteFiles for Delete Object):
 * https://www.backblaze.com/docs/cloud-storage-s3-compatible-app-keys
 */
const UUID = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
// `<organisation>/<patient>/b2-<id>` is what the portal stores; `healthcheck/<id>` is for scripts/check-b2.cjs only.
const KEY = new RegExp(`^(?:${UUID}/${UUID}/b2-|healthcheck/)${UUID}$`);

type B2Config = {
  endpoint: string;
  region: string;
  bucket: string;
  keyId: string;
  secret: string;
  loopback: boolean;
};

export function b2Config(): B2Config | null {
  const e = process.env,
    endpoint = e.HMS_B2_ENDPOINT,
    region = e.HMS_B2_REGION,
    bucket = e.HMS_B2_BUCKET,
    keyId = e.HMS_B2_KEY_ID,
    secret = e.HMS_B2_APPLICATION_KEY;
  if (!endpoint || !region || !bucket || !keyId || !secret) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  // https everywhere. Plain http only to the loopback stub on the disposable local preview stack (same rule as scanner.ts).
  const loopback = url.protocol === 'http:' && url.hostname === '127.0.0.1' && isolatedSyntheticDevelopment();
  if (url.protocol !== 'https:' && !loopback) return null;
  return { endpoint: url.origin, region, bucket, keyId, secret, loopback };
}
export const b2Enabled = () => b2Config() !== null;
/**
 * 'off' = no keys set (use the Supabase bucket as before). 'misconfigured' = a key is set but the rest is unusable: callers must
 * refuse the upload, because quietly using another store would put a scan somewhere the owner did not choose.
 */
export function b2State(): 'off' | 'on' | 'misconfigured' {
  if (b2Config()) return 'on';
  return process.env.HMS_B2_KEY_ID || process.env.HMS_B2_APPLICATION_KEY ? 'misconfigured' : 'off';
}
/** True for the `<organisation>/<patient>/b2-<id>` paths this store writes (the marker that says where a scan lives). */
export const isB2Path = (path: string) => new RegExp(`^${UUID}/${UUID}/b2-${UUID}$`).test(path);

let cached: { id: string; client: S3Client } | undefined;
function client(config: B2Config) {
  const id = JSON.stringify(config);
  if (cached?.id !== id) {
    cached = {
      id,
      client: new S3Client({
        endpoint: config.endpoint,
        region: config.region,
        credentials: { accessKeyId: config.keyId, secretAccessKey: config.secret },
        // The loopback stub has no bucket subdomain; B2 itself is addressed the default (virtual-hosted) way.
        forcePathStyle: config.loopback,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        maxAttempts: 2,
        requestHandler: { connectionTimeout: 5000, requestTimeout: 20000 },
      }),
    };
  }
  return cached.client;
}

function prepare(key: string) {
  if (!KEY.test(key)) throw new Error('INVALID_REQUEST');
  const config = b2Config();
  if (!config) throw new Error('STORAGE_UNAVAILABLE');
  return { config, s3: client(config) };
}
// Operators need to tell a wrong key from an outage, so log the error name and status only: never the key, body or secrets.
function unavailable(operation: string, error: unknown): never {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  console.error(
    `[document-store] ${operation} failed: ${e?.name ?? 'Error'} (${e?.$metadata?.httpStatusCode ?? 'no response'})`,
  );
  throw new Error('STORAGE_UNAVAILABLE');
}

export async function b2Put(key: string, bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<void> {
  const { config, s3 } = prepare(key);
  try {
    await s3.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: bytes,
        ContentLength: bytes.length,
        ContentType: contentType,
      }),
    );
  } catch (error) {
    unavailable('put', error);
  }
}

/** The stored bytes, or null only when the object really does not exist. */
export async function b2Get(
  key: string,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string } | null> {
  const { config, s3 } = prepare(key);
  try {
    const result = await s3.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    if (!result.Body) return null;
    const bytes = await result.Body.transformToByteArray();
    return { bytes: new Uint8Array(bytes), contentType: result.ContentType ?? 'application/octet-stream' };
  } catch (error) {
    if ((error as { name?: string })?.name === 'NoSuchKey') return null;
    return unavailable('get', error);
  }
}

/** Deleting what is not there is not an error. One object per call: B2 does not accept the batch delete's checksum. */
export async function b2Delete(key: string): Promise<void> {
  const { config, s3 } = prepare(key);
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  } catch (error) {
    unavailable('delete', error);
  }
}
