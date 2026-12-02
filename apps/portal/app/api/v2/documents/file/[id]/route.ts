import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { currentUser, sessionClient, serviceClient, rpc } from '../../../../../../lib/server/supabase';
import { recordDenial } from '../../../../../../lib/server/denials';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
/** Recheck release and ownership for every download; never hand out a reusable Storage capability URL. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = {
    'Cache-Control': 'private, no-store',
    'CDN-Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  let actor: string | undefined;
  try {
    const id = z
        .string()
        .uuid()
        .parse((await params).id),
      c = await sessionClient();
    actor = (await currentUser(c)).id;
    const storagePath = await rpc<string>(c, 'hms_v3_document_access', { p_id: id }),
      result = await serviceClient().storage.from('hms-private-documents').download(storagePath);
    if (result.error || !result.data || result.data.size > 10485760)
      return new Response(null, { status: 404, headers });
    const mime = ['application/pdf', 'image/jpeg', 'image/png'].includes(result.data.type)
      ? result.data.type
      : 'application/octet-stream';
    const extension =
      mime === 'application/pdf'
        ? 'pdf'
        : mime === 'image/jpeg'
          ? 'jpg'
          : mime === 'image/png'
            ? 'png'
            : 'bin';
    return new Response(await result.data.arrayBuffer(), {
      headers: {
        ...headers,
        'Content-Type': mime,
        'Content-Disposition': `attachment; filename="document.${extension}"`,
      },
    });
  } catch (e) {
    await recordDenial(e, { requestId: randomUUID(), surface: 'v2', path: 'documents/file', actor });
    return new Response(null, { status: 403, headers });
  }
}
