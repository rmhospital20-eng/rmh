import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  currentUser,
  env,
  rpc,
  serviceClient,
  sessionClient,
  staffContext,
} from '../../../../lib/server/supabase';
import { limitedBody, WEBSITE_IMAGE_LIMIT, websiteDerivative } from '../../../../lib/server/website-assets';
import { recordDenial } from '../../../../lib/server/denials';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const requestId = randomUUID();
  let actor: string | undefined;
  try {
    if (req.headers.get('origin') !== new URL(env('NEXT_PUBLIC_PORTAL_URL')).origin)
      return NextResponse.json({ error: 'Access denied.' }, { status: 403, headers });
    const c = await sessionClient(),
      user = await currentUser(c),
      ctx = await staffContext(c);
    actor = user.id;
    // Recheck permission through a database-owned operation before decoding or privileged Storage access.
    await rpc(c, 'hms_website_upload_authorize', { p_org: ctx.organizationId, p_branch: ctx.branchId });
    const body = await limitedBody(req, WEBSITE_IMAGE_LIMIT + 16384);
    const form = await new Request(req.url, {
      method: 'POST',
      headers: req.headers,
      body: new Uint8Array(body),
    }).formData();
    const file = form.get('file');
    if (
      !(file instanceof File) ||
      !['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)
    )
      throw new Error('INVALID_IMAGE');
    const meta = z
      .object({
        name: z.string().trim().min(1).max(160),
        alt: z.string().trim().min(5).max(300),
        altHi: z.string().trim().min(5).max(300),
        source: z.string().trim().min(3).max(1000),
        category: z.enum([
          'Hospital photographs',
          'Doctor portraits',
          'Newspaper clippings',
          'Health camp photographs',
          'Video posters',
          'Radio announcements',
          'Health library images',
          'Website illustrations',
          'Approved branding',
        ]),
      })
      .parse({
        name: form.get('name'),
        alt: form.get('alt'),
        altHi: form.get('altHi'),
        source: form.get('source'),
        category: form.get('category'),
      });
    const derivative = await websiteDerivative(new Uint8Array(await file.arrayBuffer()));
    const id = randomUUID(),
      key = `${ctx.organizationId}/${id}.webp`,
      service = serviceClient();
    const uploaded = await service.storage
      .from('hms-website-media')
      .upload(key, derivative.bytes, { contentType: 'image/webp', upsert: false, cacheControl: '0' });
    if (uploaded.error) throw new Error('STORAGE_UNAVAILABLE');
    try {
      await rpc(service, 'hms_website_asset_register', {
        p_org: ctx.organizationId,
        p_branch: ctx.branchId,
        p_actor: user.id,
        p_id: id,
        p_data: {
          ...meta,
          width: derivative.width,
          height: derivative.height,
          bytes: derivative.bytes.byteLength,
          digest: derivative.digest,
        },
      });
    } catch (error) {
      await service.storage.from('hms-website-media').remove([key]);
      throw error;
    }
    return NextResponse.json({ id, status: 'pending' }, { status: 201, headers });
  } catch (e) {
    await recordDenial(e, { requestId, surface: 'v2', path: 'website-assets', actor });
    const message = e instanceof Error ? e.message : '';
    return NextResponse.json(
      {
        error:
          message === 'INVALID_IMAGE'
            ? 'Use a single JPEG, PNG, WebP or AVIF image within 8 MB and 32 megapixels.'
            : message === 'FORBIDDEN'
              ? 'Access denied.'
              : e instanceof z.ZodError
                ? 'Complete the asset metadata in both languages.'
                : 'The image could not be uploaded. Check your access and storage configuration.',
      },
      { status: message === 'FORBIDDEN' ? 403 : message === 'AUTH_REQUIRED' ? 401 : 400, headers },
    );
  }
}
