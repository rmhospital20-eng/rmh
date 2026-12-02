import { demoPublic } from '../../../../lib/live';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = {
    'Cache-Control': 'private, no-store, max-age=0',
    'CDN-Cache-Control': 'no-store',
    'Vercel-CDN-Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  };
  if (process.env.NODE_ENV !== 'development' || !demoPublic)
    return new Response(null, { status: 404, headers });
  try {
    const { developmentMediaBytes } = await import('../../../../lib/development-media');
    const bytes = developmentMediaBytes((await params).id);
    return bytes
      ? new Response(new Uint8Array(bytes), { headers: { ...headers, 'Content-Type': 'image/webp' } })
      : new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
