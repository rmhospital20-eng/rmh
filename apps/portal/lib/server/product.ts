import 'server-only';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { rpc, type sessionClient } from './supabase';
import { websiteGet, websitePost } from './website';
import { channels } from './notifications';
import { paymentStatus } from './razorpay';
type Client = Awaited<ReturnType<typeof sessionClient>>;
type Args = { p_org: string; p_branch: string };
const id = z.string().uuid();
const text = (max: number) => z.string().trim().max(max);
export async function productGet(c: Client, path: string, args: Args) {
  const website = await websiteGet(c, path, args);
  if (website !== undefined) return website;
  switch (path) {
    case 'product/family-grants':
      return rpc(c, 'hms_product_family_manage', { ...args, p_action: 'read' });
    case 'product/structure':
      return rpc(c, 'hms_product_structure', { ...args, p_action: 'read' });
    case 'product/custodian':
      return rpc(c, 'hms_v5_care_list', args);
    case 'product/policies':
      return rpc(c, 'hms_product_policies', args);
    case 'product/settings':
      return rpc(c, 'hms_product_settings', { ...args, p_action: 'read' });
    case 'product/doctors':
      return rpc(c, 'hms_product_doctors', args);
    case 'product/displays':
      return rpc(c, 'hms_product_display_manage', { ...args, p_action: 'read' });
    case 'product/integrations':
      // Permissions are checked by the same configuration read; no credentials leave the server.
      await rpc(c, 'hms_product_settings', { ...args, p_action: 'read' });
      return {
        payments: paymentStatus(),
        sms: channels().includes('sms') ? 'configured' : 'not configured',
        whatsapp: channels().includes('whatsapp') ? 'configured' : 'not configured',
        email: channels().includes('email') ? 'configured' : 'not configured',
        scanner: process.env.HMS_PRIVATE_SCANNER_URL ? 'configured' : 'not configured',
        scheduler: (process.env.CRON_SECRET || '').length >= 32 ? 'configured' : 'not configured',
      };
    default:
      return undefined;
  }
}
export async function productPost(c: Client, path: string, b: unknown, args: Args) {
  const website = await websitePost(c, path, b, args);
  if (website !== undefined) return website;
  switch (path) {
    case 'product/family-grant': {
      const x = z
        .object({
          action: z.enum(['issue', 'revoke']),
          id: id.optional(),
          mrn: text(40).optional(),
          userId: id.optional(),
          relationship: text(80).min(3).optional(),
          reference: text(200).min(5).optional(),
          days: z.number().int().min(1).max(365).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_product_family_manage', {
        ...args,
        p_action: x.action,
        p_id: x.id || null,
        p_mrn: x.mrn || null,
        p_user: x.userId || null,
        p_relationship: x.relationship || null,
        p_reference: x.reference || null,
        p_days: x.days || 30,
      });
    }
    case 'product/custodian': {
      const x = z
        .object({
          id,
          action: z.enum(['previsit', 'renew', 'revoke']),
          reason: text(200).min(3),
          scope: z.enum(['continuing_care', 'correction']).optional(),
          days: z.number().int().min(1).max(365).optional(),
          hours: z.number().int().min(1).max(72).optional(),
        })
        .parse(b);
      if (x.action === 'previsit')
        return rpc(c, 'hms_v5_care_previsit', {
          ...args,
          p_assignment: x.id,
          p_reason: x.reason,
          p_hours: x.hours || 24,
        });
      if (x.action === 'renew')
        return rpc(c, 'hms_v5_care_renew', {
          ...args,
          p_assignment: x.id,
          p_reason: x.reason,
          p_scope: x.scope || 'continuing_care',
          p_days: x.days || 7,
        });
      return rpc(c, 'hms_v5_care_revoke', { ...args, p_assignment: x.id, p_reason: x.reason });
    }
    case 'product/letter/issue': {
      const x = z
        .object({
          appointment: id,
          kind: z.enum(['referral', 'consultation_summary']),
          title: text(160).min(3),
          recipient: text(200),
          body: text(12000).min(10),
          release: z.boolean(),
        })
        .parse(b);
      return rpc(c, 'hms_product_letter_issue', {
        p_appointment: x.appointment,
        p_kind: x.kind,
        p_title: x.title,
        p_recipient: x.recipient,
        p_body: x.body,
        p_release: x.release,
      });
    }
    case 'product/structure': {
      const x = z
        .object({
          id: id.nullable(),
          kind: z.enum(['branch', 'department']),
          name: text(100).min(2),
          code: text(20),
          timezone: text(100),
          active: z.boolean(),
        })
        .parse(b);
      return rpc(c, 'hms_product_structure', {
        ...args,
        p_action: 'save',
        p_kind: x.kind,
        p_id: x.id,
        p_name: x.name,
        p_code: x.code,
        p_timezone: x.timezone,
        p_active: x.active,
      });
    }
    case 'product/policy/save': {
      const section = z.object({
        id: text(80).regex(/^[a-z0-9-]+$/),
        title: text(200).min(2),
        titleHi: text(200).min(2),
        text: text(10000).min(30),
        textHi: text(10000).min(30),
      });
      const x = z
        .object({
          id: id.nullable().optional(),
          expected: z.iso.datetime({ offset: true }).optional(),
          document: z.object({
            kind: z.enum(['privacy', 'terms', 'refund']),
            version: text(50).min(1),
            title: text(150).min(3),
            titleHi: text(150).min(3),
            sections: z.array(section).min(5).max(40),
          }),
        })
        .parse(b);
      return rpc(c, 'hms_website_policy_save', {
        ...args,
        p_id: x.id || null,
        p_expected: x.expected || null,
        p_document: x.document,
      });
    }
    case 'product/policy/transition': {
      const x = z
        .object({
          id,
          action: z.enum(['submit', 'return', 'approve', 'publish']),
          effective: z.iso.datetime().optional(),
          expected: z.iso.datetime({ offset: true }),
          reference: text(300).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_website_policy_transition', {
        ...args,
        p_id: x.id,
        p_action: x.action,
        p_effective: x.effective || null,
        p_reference: x.reference || null,
        p_expected: x.expected,
      });
    }
    case 'product/settings': {
      const x = z
        .object({
          action: z.enum(['save', 'submit', 'approve', 'publish']),
          data: z.record(z.string(), text(1500)).optional(),
          expected: text(80).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_product_settings', {
        ...args,
        p_action: x.action,
        p_data: { ...x.data, _expectedUpdatedAt: x.expected || '' },
      });
    }
    case 'product/doctor/save': {
      const x = z
        .object({
          id: id.nullable(),
          data: z.object({
            membershipId: id,
            departmentId: id.or(z.literal('')),
            name: text(100).min(2),
            slug: text(80).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
            specialty: text(160).min(2),
            feePaise: z.number().int().min(0).max(10000000),
            bio: text(4000),
            registration: text(120),
            qualifications: text(500),
            languages: text(200),
            interests: text(2000),
            experience: text(200),
            verified: z.boolean(),
            published: z.boolean(),
            active: z.boolean(),
          }),
        })
        .parse(b);
      return rpc(c, 'hms_product_doctor_save', { ...args, p_id: x.id, p_data: x.data });
    }
    case 'product/content/meta': {
      const x = z
        .object({
          id,
          data: z.object({
            titleHi: text(160),
            summaryHi: text(400),
            bodyHi: text(20000),
            category: text(80),
            author: text(120),
            reviewer: text(120),
            lastReviewed: text(10),
            mediaSlot: text(100),
            mediaPath: text(300),
            mediaAlt: text(300),
            mediaSource: text(1000),
            mediaLicence: text(1000),
          }),
        })
        .parse(b);
      return rpc(c, 'hms_product_content_meta', { ...args, p_id: x.id, p_data: x.data });
    }
    case 'product/display/create': {
      const x = z.object({ label: text(80).min(2) }).parse(b),
        secret = randomBytes(32).toString('hex');
      await rpc(c, 'hms_product_display_manage', {
        ...args,
        p_action: 'create',
        p_secret: secret,
        p_label: x.label,
      });
      return { secret }; // Shown once, never placed in a URL, logs or browser storage.
    }
    case 'product/display/revoke': {
      const x = z.object({ id }).parse(b);
      return rpc(c, 'hms_product_display_manage', { ...args, p_action: 'revoke', p_id: x.id });
    }
    default:
      return undefined;
  }
}
