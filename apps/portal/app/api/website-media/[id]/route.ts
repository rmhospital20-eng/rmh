import { createClient } from '@supabase/supabase-js';
import { env, rpc, serviceClient } from '../../../../lib/server/supabase';
import { websiteUuid } from '@hms/validation/website';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  try {
    const id = (await params).id;
    if (!websiteUuid(id)) return new Response(null, { status: 404, headers });
    const anon = createClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const asset = await rpc<{ key: string } | null>(anon, 'hms_website_public_asset', {
      p_slug: env('HMS_ORGANIZATION_SLUG'),
      p_id: id,
    });
    if (!asset) return new Response(null, { status: 404, headers });
    const result = await serviceClient().storage.from('hms-website-media').download(asset.key);
    if (result.error || !result.data || result.data.size > 8388608)
      return new Response(null, { status: 404, headers });
    return new Response(await result.data.arrayBuffer(), {
      headers: { ...headers, 'Content-Type': 'image/webp' },
    });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
