import { productGet, productPost } from '../../../../lib/server/product';
import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  sessionClient,
  serviceClient,
  staffContext,
  currentUser,
  rpc,
  scope,
  env,
} from '../../../../lib/server/supabase';
import { opdGet, opdPost, patientPost } from '../../../../lib/server/opd';
import { p3Get, p3Post, p3PatientGet, p3PatientPost } from '../../../../lib/server/phase3';
import { demoEnabled } from '../../../../lib/config';
import { recordDenial, type DenialContext } from '../../../../lib/server/denials';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const out = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } });
const id = z.string().uuid(),
  day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  role = z.enum(['doctor', 'receptionist', 'billing', 'content_manager', 'super_admin']);
const errs: Record<string, string> = {
  SLUG_ALREADY_EXISTS: 'That canonical URL already belongs to another content item. Open the existing item instead.',
  CANONICAL_IDENTITY_LOCKED: 'A published URL cannot be changed here. Keep the existing content type and canonical slug.',
  REVIEW_REFERENCE_REQUIRED: 'Record the completed independent review and its reference.',
  MEDIA_REVIEW_REQUIRED: 'Complete copyright, privacy, consent and institutional review first.',
  PROVISIONAL_REVIEW_REQUIRED: 'This provisional story needs explicit verification and privacy resolution.',
  VIDEO_REVIEW_REQUIRED: 'Verify availability and embedding permission for every attached video.',
  ASSET_IN_USE: 'This asset is used by published content. Replace or unpublish those uses first.',
  NOT_FOUND: 'This item is unavailable in your organization.',
  CONTACT_VALIDATION_REQUIRED: 'Check phone, email, postal code, public links and map details before approval.',
  FORBIDDEN: 'Access denied.',
  NOTICE_CHANGED: 'A policy has changed. Reload the booking policies.',
  LEGAL_APPROVAL_REQUIRED: 'Record a legal approval reference and effective date.',
  HOSPITAL_INFORMATION_REQUIRED: 'Approved hospital and privacy contact information is required.',
  ONBOARDING_REQUIRED: 'Complete independent staff onboarding before publishing this profile.',
  CONTENT_LOCKED: 'Create a new version to change published content.',
  FORBIDDEN_OR_INVALID_TRANSITION: 'This action requires an independent authorised reviewer or publisher.',
  AUTH_REQUIRED: 'Sign in again.',
  INVALID_REQUEST: 'Check the submitted fields.',
  SLOT_UNAVAILABLE: 'That time is no longer available.',
  INVALID_STATUS: 'This operation is not allowed for the current visit or payment status.',
  SIGNED_RECORD: 'Issued records cannot be overwritten.',
  REGISTRATION_REQUIRED: 'Doctor registration number is required.',
  LEAVE_HAS_BOOKINGS: 'Move or cancel affected bookings before adding leave.',
  BOOKING_DISABLED: 'Online booking is closed.',
  CONTACT_NOT_VERIFIED: 'Verify this contact first.',
  DOCTOR_PROFILE_REQUIRED: 'Provision a doctor profile and branch first.',
  EXISTING_MEMBERSHIP: 'The identity already belongs to a team; review it manually.',
  CONFIGURATION_REQUIRED: 'This integration is not configured.',
  STEP_UP_REQUIRED:
    'Your last authenticator check is too old. Sign out, sign in again with your authenticator code, then retry.',
  INVALID_STATE: 'This onboarding step is not available in the current state.',
  INVITATION_EXPIRED: 'The invitation has expired. Start onboarding again.',
  FACTOR_CHANGED: 'The authenticator changed after confirmation. Onboarding must be restarted.',
  INVITATION_FAILED: 'The invitation could not be sent.',
  ROLE_DISABLED: 'This role cannot be assigned.',
  LAST_ADMIN_PROTECTED:
    'This would leave too few administrators. Add or restore another administrator first, or use the emergency option for a suspected compromise.',
  RATE_LIMITED: 'Too many attempts. Try again later.',
  NOTE_REQUIRED: 'Write the consultation note before finalising.',
  GUARDIAN_REQUIRED: 'A guardian name and phone are required for a child.',
  DUPLICATE_PATIENT: 'A matching patient already exists. Review the matches before registering.',
  DUPLICATE_VISIT: 'This patient already has an active visit with this doctor today.',
  DOCTOR_UNAVAILABLE: 'This doctor is not available now.',
  CAPACITY_REACHED: 'The daily limit for this doctor has been reached.',
  WALKIN_UNAVAILABLE: 'Walk-in visits are not available for this doctor or branch.',
  PAID_TRANSFER:
    'A visit with a payment cannot be moved. Cancel it through billing and refunds, then book again.',
  PAID_CANCEL: 'A visit with a payment cannot be cancelled here. Use billing and refunds.',
  HAS_BOOKINGS: 'Booked visits are affected. Resolve them first.',
  VERSION_CONFLICT: 'This was changed elsewhere. Reload it first.',
  NOT_PAYABLE: 'This invoice cannot take a payment now.',
  OVERPAYMENT: 'The amount is more than the balance due.',
  REFERENCE_REQUIRED: 'Enter the payment reference for this method.',
  DAY_CLOSED: 'Cash for this day has been closed. Other methods are still available.',
  APPROVAL_REQUIRED: 'This discount is above the limit and needs an approver.',
  SELF_APPROVAL: 'A different person must approve this.',
  REFUND_EXCEEDS_COLLECTED: 'A refund cannot be more than what was collected.',
  REFUND_IN_PROGRESS: 'A refund for this payment is already open.',
  NOT_REFUNDABLE: 'This payment cannot be refunded.',
  REFUND_REVIEW: 'This refund needs manual review before it can be retried.',
  NOT_TRANSFERABLE: 'This visit cannot be transferred. Use the ordinary transfer for unpaid visits.',
  QUOTE_CHANGED: 'The amounts changed. Review the new quote.',
  ALREADY_CLOSED: 'This day has already been closed.',
  EXPLANATION_REQUIRED: 'Explain the difference between expected and counted cash.',
  REQUEST_LIMIT: 'There are already several open requests. Wait for a reply first.',
  LEGAL_HOLD: 'A legal hold applies. The response must say so.',
  CONFIRMATION_REQUIRED: 'This send may already have reached the patient. Confirm to send again.',
  SCANNER_UNAVAILABLE: 'Document upload is off until an approved private scanner is configured.',
};
function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : '';
  if (msg.startsWith('WEBSITE_VALIDATION: ')) return out({ error: msg.slice(20, 900) }, 400);
  return out(
    {
      error:
        e instanceof z.ZodError
          ? 'Check submitted details.'
          : errs[msg] || 'The operation could not be completed. Contact reception if it persists.',
      // Stable machine-readable code so the UI can prompt for a fresh authenticator code.
      ...([
        'STEP_UP_REQUIRED',
        'LAST_ADMIN_PROTECTED',
        'SCANNER_UNAVAILABLE',
        'CONFIRMATION_REQUIRED',
        'APPROVAL_REQUIRED',
      ].includes(msg)
        ? { code: msg }
        : {}),
    },
    e instanceof z.ZodError
      ? 400
      : msg === 'AUTH_REQUIRED' || msg === 'STEP_UP_REQUIRED'
        ? 401
        : msg === 'FORBIDDEN'
          ? 403
          : msg === 'RATE_LIMITED'
            ? 429
            : msg === 'CONFIGURATION_REQUIRED' || msg === 'SCANNER_UNAVAILABLE'
              ? 503
              : errs[msg]
                ? 409
                : 500,
  );
}
function origin(req: NextRequest) {
  if (req.headers.get('origin') !== new URL(env('NEXT_PUBLIC_PORTAL_URL')).origin)
    throw new Error('FORBIDDEN');
}
export async function GET(req: NextRequest, { params }: { params: Promise<{ action: string[] }> }) {
  const denial: DenialContext = { requestId: randomUUID(), surface: 'v2' };
  try {
    if (demoEnabled) return out({ error: 'Live API disabled in preview' }, 503);
    const path = (await params).action.join('/'),
      q = req.nextUrl.searchParams,
      c = await sessionClient(denial.requestId);
    denial.path = path;
    denial.actor = (await currentUser(c)).id;
    if (path === 'patient/notifications')
      return out(
        await rpc(c, 'hms_product_patient_notifications', {
          p_slug: scope().p_slug,
          p_before: q.has('before') ? z.iso.datetime().parse(q.get('before')) : null,
        }),
      );
    if (path === 'patient/letters')
      return out(await rpc(c, 'hms_product_letters', { p_appointment: null, p_slug: scope().p_slug }));
    if (path === 'clinical/letters')
      return out(
        await rpc(c, 'hms_product_letters', { p_appointment: id.parse(q.get('appointment')), p_slug: null }),
      );
    const mineGet = await p3PatientGet(c, path, q);
    if (mineGet !== undefined) return out(mineGet);
    if (path === 'patient/records')
      return out(await rpc(c, 'hms_v3_patient_records', { p_slug: scope().p_slug }));
    if (path === 'patient/preferences')
      return out(await rpc(c, 'hms_v3_preferences', { p_slug: scope().p_slug }));
    if (path === 'move-slots')
      return out(
        await rpc(c, 'hms_v3_move_slots', { p_id: id.parse(q.get('id')), p_day: day.parse(q.get('date')) }),
      );
    if (path === 'invoice') return out(await rpc(c, 'hms_v3_invoice', { p_id: id.parse(q.get('id')) }));
    if (path === 'documents')
      return out(
        await rpc(c, 'hms_v3_documents', {
          p_appointment: q.has('appointment') ? id.parse(q.get('appointment')) : null,
          p_slug: scope().p_slug,
        }),
      );
    if (path === 'documents/download') {
      const documentId=id.parse(q.get('id'));
      await rpc<string>(c, 'hms_v3_document_access', { p_id: documentId });
      return out({ url: `/api/v2/documents/file/${documentId}` });
    }
    const ctx = await staffContext(c),
      args = { p_org: ctx.organizationId, p_branch: ctx.branchId };
    if (path === 'care') return out(await rpc(c, 'hms_v3_care', { p_id: id.parse(q.get('id')) }));
    if (path === 'consult')
      return out(await rpc(c, 'hms_v5_consult_context', { p_id: id.parse(q.get('id')) }));
    if (path === 'queue')
      return out(await rpc(c, 'hms_v3_queue', { ...args, p_day: day.parse(q.get('date')) }));
    if (path === 'leaves') return out(await rpc(c, 'hms_v3_leaves', args));
    if (path === 'reports')
      return out(
        await rpc(c, 'hms_v3_reports', {
          ...args,
          p_from: day.parse(q.get('from')),
          p_to: day.parse(q.get('to')),
        }),
      );
    if (path === 'team') return out(await rpc(c, 'hms_v3_team', args));
    if (path === 'team/onboarding') return out(await rpc(c, 'hms_v5_onboarding_list', args));
    if (path === 'inquiries') return out(await rpc(c, 'hms_v3_inquiries', args));
    if (path === 'notifications') return out(await rpc(c, 'hms_v3_notification_status', args));
    const opd = await opdGet(c, path, q, args);
    if (opd !== undefined) return out(opd);
    const product = await productGet(c, path, args);
    if (product !== undefined) return out(product);
    const p3 = await p3Get(c, path, q, args);
    if (p3 !== undefined) return out(p3);
    if (path === 'documents/status')
      return out({ uploadsEnabled: !!process.env.HMS_PRIVATE_SCANNER_URL?.startsWith('https://') });
    return out({ error: 'Not found' }, 404);
  } catch (e) {
    await recordDenial(e, denial);
    return fail(e);
  }
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string[] }> }) {
  const denial: DenialContext = { requestId: randomUUID(), surface: 'v2' };
  try {
    if (demoEnabled) return out({ error: 'Live API disabled in preview' }, 503);
    origin(req);
    const path = (await params).action.join('/'),
      c = await sessionClient(denial.requestId);
    denial.path = path;
    if (path === 'auth/recover') {
      const b = z
        .object({ email: z.string().email().max(254), captchaToken: z.string().min(1).max(4096) })
        .parse(await req.json().catch(() => null));
      await c.auth.resetPasswordForEmail(b.email, {
        redirectTo: env('NEXT_PUBLIC_PORTAL_URL') + '/auth/callback?next=/reset-password',
        captchaToken: b.captchaToken,
      });
      return out({ accepted: true });
    }
    const user = await currentUser(c);
    denial.actor = user.id;
    if (path === 'documents/upload') {
      const size = Number(req.headers.get('content-length'));
      if (!size || size > 4.3 * 1024 * 1024) return out({ error: 'File too large' }, 413);
      const form = await req.formData(),
        appointment = id.parse(form.get('appointment')),
        category = z
          .enum([
            'previous_report',
            'external_prescription',
            'diagnostic_report',
            'discharge_summary',
            'referral',
            'other',
          ])
          .parse(form.get('category')),
        source = z
          .string()
          .trim()
          .max(120)
          .optional()
          .parse(form.get('source') || undefined),
        documentDate = z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .parse(form.get('documentDate') || undefined),
        file = form.get('file');
      if (!(file instanceof File) || file.size < 1 || file.size > 4 * 1024 * 1024)
        throw new Error('INVALID_REQUEST');
      // The grant is bound to THIS session, this appointment and this permission; the service call below consumes it once.
      const access = await rpc<{
        grant: string;
        org: string;
        branch: string;
        patient: string;
        appointment: string;
      }>(c, 'hms_v5_document_grant', { p_appointment: appointment });
      const bytes = new Uint8Array(await file.arrayBuffer());
      const magic =
        (file.type === 'application/pdf' && Buffer.from(bytes.subarray(0, 5)).toString() === '%PDF-') ||
        (file.type === 'image/png' &&
          Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
        (file.type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
      if (!magic) throw new Error('INVALID_REQUEST');
      // No scanning service = no upload. Uploads stay off until an approved PRIVATE scanner is configured: there is no
      // bypass and no public scanning service. The scanner must return clean:true.
      if (
        !process.env.HMS_PRIVATE_SCANNER_URL?.startsWith('https://') ||
        !process.env.HMS_PRIVATE_SCANNER_TOKEN
      )
        throw new Error('SCANNER_UNAVAILABLE');
      const scanner = new URL(env('HMS_PRIVATE_SCANNER_URL'));
      if (scanner.protocol !== 'https:') throw new Error('SCANNER_UNAVAILABLE');
      let scan: Response;
      try {
        scan = await fetch(scanner, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + env('HMS_PRIVATE_SCANNER_TOKEN'),
            'Content-Type': 'application/octet-stream',
          },
          body: bytes,
          signal: AbortSignal.timeout(20000),
        });
      } catch {
        // A scanner that cannot be reached is an outage, never a pass.
        throw new Error('SCANNER_UNAVAILABLE');
      }
      if (scan.status >= 500) throw new Error('SCANNER_UNAVAILABLE');
      if (!scan.ok || (await scan.json().catch(() => ({}))).clean !== true)
        return out({ error: 'File did not pass security scanning.', code: 'SCAN_REJECTED' }, 422);
      const storagePath = `${access.org}/${access.patient}/${crypto.randomUUID()}`,
        service = serviceClient(),
        bucket = service.storage.from('hms-private-documents');
      const upload = await bucket.upload(storagePath, bytes, {
        contentType: file.type,
        upsert: false,
        cacheControl: '0',
      });
      if (upload.error) throw new Error('UPLOAD_FAILED');
      try {
        return out({
          id: await rpc(service, 'hms_v6_document_add', {
            p_grant: access.grant,
            p_path: storagePath,
            p_mime: file.type,
            p_bytes: file.size,
            p_name: file.name.slice(0, 180),
            p_category: category,
            p_source: source || null,
            p_date: documentDate ?? null,
          }),
        });
      } catch (e) {
        await bucket.remove([storagePath]);
        throw e;
      }
    }
    const raw = await req.text();
    if (raw.length > 100000) throw new Error('INVALID_REQUEST');
    let b;
    try {
      b = JSON.parse(raw);
    } catch {
      throw new Error('INVALID_REQUEST');
    }
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error('INVALID_REQUEST');
    if (path === 'auth/password') {
      const password = z.string().min(12).max(200).parse(b.password);
      const { error } = await c.auth.updateUser({ password });
      if (error) throw new Error('INVALID_REQUEST');
      await c.auth.signOut({ scope: 'global' });
      return out({ updated: true });
    }
    if (path === 'reschedule') {
      const x = z.object({ id, slotId: id }).parse(b);
      return out(await rpc(c, 'hms_v3_reschedule', { p_id: x.id, p_slot: x.slotId }));
    }
    if (path === 'patient/preferences') {
      const x = z.object({ channel: z.enum(['email', 'sms', 'whatsapp']), enabled: z.boolean() }).parse(b);
      return out(
        await rpc(c, 'hms_v3_preferences', {
          p_slug: scope().p_slug,
          p_channel: x.channel,
          p_enabled: x.enabled,
        }),
      );
    }
    if (path === 'patient/notifications/read') {
      const x = z.object({ id }).parse(b);
      return out(await rpc(c, 'hms_product_notification_read', { p_slug: scope().p_slug, p_id: x.id }));
    }
    if (path.startsWith('patient/')) {
      const mine = await patientPost(c, path, b);
      if (mine !== undefined) return out(mine);
      const mine3 = await p3PatientPost(c, path, b);
      if (mine3 !== undefined) return out(mine3);
    }
    const ctx = await staffContext(c),
      args = { p_org: ctx.organizationId, p_branch: ctx.branchId };
    const opd = await opdPost(c, path, b, args);
    if (opd !== undefined) return out(opd);
    const product = await productPost(c, path, b, args);
    if (product !== undefined) return out(product);
    const p3 = await p3Post(c, path, b, args);
    if (p3 !== undefined) return out(p3);
    if (path === 'inquiries') {
      const x = z.object({ id, state: z.enum(['contacted', 'closed']) }).parse(b);
      return out(await rpc(c, 'hms_v3_inquiries', { ...args, p_id: x.id, p_state: x.state }));
    }
    if (path === 'patient/edit') {
      const x = z
        .object({
          id,
          name: z.string().trim().min(2).max(100),
          birth: day.nullable(),
          gender: z.enum(['female', 'male', 'other', 'not_disclosed']).nullable(),
        })
        .parse(b);
      return out(
        await rpc(c, 'hms_v3_patient_edit', {
          ...args,
          p_id: x.id,
          p_name: x.name,
          p_birth: x.birth,
          p_gender: x.gender,
        }),
      );
    }
    if (path === 'care/record') {
      const x = z
        .object({
          id,
          kind: z.enum(['vitals', 'diagnosis', 'allergy', 'condition', 'history']),
          data: z.record(z.string(), z.union([z.string(), z.number()])),
        })
        .parse(b);
      return out(await rpc(c, 'hms_v3_record', { p_id: x.id, p_kind: x.kind, p_data: x.data }));
    }
    if (path === 'care/prescription') {
      const item = z.object({
        medicine: z.string().trim().min(1).max(180),
        dose: z.string().trim().min(1).max(100),
        frequency: z.string().trim().min(1).max(100),
        duration: z.string().trim().min(1).max(100),
        instructions: z.string().max(500),
      });
      const x = z
        .object({
          id,
          items: z.array(item).min(1).max(25),
          followUp: day.nullable(),
          release: z.boolean(),
          attest: z.literal(true),
        })
        .parse(b);
      return out(
        await rpc(c, 'hms_v3_issue_rx', {
          p_id: x.id,
          p_items: x.items,
          p_follow: x.followUp,
          p_release: x.release,
          p_attest: x.attest,
        }),
      );
    }
    // Clinical lifecycle (Phase 1C). Conflicts come back as data ({ok:false, conflict:true, currentVersion, currentNote}) so the
    // screen can keep the doctor's unsaved text and show the newer version beside it.
    if (path === 'consult/draft') {
      const x = z
        .object({ id, note: z.string().min(1).max(12000), baseVersion: z.number().int().min(0) })
        .parse(b);
      return out(
        await rpc(c, 'hms_v5_draft_save', { p_id: x.id, p_note: x.note, p_base_version: x.baseVersion }),
      );
    }
    if (path === 'consult/finalise') {
      const x = z.object({ id, baseVersion: z.number().int().min(0), attest: z.literal(true) }).parse(b);
      return out(
        await rpc(c, 'hms_v5_finalise', { p_id: x.id, p_base_version: x.baseVersion, p_attest: x.attest }),
      );
    }
    if (path === 'consult/amend') {
      const x = z
        .object({
          id,
          reason: z.string().trim().min(3).max(500),
          note: z.string().min(1).max(12000),
          baseVersion: z.number().int().min(0),
        })
        .parse(b);
      return out(
        await rpc(c, 'hms_v5_amend', {
          p_id: x.id,
          p_reason: x.reason,
          p_note: x.note,
          p_base_version: x.baseVersion,
        }),
      );
    }
    if (path === 'consult/allergy') {
      const x = z
        .object({
          id,
          status: z.enum(['known', 'none_known']),
          detail: z.string().trim().max(1000).optional(),
        })
        .parse(b);
      return out(
        await rpc(c, 'hms_v5_allergy_set', { p_id: x.id, p_status: x.status, p_detail: x.detail ?? null }),
      );
    }
    if (path === 'care/prescription/void') {
      const x = z.object({ rx: id, reason: z.string().trim().min(3).max(500) }).parse(b);
      return out(await rpc(c, 'hms_v5_rx_void', { p_rx: x.rx, p_reason: x.reason }));
    }
    if (path === 'care/prescription/supersede') {
      const item = z.object({
        medicine: z.string().trim().min(1).max(180),
        dose: z.string().trim().min(1).max(100),
        frequency: z.string().trim().min(1).max(100),
        duration: z.string().trim().min(1).max(100),
        instructions: z.string().max(500),
      });
      const x = z
        .object({
          rx: id,
          reason: z.string().trim().min(3).max(500),
          items: z.array(item).min(1).max(25),
          followUp: day.nullable(),
          release: z.boolean(),
          attest: z.literal(true),
        })
        .parse(b);
      return out(
        await rpc(c, 'hms_v5_rx_supersede', {
          p_rx: x.rx,
          p_reason: x.reason,
          p_items: x.items,
          p_follow: x.followUp,
          p_release: x.release,
          p_attest: x.attest,
        }),
      );
    }
    if (path === 'leaves') {
      const x = z.object({ doctorId: id, start: z.iso.datetime(), end: z.iso.datetime() }).parse(b);
      return out(
        await rpc(c, 'hms_v3_leave_add', { ...args, p_doctor: x.doctorId, p_start: x.start, p_end: x.end }),
      );
    }
    if (path === 'team/roles') {
      const x = z.object({ member: id, roles: z.array(role).max(6) }).parse(b);
      return out(await rpc(c, 'hms_v3_roles', { ...args, p_member: x.member, p_roles: x.roles }));
    }
    if (path === 'team/invite') {
      const x = z
        .object({
          name: z.string().trim().min(2).max(100),
          email: z.string().email().max(254),
          role: z.enum(['receptionist', 'billing', 'content_manager']),
        })
        .parse(b);
      // Authorization from the caller's own session (permission, approved factor, recent TOTP) BEFORE any Auth user exists.
      const grant = await rpc<string>(c, 'hms_v5_invite_grant', args);
      const service = serviceClient(),
        result = await service.auth.admin.inviteUserByEmail(x.email, {
          redirectTo: env('NEXT_PUBLIC_PORTAL_URL') + '/auth/callback?next=/reset-password',
        });
      if (result.error || !result.data.user) throw new Error('INVITATION_FAILED');
      // The database re-checks the acting administrator. The membership stays inactive and role-less until approval.
      return out({
        id: await rpc(service, 'hms_v5_invite_staff', {
          p_grant: grant,
          p_user: result.data.user.id,
          p_name: x.name,
          p_role: x.role,
          p_correlation: randomUUID(),
        }),
      });
    }
    if (path === 'team/onboarding/verify') {
      const x = z
        .object({
          id,
          method: z.enum(['in_person', 'second_channel']),
          note: z.string().trim().min(3).max(200),
        })
        .parse(b);
      // The one-time code is returned once, to the verifier, who gives it to the invitee in person.
      return out(
        await rpc(c, 'hms_v5_onboarding_verify_identity', {
          p_id: x.id,
          p_method: x.method,
          p_note: x.note,
          p_correlation: randomUUID(),
        }),
      );
    }
    if (path === 'team/onboarding/approve') {
      const x = z.object({ id }).parse(b);
      await rpc(c, 'hms_v5_onboarding_approve', { p_id: x.id, p_correlation: randomUUID() });
      return out({ ok: true });
    }
    if (path === 'team/deactivate') {
      const x = z
        .object({ member: id, reason: z.string().trim().min(3).max(200), emergency: z.boolean().optional() })
        .parse(b);
      const done = await rpc<{ userId: string; authBanAdvised: boolean }>(c, 'hms_v5_staff_deactivate', {
        ...args,
        p_membership: x.member,
        p_reason: x.reason,
        p_correlation: randomUUID(),
        p_emergency: x.emergency === true,
      });
      // Database access is already denied (membership inactive, all sessions deleted). The Auth account is banned ONLY when
      // the database says this identity has no other active membership and no patient identity, so a person who is also a
      // patient, or who works in another organisation, keeps that access.
      if (!done.authBanAdvised) return out({ ok: true, authRevoked: false, authBanSkipped: true });
      const ban = await serviceClient().auth.admin.updateUserById(done.userId, { ban_duration: '876000h' });
      return out({ ok: true, authRevoked: !ban.error });
    }
    if (path === 'team/reonboard') {
      const x = z
        .object({ member: id, reason: z.string().trim().min(3).max(200), emergency: z.boolean().optional() })
        .parse(b);
      const done = await rpc<{ userId: string }>(c, 'hms_v5_staff_reonboard', {
        ...args,
        p_membership: x.member,
        p_reason: x.reason,
        p_correlation: randomUUID(),
        p_emergency: x.emergency === true,
      });
      // Factors and sessions are already wiped in the database. Lift any ban and send Auth's own recovery e-mail so a
      // fresh password is set; the full verify, confirm and approve sequence must then be completed again.
      const service = serviceClient();
      await service.auth.admin.updateUserById(done.userId, { ban_duration: 'none' });
      const target = await service.auth.admin.getUserById(done.userId);
      if (target.data.user?.email)
        await service.auth.resetPasswordForEmail(target.data.user.email, {
          redirectTo: env('NEXT_PUBLIC_PORTAL_URL') + '/auth/callback?next=/reset-password',
        });
      return out({ ok: true });
    }
    return out({ error: 'Not found' }, 404);
  } catch (e) {
    await recordDenial(e, denial);
    return fail(e);
  }
}
