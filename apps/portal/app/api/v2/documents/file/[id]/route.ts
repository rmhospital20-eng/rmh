import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { extractScanPages, MAX_SCAN_PAGES } from '@hms/core/documents/scan-pdf';
import { currentUser, sessionClient, serviceClient, rpc } from '../../../../../../lib/server/supabase';
import { recordDenial } from '../../../../../../lib/server/denials';
import { b2Get, isB2Path } from '../../../../../../lib/server/document-store';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
/**
 * Recheck release and ownership for every read; never hand out a reusable Storage capability URL.
 * Default: download. `?inline=1` shows the file in the browser, `?info=1` returns its type and page count, and
 * `?page=N` returns one page as an image (scans made by the prescription scanner only). All variants pass the same
 * access check before a single byte is read from Storage.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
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
      query = new URL(req.url).searchParams,
      c = await sessionClient();
    actor = (await currentUser(c)).id;
    const storagePath = await rpc<string>(c, 'hms_v3_document_access', { p_id: id });
    // The path says where the file lives (`b2-` = Backblaze B2); the access check above ran for either store.
    let buffer: ArrayBuffer, type: string;
    if (isB2Path(storagePath)) {
      const hit = await b2Get(storagePath);
      if (!hit || hit.bytes.length > 10485760) return new Response(null, { status: 404, headers });
      buffer = hit.bytes.buffer;
      type = hit.contentType;
    } else {
      const result = await serviceClient().storage.from('hms-private-documents').download(storagePath);
      if (result.error || !result.data || result.data.size > 10485760)
        return new Response(null, { status: 404, headers });
      buffer = await result.data.arrayBuffer();
      type = result.data.type;
    }
    const mime = ['application/pdf', 'image/jpeg', 'image/png'].includes(type)
      ? type
      : 'application/octet-stream';
    const extension =
      mime === 'application/pdf'
        ? 'pdf'
        : mime === 'image/jpeg'
          ? 'jpg'
          : mime === 'image/png'
            ? 'png'
            : 'bin';
    if (query.has('info')) {
      const pages = mime === 'application/pdf' ? (extractScanPages(new Uint8Array(buffer))?.length ?? 0) : 1;
      return Response.json({ mime, pages }, { headers });
    }
    if (query.has('page')) {
      const n = z.coerce.number().int().min(1).max(MAX_SCAN_PAGES).parse(query.get('page'));
      if (mime === 'application/pdf') {
        const page = extractScanPages(new Uint8Array(buffer))?.[n - 1];
        if (!page) return new Response(null, { status: 404, headers });
        return new Response(page, {
          headers: {
            ...headers,
            'Content-Type': 'image/jpeg',
            'Content-Disposition': 'inline; filename="page.jpg"',
          },
        });
      }
      if (n !== 1 || mime === 'application/octet-stream') return new Response(null, { status: 404, headers });
      return new Response(buffer, {
        headers: {
          ...headers,
          'Content-Type': mime,
          'Content-Disposition': `inline; filename="page.${extension}"`,
        },
      });
    }
    return new Response(buffer, {
      headers: {
        ...headers,
        'Content-Type': mime,
        'Content-Disposition': `${query.get('inline') === '1' && mime !== 'application/octet-stream' ? 'inline' : 'attachment'}; filename="document.${extension}"`,
      },
    });
  } catch (e) {
    // A storage outage is not a denial: say so (503) instead of telling a clinician they lack access.
    if (e instanceof Error && e.message === 'STORAGE_UNAVAILABLE')
      return new Response(null, { status: 503, headers });
    await recordDenial(e, { requestId: randomUUID(), surface: 'v2', path: 'documents/file', actor });
    return new Response(null, { status: 403, headers });
  }
}
