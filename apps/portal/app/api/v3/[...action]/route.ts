import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  currentUser,
  sessionClient,
  serviceClient,
  staffContext,
  rpc,
  scope,
  env,
} from '../../../../lib/server/supabase';
import { tryPolicyRefund } from '../../../../lib/server/policy-refunds';
import { recordDenial, type DenialContext } from '../../../../lib/server/denials';
import { scanIsClean } from '../../../../lib/server/scanner';
import { b2State, b2Put, b2Delete } from '../../../../lib/server/document-store';
import { scanPagesToPdf } from '../../../../lib/server/scan-prescription';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const id = z.string().uuid(),
  mrn = z.string().trim().min(3).max(40),
  money = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const out = (value: unknown, status = 200) =>
  NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
const errors: Record<string, [number, string]> = {
  AUTH_REQUIRED: [401, 'Verify your mobile or sign in.'],
  FORBIDDEN: [403, 'Access denied.'],
  INVALID_REQUEST: [400, 'Check submitted details.'],
  POLICY_CHANGED: [409, 'Cancellation policy changed. Reload and review it.'],
  QUOTE_CHANGED: [409, 'The booking or refund quote changed. Review the current amount.'],
  NOT_CANCELLABLE: [409, 'This booking needs reception review before cancellation.'],
  INVALID_STATUS: [409, 'This operation is not available for the current visit.'],
  CONFIGURATION_REQUIRED: [503, 'Service is not configured.'],
  SCAN_FAILED: [422, 'File did not pass security scanning.'],
  SCAN_TOO_LARGE: [413, 'The scan is too large. Retake it with fewer pages or less background.'],
  SCANNER_UNAVAILABLE: [503, 'Document upload is off until an approved private scanner is configured.'],
  STORAGE_UNAVAILABLE: [503, 'Document storage is unavailable. Try again shortly.'],
  STEP_UP_REQUIRED: [
    401,
    'Your last authenticator check is too old. Sign out, sign in again with your authenticator code, then retry.',
  ],
};
function fail(e: unknown) {
  if (e instanceof z.ZodError)
    return out({ error: 'Check submitted details.', code: 'INVALID_REQUEST' }, 400);
  const key = e instanceof Error ? e.message : '';
  const v = errors[key] || [500, 'Operation unavailable. Contact reception.'];
  return out({ error: v[1], code: errors[key] ? key : 'UNAVAILABLE' }, v[0]);
}
function checkOrigin(req: NextRequest) {
  if (req.headers.get('origin') !== new URL(env('NEXT_PUBLIC_PORTAL_URL')).origin)
    throw new Error('FORBIDDEN');
}
export async function GET(req: NextRequest, { params }: { params: Promise<{ action: string[] }> }) {
  const denial: DenialContext = { requestId: randomUUID(), surface: 'v3' };
  try {
    const path = (await params).action.join('/'),
      c = await sessionClient(denial.requestId),
      q = req.nextUrl.searchParams;
    denial.path = path;
    if (path === 'policy') return out(await rpc(c, 'hms_v4_policy', scope()));
    denial.actor = (await currentUser(c)).id;
    if (path === 'cancel/quote')
      return out({
        ...(await rpc<Record<string, unknown>>(c, 'hms_v4_cancel_quote', { p_id: id.parse(q.get('id')) })),
        // An estimate that the hospital configures, never a promise about when the provider settles.
        refundInfo: await rpc(c, 'hms_v6_refund_info', scope()),
      });
    return out({ error: 'Not found' }, 404);
  } catch (e) {
    await recordDenial(e, denial);
    return fail(e);
  }
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string[] }> }) {
  const denial: DenialContext = { requestId: randomUUID(), surface: 'v3' };
  try {
    checkOrigin(req);
    const path = (await params).action.join('/'),
      c = await sessionClient(denial.requestId),
      user = await currentUser(c);
    denial.path = path;
    denial.actor = user.id;
    if (path === 'prescription/paper') {
      const size = Number(req.headers.get('content-length'));
      if (!size || size > 4.3 * 1024 * 1024) return out({ error: 'File too large' }, 413);
      const form = await req.formData(),
        appointment = id.parse(form.get('appointment')),
        pages = form.getAll('pages');
      const grant = () =>
        rpc<{ grant: string; org: string; patient: string }>(c, 'hms_v5_paper_grant', {
          p_appointment: appointment,
        });
      // Camera pages are combined into one PDF. Authorisation comes first so that nobody without the permission can
      // make the server decode images; from here the PDF takes the same scan, storage and review path as any upload.
      let access: Awaited<ReturnType<typeof grant>> | undefined, file: FormDataEntryValue | null;
      if (pages.length) {
        if (form.has('file') || !pages.every((p): p is File => p instanceof File))
          throw new Error('INVALID_REQUEST');
        access = await grant();
        file = new File([await scanPagesToPdf(pages as File[])], 'prescription-scan.pdf', {
          type: 'application/pdf',
        });
      } else file = form.get('file');
      if (!(file instanceof File) || file.size < 1 || file.size > 4 * 1024 * 1024)
        throw new Error('INVALID_REQUEST');
      access ??= await grant();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const valid =
        (file.type === 'application/pdf' && Buffer.from(bytes.subarray(0, 5)).toString() === '%PDF-') ||
        (file.type === 'image/png' &&
          Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
        (file.type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255);
      if (!valid) throw new Error('INVALID_REQUEST');
      if (!(await scanIsClean(bytes))) throw new Error('SCAN_FAILED');
      // Where the scan lives is marked in its path: `b2-` means Backblaze B2, anything else the Supabase bucket. With B2
      // keys set, a failed or misconfigured B2 refuses the upload; it never falls back to the other store.
      const store = b2State();
      if (store === 'misconfigured') throw new Error('STORAGE_UNAVAILABLE');
      const storagePath = `${access.org}/${access.patient}/${store === 'on' ? 'b2-' : ''}${crypto.randomUUID()}`,
        service = serviceClient(),
        bucket = service.storage.from('hms-private-documents');
      if (store === 'on') await b2Put(storagePath, bytes, file.type);
      else {
        const upload = await bucket.upload(storagePath, bytes, {
          contentType: file.type,
          upsert: false,
          cacheControl: '0',
        });
        if (upload.error) throw new Error('UPLOAD_FAILED');
      }
      try {
        return out({
          id: await rpc(service, 'hms_v5_paper_add', {
            p_grant: access.grant,
            p_path: storagePath,
            p_mime: file.type,
            p_bytes: file.size,
            p_name: file.name.slice(0, 180),
          }),
        });
      } catch (e) {
        if (store === 'on') await b2Delete(storagePath).catch(() => undefined);
        else await bucket.remove([storagePath]);
        throw e;
      }
    }
    const raw = await req.text();
    if (raw.length > 10000) throw new Error('INVALID_REQUEST');
    let b: unknown;
    try {
      b = JSON.parse(raw);
    } catch {
      throw new Error('INVALID_REQUEST');
    }
    if (path === 'booking/find') {
      const x = z
        .object({ reference: z.string().trim().min(4).max(40), identity: z.string().trim().min(2).max(100) })
        .parse(b);
      return out(
        await rpc(c, 'hms_v4_find_booking', { ...scope(), p_reference: x.reference, p_identity: x.identity }),
      );
    }
    if (path === 'cancel/confirm') {
      const x = z
        .object({
          id,
          paidPaise: money,
          deductionPaise: money,
          refundPaise: money,
          policyVersion: z.number().int().min(0),
          slotId: id,
        })
        .parse(b);
      const result = await rpc<{ refundId: string | null }>(c, 'hms_v4_cancel', {
        p_id: x.id,
        p_paid: x.paidPaise,
        p_deduction: x.deductionPaise,
        p_refund: x.refundPaise,
        p_policy: x.policyVersion,
        p_slot: x.slotId,
      });
      // Cancellation is already committed. Provider failures do not undo it or trigger blind retries.
      if (result.refundId) {
        try {
          await tryPolicyRefund(result.refundId);
        } catch {
          /* Pending/processing remains visible for review. */
        }
      }
      return out({
        ...(await rpc<Record<string, unknown>>(c, 'hms_v4_cancel_quote', { p_id: x.id })),
        refundInfo: await rpc(c, 'hms_v6_refund_info', scope()),
      });
    }
    const ctx = await staffContext(c),
      args = { p_org: ctx.organizationId, p_branch: ctx.branchId };
    if (path === 'timeline') {
      const x = z.object({ mrn, offset: z.number().int().min(0).max(100000) }).parse(b);
      return out(await rpc(c, 'hms_v4_patient_timeline', { ...args, p_mrn: x.mrn, p_offset: x.offset }));
    }
    if (path === 'prescription-register') {
      const x = z.object({ mrn }).parse(b);
      return out(await rpc(c, 'hms_v4_rx_register', { ...args, p_mrn: x.mrn }));
    }
    if (path === 'policy') {
      const x = z
        .object({
          feePaise: money.max(10000000),
          freeHours: z.number().int().min(0).max(720),
          version: z.number().int().min(1),
        })
        .parse(b);
      return out(
        await rpc(c, 'hms_v4_policy_set', {
          ...args,
          p_fee: x.feePaise,
          p_hours: x.freeHours,
          p_expected: x.version,
        }),
      );
    }
    if (path === 'prescription/handover') {
      const x = z.object({ id, method: z.enum(['printed', 'patient_portal', 'paper_copy']) }).parse(b);
      return out(await rpc(c, 'hms_v4_rx_handover', { p_id: x.id, p_method: x.method }));
    }
    if (path === 'prescription/verify') {
      const x = z.object({ id }).parse(b);
      return out(await rpc(c, 'hms_v4_paper_verify', { p_id: x.id }));
    }
    return out({ error: 'Not found' }, 404);
  } catch (e) {
    await recordDenial(e, denial);
    return fail(e);
  }
}
