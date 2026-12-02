import 'server-only';
import { z } from 'zod';
import { websiteIssues } from '@hms/validation/website';
import { rpc, type sessionClient } from './supabase';
type Client = Awaited<ReturnType<typeof sessionClient>>;
type Scope = { p_org: string; p_branch: string };
const text = (max: number) => z.string().trim().max(max);
const pair = z.object({ en: text(20000), hi: text(20000) }).strict();
const uid = z.string().uuid();
const optionalId = uid.or(z.literal(''));
const date = z.object({ date: z.string().nullable(), type: text(30), provenance: pair }).strict();
export const websiteDocumentSchema = z
  .object({
    kind: z.enum(['page', 'service', 'article', 'faq', 'landing']),
    slug: text(80),
    title: text(160),
    titleHi: text(160),
    summary: text(400),
    summaryHi: text(400),
    body: text(20000),
    bodyHi: text(20000),
    category: text(80),
    author: text(120),
    seoTitle: text(100),
    seoTitleHi: text(100),
    seoDescription: text(200),
    seoDescriptionHi: text(200),
    ogTitle: text(100),
    ogTitleHi: text(100),
    ogDescription: text(200),
    ogDescriptionHi: text(200),
    assetId: optionalId,
    mediaSlot: text(100),
    featured: z.boolean(),
    displayOrder: z.number().int().min(-999999).max(999999),
    visible: z.boolean(),
    startsAt: text(40),
    expiresAt: text(40),
    departmentId: optionalId,
    doctorId: optionalId,
    media: z
      .object({
        publisher: pair,
        categories: z
          .array(z.enum(['Newspaper', 'Video', 'Radio', 'Health Camps', 'Community Healthcare']))
          .max(5),
        dates: z.array(date).max(50),
        provisional: z.boolean(),
        imageAssetId: optionalId.optional(),
        socialAssetId: optionalId.optional(),
        clips: z
          .array(z.object({ assetId: optionalId, title: pair, attribution: pair, quality: pair }).strict())
          .max(50),
        videos: z
          .array(
            z
              .object({
                id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
                title: pair,
                publisher: pair,
                durationSeconds: z.number().int().positive().max(999999).optional(),
                posterAssetId: optionalId.optional(),
              })
              .strict(),
          )
          .max(50),
        sources: z.array(z.object({ title: pair, url: text(2000) }).strict()).max(50),
        timeline: z.array(date.extend({ description: pair }).strict()).max(50),
        associatedDoctorId: optionalId.optional(),
        relatedIds: z.array(uid).max(50).optional(),
        radio: z
          .object({ programme: pair, station: pair, topic: pair, participants: pair, scheduledTime: pair })
          .strict()
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
const review = z
  .object({
    reference: text(300),
    editorial: z.boolean().optional(),
    translation: z.boolean().optional(),
    permissions: z.boolean().optional(),
    privacy: z.boolean().optional(),
    consent: z.boolean().optional(),
    institutional: z.boolean().optional(),
    availability: z.boolean().optional(),
    embedding: z.boolean().optional(),
    resolveProvisional: z.boolean().optional(),
  })
  .strict();
export async function websiteGet(c: Client, path: string, args: Scope) {
  if (path === 'product/website') return rpc(c, 'hms_website_dashboard', args);
  return undefined;
}
export async function websitePost(c: Client, path: string, body: unknown, args: Scope) {
  if (path === 'product/website/asset-metadata') {
    const x = z
      .object({
        id: uid,
        version: z.number().int().positive(),
        data: z
          .object({
            name: text(160).min(1),
            category: text(80),
            alt: text(300).min(5),
            altHi: text(300).min(5),
            source: text(1000).min(3),
          })
          .strict(),
      })
      .strict()
      .parse(body);
    return rpc(c, 'hms_website_asset_metadata', {
      ...args,
      p_id: x.id,
      p_version: x.version,
      p_data: x.data,
    });
  }
  if (path === 'product/website/save') {
    const x = z
      .object({ id: uid.nullable(), version: z.number().int().min(0), document: websiteDocumentSchema })
      .strict()
      .parse(body);
    const issues = websiteIssues(x.document);
    if (issues.length) throw new Error('WEBSITE_VALIDATION: ' + issues.join(' '));
    return rpc(c, 'hms_website_content_save', {
      ...args,
      p_id: x.id,
      p_version: x.version,
      p_document: x.document,
    });
  }
  if (path === 'product/website/transition' || path === 'product/website/asset-transition') {
    const x = z
      .object({ id: uid, version: z.number().int().positive(), action: text(20), review: review.optional() })
      .strict()
      .parse(body);
    const allowed = path.endsWith('/transition')
      ? ['submit', 'return', 'approve', 'publish', 'unpublish', 'archive']
      : ['review', 'release', 'archive', 'revoke'];
    if (!allowed.includes(x.action)) throw new Error('INVALID_REQUEST');
    return rpc(
      c,
      path.endsWith('/transition') ? 'hms_website_content_transition' : 'hms_website_asset_transition',
      {
        ...args,
        p_id: x.id,
        p_version: x.version,
        p_action: x.action,
        p_review: x.review || {},
      },
    );
  }
  return undefined;
}
