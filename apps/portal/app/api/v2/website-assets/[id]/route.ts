import {
  sessionClient,
  currentUser,
  staffContext,
  serviceClient,
  rpc,
} from '../../../../../lib/server/supabase';
import { randomUUID } from 'node:crypto';
import { recordDenial } from '../../../../../lib/server/denials';
import { websiteUuid } from '@hms/validation/website';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
  let actor: string | undefined;
  try {
    const id = (await params).id;
    if (!websiteUuid(id)) return new Response(null, { status: 404, headers });
    const c = await sessionClient(),
      ctx = await staffContext(c);
    actor = (await currentUser(c)).id;
    const key = await rpc<string>(c, 'hms_website_asset_access', {
      p_org: ctx.organizationId,
      p_branch: ctx.branchId,
      p_id: id,
    });
    const result = await serviceClient().storage.from('hms-website-media').download(key);
    if (result.error || !result.data) return new Response(null, { status: 404, headers });
    return new Response(await result.data.arrayBuffer(), {
      headers: { ...headers, 'Content-Type': 'image/webp', 'Content-Disposition': 'inline' },
    });
  } catch (e) {
    await recordDenial(e, { requestId: randomUUID(), surface: 'v2', path: 'website-assets/read', actor });
    return new Response(null, { status: 403, headers });
  }
}
