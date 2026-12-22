import 'server-only';
import { isolatedSyntheticDevelopment } from './local-development';

/**
 * The approved PRIVATE malware scanner for patient documents. No scanner = no upload; there is no bypass and no public
 * scanning service. The URL must be https. The only exception is the disposable local preview stack
 * (isolatedSyntheticDevelopment: dev server, synthetic organisation, Supabase on 127.0.0.1:56321), which may use a
 * loopback http stub so the feature can be built and tested without a real scanner.
 */
export function scannerConfig(): { url: URL; token: string } | null {
  const raw = process.env.HMS_PRIVATE_SCANNER_URL,
    token = process.env.HMS_PRIVATE_SCANNER_TOKEN;
  if (!raw || !token) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const localStub =
    url.protocol === 'http:' && url.hostname === '127.0.0.1' && isolatedSyntheticDevelopment();
  return url.protocol === 'https:' || localStub ? { url, token } : null;
}
export const uploadsEnabled = () => scannerConfig() !== null;

/** true = clean, false = rejected. An unreachable or failing scanner is an outage, never a pass. */
export async function scanIsClean(bytes: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const config = scannerConfig();
  if (!config) throw new Error('SCANNER_UNAVAILABLE');
  let response: Response;
  try {
    response = await fetch(config.url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/octet-stream' },
      body: bytes,
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw new Error('SCANNER_UNAVAILABLE');
  }
  if (response.status >= 500) throw new Error('SCANNER_UNAVAILABLE');
  if (!response.ok) return false;
  return (await response.json().catch(() => ({}))).clean === true;
}
