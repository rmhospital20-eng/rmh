import { publicSettings } from '../../../../lib/live';
import { portalUrl } from '../../../../lib/config';
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    const file = (await params).file;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/i.test(file) ||
      !(await publicSettings()).launchReady
    )
      return new Response(null, { status: 404, headers });
    const url = new URL('/api/website-media/' + file.slice(0, -5), portalUrl);
    if (url.protocol !== 'https:' && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
      return new Response(null, { status: 404, headers });
    const r = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (
      !r.ok ||
      !r.headers.get('content-type')?.startsWith('image/webp') ||
      Number(r.headers.get('content-length') || 0) > 8388608
    )
      return new Response(null, { status: 404, headers });
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength > 8388608) return new Response(null, { status: 404, headers });
    return new Response(bytes, { headers: { ...headers, 'Content-Type': 'image/webp' } });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
