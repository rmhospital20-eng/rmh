import { z } from 'zod';
import { rpc, scope, type sessionClient } from './supabase';
import { paymentConfig, sendRefund } from './razorpay';
import { privacyNoticeVersion } from './notice';

// Phase 3 routes (billing, refunds, reconciliation, cash closing, paid transfers, documents, privacy, notifications, reports,
// waiting-room display). Every call goes to a database function that performs its own authorisation; nothing here decides who
// may do what. Money is always integer paise and always comes from the database.
type Client = Awaited<ReturnType<typeof sessionClient>>;
type Args = { p_org: string; p_branch: string };
const id = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().trim().max(max);
const paise = z.number().int().min(1).max(100000000);
const method = z.enum(['cash', 'upi_offline', 'card_offline', 'bank_transfer', 'other_offline']);
const range = (q: URLSearchParams) => ({ p_from: day.parse(q.get('from')), p_to: day.parse(q.get('to')) });

/** Staff GET routes. Returns undefined when the path is not one of ours. */
export async function p3Get(
  c: Client,
  path: string,
  q: URLSearchParams,
  args: Args,
): Promise<unknown | undefined> {
  switch (path) {
    case 'billing/dashboard':
      return rpc(c, 'hms_v6_dashboard', { ...args, p_date: q.has('date') ? day.parse(q.get('date')) : null });
    case 'billing/find':
      return rpc(c, 'hms_v6_find', { ...args, p_q: z.string().trim().min(2).max(100).parse(q.get('q')) });
    case 'billing/outstanding':
      return rpc(c, 'hms_v6_outstanding', args);
    case 'billing/register':
      return rpc(c, 'hms_v6_register', {
        ...args,
        p_kind: z.enum(['invoice', 'receipt', 'credit_note', 'payment']).parse(q.get('kind')),
        ...range(q),
      });
    case 'billing/invoice':
      return rpc(c, 'hms_v6_invoice_detail', { ...args, p_appointment: id.parse(q.get('appointment')) });
    case 'billing/refunds':
      return rpc(c, 'hms_v6_refunds', args);
    case 'billing/issues':
      return rpc(c, 'hms_v6_issues', args);
    case 'billing/reversals':
      return rpc(c, 'hms_v6_reversals', args);
    case 'billing/transfers':
      return rpc(c, 'hms_v6_transfers', args);
    case 'billing/transfer/quote':
      return rpc(c, 'hms_v6_transfer_quote', {
        ...args,
        p_appointment: id.parse(q.get('appointment')),
        p_target: id.parse(q.get('target')),
      });
    case 'billing/cash':
      return rpc(c, 'hms_v6_cash_preview', {
        ...args,
        p_date: q.has('date') ? day.parse(q.get('date')) : null,
      });
    case 'billing/cash/history':
      return rpc(c, 'hms_v6_cash_history', args);
    case 'billing/finance':
      return rpc(c, 'hms_v6_finance_get', args);
    case 'billing/refund-timing':
      return rpc(c, 'hms_v8_refund_timing', args);
    case 'billing/statement':
      return rpc(c, 'hms_v6_statement', { ...args, p_patient: id.parse(q.get('patient')), ...range(q) });
    case 'documents/list':
      return rpc(c, 'hms_v6_documents', { p_appointment: id.parse(q.get('appointment')) });
    case 'privacy/requests':
      return rpc(c, 'hms_v6_requests', args);
    case 'privacy/retention':
      return rpc(c, 'hms_v6_retention', args);
    case 'privacy/export':
      return rpc(c, 'hms_v6_request_export', { ...args, p_id: id.parse(q.get('id')) });
    case 'notifications/templates':
      return rpc(c, 'hms_v6_templates', args);
    case 'notifications/history':
      return rpc(c, 'hms_v6_notification_history', {
        ...args,
        p_state: q.has('state')
          ? z.enum(['queued', 'processing', 'sent', 'failed', 'dead_letter']).parse(q.get('state'))
          : null,
      });
    case 'notifications/summary':
      return rpc(c, 'hms_v6_notification_summary', { ...args, ...range(q) });
    case 'reports/opd':
      return rpc(c, 'hms_v6_report_opd', { ...args, ...range(q) });
    case 'reports/finance':
      return rpc(c, 'hms_v6_report_finance', { ...args, ...range(q) });
    case 'reports/admin':
      return rpc(c, 'hms_v6_report_admin', { ...args, ...range(q) });
    case 'display':
      return rpc(c, 'hms_v6_waiting_display', args);
    case 'schedule/rooms':
      return rpc(c, 'hms_v6_rooms', args);
    case 'schedule/policy':
      return rpc(c, 'hms_v6_policy_get', args);
    default:
      return undefined;
  }
}

const request = id.optional();
/** Staff POST routes. Returns undefined when the path is not one of ours. */
export async function p3Post(c: Client, path: string, b: unknown, args: Args): Promise<unknown | undefined> {
  switch (path) {
    case 'billing/collect': {
      const x = z
        .object({
          appointmentId: id,
          amountPaise: paise,
          method,
          label: text(40).optional(),
          reference: text(60).optional(),
          requestId: request,
        })
        .parse(b);
      return rpc(c, 'hms_v6_collect', {
        ...args,
        p_appointment: x.appointmentId,
        p_amount: x.amountPaise,
        p_method: x.method,
        p_label: x.label || null,
        p_reference: x.reference || null,
        p_request: x.requestId ?? crypto.randomUUID(),
      });
    }
    case 'billing/adjust': {
      const x = z
        .object({
          appointmentId: id,
          kind: z.enum(['service_charge', 'discount']),
          serviceId: id.optional(),
          quantity: z.number().int().min(1).max(100).optional(),
          amountPaise: paise.optional(),
          reason: text(200).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_adjust', {
        ...args,
        p_appointment: x.appointmentId,
        p_kind: x.kind,
        p_service: x.serviceId ?? null,
        p_quantity: x.quantity ?? 1,
        p_amount: x.amountPaise ?? null,
        p_reason: x.reason || null,
      });
    }
    case 'billing/credit-note': {
      const x = z.object({ appointmentId: id, amountPaise: paise, reason: text(200).min(3) }).parse(b);
      return rpc(c, 'hms_v6_credit_note', {
        ...args,
        p_appointment: x.appointmentId,
        p_amount: x.amountPaise,
        p_reason: x.reason,
      });
    }
    case 'billing/reversal/request': {
      const x = z.object({ paymentId: id, reason: text(300).min(3) }).parse(b);
      return rpc(c, 'hms_v6_reversal_request', { ...args, p_payment: x.paymentId, p_reason: x.reason });
    }
    case 'billing/reversal/decide': {
      const x = z.object({ id, approve: z.boolean(), note: text(300).optional() }).parse(b);
      return rpc(c, 'hms_v6_reversal_decide', {
        ...args,
        p_id: x.id,
        p_approve: x.approve,
        p_note: x.note || null,
      });
    }
    case 'billing/refund/request': {
      const x = z
        .object({
          paymentId: id,
          amountPaise: paise,
          kind: z.enum([
            'cancellation',
            'full',
            'partial',
            'duplicate_payment',
            'transfer_difference',
            'other',
          ]),
          note: text(300).min(3),
          requestId: request,
        })
        .parse(b);
      return rpc(c, 'hms_v6_refund_request', {
        ...args,
        p_payment: x.paymentId,
        p_amount: x.amountPaise,
        p_kind: x.kind,
        p_note: x.note,
        p_request: x.requestId ?? crypto.randomUUID(),
      });
    }
    case 'billing/refund/decide': {
      const x = z.object({ id, approve: z.boolean(), note: text(300).optional() }).parse(b);
      return rpc(c, 'hms_v6_refund_decide', {
        ...args,
        p_refund: x.id,
        p_approve: x.approve,
        p_note: x.note || null,
      });
    }
    case 'billing/refund/dispatch': {
      // The provider is only contacted when it is configured (real payments stay disabled until infrastructure setup).
      const x = z.object({ id }).parse(b);
      let ready = true;
      try {
        paymentConfig();
      } catch {
        ready = false;
      }
      const d = await rpc<{
        mode: 'provider' | 'manual';
        refundId: string;
        paymentId: string;
        amount: number;
        receipt: string;
        providerRefundId?: string | null;
      }>(c, 'hms_v6_refund_dispatch', { ...args, p_refund: x.id, p_provider_ready: ready });
      if (d.mode === 'manual') return { mode: 'manual', refundId: d.refundId };
      const r = await sendRefund({
        refundId: d.refundId,
        paymentId: d.paymentId,
        amount: d.amount,
        receipt: d.receipt,
        providerRefundId: d.providerRefundId,
      });
      return { mode: 'provider', refundId: d.refundId, status: r.status };
    }
    case 'billing/refund/complete': {
      const x = z.object({ id, method, reference: text(60).optional() }).parse(b);
      return rpc(c, 'hms_v6_refund_complete_manual', {
        ...args,
        p_refund: x.id,
        p_method: x.method,
        p_reference: x.reference || null,
      });
    }
    case 'billing/refund/fail': {
      const x = z.object({ id, note: text(300).min(3) }).parse(b);
      return rpc(c, 'hms_v6_refund_fail', { ...args, p_refund: x.id, p_note: x.note });
    }
    case 'billing/issue/refund': {
      const x = z.object({ id, requestId: request }).parse(b);
      return rpc(c, 'hms_v6_issue_refund', {
        ...args,
        p_issue: x.id,
        p_request: x.requestId ?? crypto.randomUUID(),
      });
    }
    case 'billing/issue/resolve': {
      const x = z.object({ id, resolution: text(300).min(3), dismiss: z.boolean() }).parse(b);
      return rpc(c, 'hms_v6_issue_resolve', {
        ...args,
        p_issue: x.id,
        p_resolution: x.resolution,
        p_dismiss: x.dismiss,
      });
    }
    case 'billing/cash/close': {
      const x = z
        .object({
          date: day,
          countedPaise: z.number().int().min(0).max(1000000000),
          openingPaise: z.number().int().min(0).max(1000000000).nullable().optional(),
          explanation: text(300).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_cash_close', {
        ...args,
        p_date: x.date,
        p_counted: x.countedPaise,
        p_opening: x.openingPaise ?? null,
        p_explanation: x.explanation || null,
      });
    }
    case 'billing/refund-timing': {
      const x = z
        .object({
          expected: z.iso.datetime({ offset: true }),
          policyId: id.nullable(),
          reference: text(300),
          confirm: z.boolean(),
        })
        .strict()
        .parse(b);
      return rpc(c, 'hms_v8_refund_timing_set', {
        ...args,
        p_expected: x.expected,
        p_policy: x.policyId,
        p_reference: x.reference,
        p_confirm: x.confirm,
      });
    }
    case 'billing/transfer/request': {
      const x = z.object({ appointmentId: id, targetDoctorId: id, reason: text(300).min(3) }).parse(b);
      return rpc(c, 'hms_v6_transfer_request', {
        ...args,
        p_appointment: x.appointmentId,
        p_target: x.targetDoctorId,
        p_reason: x.reason,
        p_notice: await privacyNoticeVersion(c),
      });
    }
    case 'billing/transfer/decide': {
      const x = z.object({ id, approve: z.boolean(), note: text(300).optional() }).parse(b);
      return rpc(c, 'hms_v6_transfer_decide', {
        ...args,
        p_id: x.id,
        p_approve: x.approve,
        p_note: x.note || null,
      });
    }
    case 'billing/finance/set': {
      const x = z
        .object({
          fyStartMonth: z.number().int().min(1).max(12).optional(),
          numberScope: z.enum(['organization', 'branch']).optional(),
          invoicePrefix: z
            .string()
            .regex(/^[A-Z]{2,6}$/)
            .optional(),
          receiptPrefix: z
            .string()
            .regex(/^[A-Z]{2,6}$/)
            .optional(),
          creditNotePrefix: z
            .string()
            .regex(/^[A-Z]{2,6}$/)
            .optional(),
          gstRegistered: z.boolean().optional(),
          gstin: text(20).optional(),
          taxNote: text(300).optional(),
          refundEtaMinDays: z.number().int().min(0).max(60).optional(),
          refundEtaMaxDays: z.number().int().min(0).max(60).optional(),
          discountApprovalPaise: z.number().int().min(0).max(100000000).optional(),
          offlineMethods: z.array(method).min(1).optional(),
          legalName: text(150).optional(),
          addressText: text(300).optional(),
          phone: text(30).optional(),
          email: text(120).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_finance_set', { ...args, p_args: x });
    }
    case 'billing/service/save': {
      const x = z
        .object({
          id: id.nullable(),
          code: z.string().regex(/^[A-Za-z0-9_-]{2,20}$/),
          name: text(100).min(2),
          pricePaise: z.number().int().min(0).max(100000000),
          active: z.boolean(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_service_save', {
        ...args,
        p_id: x.id,
        p_code: x.code,
        p_name: x.name,
        p_price: x.pricePaise,
        p_active: x.active,
      });
    }
    case 'documents/move': {
      const x = z
        .object({
          id,
          to: z.enum(['verified', 'released', 'rejected', 'withdrawn', 'archived']),
          reason: text(200).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_document_move', { p_id: x.id, p_to: x.to, p_reason: x.reason || null });
    }
    case 'privacy/notice/publish': {
      const x = z
        .object({
          version: text(50).min(1),
          title: text(150).min(3),
          bodyEn: z.string().trim().min(20).max(20000),
          bodyHi: z.string().trim().max(20000).optional(),
          effective: z.string().datetime().optional(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_notice_publish', {
        ...args,
        p_version: x.version,
        p_title: x.title,
        p_body_en: x.bodyEn,
        p_body_hi: x.bodyHi || null,
        p_effective: x.effective ?? null,
      });
    }
    case 'privacy/request/update': {
      const x = z
        .object({ id, status: z.enum(['in_review', 'completed', 'rejected']), note: text(1000).optional() })
        .parse(b);
      return rpc(c, 'hms_v6_request_update', {
        ...args,
        p_id: x.id,
        p_status: x.status,
        p_note: x.note || null,
      });
    }
    case 'privacy/retention/save': {
      const x = z
        .object({
          dataClass: z.enum([
            'clinical_records',
            'prescriptions',
            'documents',
            'financial_records',
            'audit_logs',
            'notifications',
            'consent_records',
            'privacy_requests',
          ]),
          years: z.number().int().min(1).max(100),
          action: z.enum(['review', 'archive', 'anonymise']),
          basis: text(300).min(3),
        })
        .parse(b);
      return rpc(c, 'hms_v6_retention_save', {
        ...args,
        p_class: x.dataClass,
        p_years: x.years,
        p_action: x.action,
        p_basis: x.basis,
      });
    }
    case 'privacy/retention/approve': {
      const x = z.object({ dataClass: z.string().min(3).max(40) }).parse(b);
      return rpc(c, 'hms_v6_retention_approve', { ...args, p_class: x.dataClass });
    }
    case 'privacy/hold/place': {
      const x = z
        .object({ mrn: text(40).min(3), reason: text(300).min(3), reference: text(80).optional() })
        .parse(b);
      return rpc(c, 'hms_v6_hold_place', {
        ...args,
        p_mrn: x.mrn,
        p_reason: x.reason,
        p_reference: x.reference || null,
      });
    }
    case 'privacy/hold/release': {
      const x = z.object({ id, note: text(300).min(3) }).parse(b);
      return rpc(c, 'hms_v6_hold_release', { ...args, p_id: x.id, p_note: x.note });
    }
    case 'notifications/template/save': {
      const x = z
        .object({
          key: z.string().min(3).max(40),
          language: z.enum(['en', 'hi']),
          subject: text(120).min(3),
          body: text(500).min(10),
          active: z.boolean(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_template_save', {
        ...args,
        p_key: x.key,
        p_language: x.language,
        p_subject: x.subject,
        p_body: x.body,
        p_active: x.active,
      });
    }
    case 'notifications/retry': {
      const x = z.object({ id, confirm: z.boolean().optional() }).parse(b);
      return rpc(c, 'hms_v6_notification_retry', { ...args, p_id: x.id, p_confirm: x.confirm === true });
    }
    case 'room/set': {
      const x = z.object({ doctorId: id, label: text(30) }).parse(b);
      return rpc(c, 'hms_v6_room_set', { ...args, p_doctor: x.doctorId, p_label: x.label });
    }
    case 'schedule/policy/set': {
      const x = z
        .object({
          lateGraceMinutes: z.number().int().min(0).max(240).optional(),
          lateArrivalPolicy: z.enum(['by_arrival', 'keep_slot']).optional(),
          followupScope: z.enum(['doctor', 'department']).optional(),
          followupMaxFree: z.number().int().min(0).max(5).optional(),
        })
        .parse(b);
      return rpc(c, 'hms_v6_policy_set', { ...args, p_args: x });
    }
    default:
      return undefined;
  }
}

/** Routes for the signed-in patient (no staff context). */
export async function p3PatientGet(
  c: Client,
  path: string,
  q: URLSearchParams,
): Promise<unknown | undefined> {
  const p_slug = scope().p_slug;
  switch (path) {
    // Printable documents: the database lets staff with billing access and the owning patient read them, nobody else.
    case 'document':
      return rpc(c, 'hms_v6_document', {
        p_kind: z.enum(['invoice', 'receipt', 'credit_note', 'refund']).parse(q.get('kind')),
        p_id: id.parse(q.get('id')),
      });
    case 'patient/billing':
      return rpc(c, 'hms_v6_my_billing', { p_slug });
    case 'patient/documents':
      return rpc(c, 'hms_v6_my_documents', { p_slug });
    case 'patient/privacy':
      return rpc(c, 'hms_v6_privacy_state', { p_slug });
    default:
      return undefined;
  }
}
export async function p3PatientPost(c: Client, path: string, b: unknown): Promise<unknown | undefined> {
  const p_slug = scope().p_slug;
  switch (path) {
    case 'patient/privacy/ack': {
      const x = z.object({ version: text(50).min(1) }).parse(b);
      return rpc(c, 'hms_v6_privacy_ack', { p_slug, p_version: x.version });
    }
    case 'patient/privacy/consent': {
      const x = z
        .object({ purpose: z.enum(['marketing_communications', 'feedback_surveys']), granted: z.boolean() })
        .parse(b);
      return rpc(c, 'hms_v6_consent_set', { p_slug, p_purpose: x.purpose, p_granted: x.granted });
    }
    case 'patient/privacy/language': {
      const x = z.object({ language: z.enum(['en', 'hi']) }).parse(b);
      return rpc(c, 'hms_v6_language_set', { p_slug, p_language: x.language });
    }
    case 'patient/privacy/request': {
      const x = z
        .object({
          kind: z.enum([
            'access',
            'correction',
            'export',
            'erasure_review',
            'restriction',
            'grievance',
            'consent_withdrawal',
          ]),
          detail: text(1000).min(3),
        })
        .parse(b);
      return rpc(c, 'hms_v6_request_create', { p_slug, p_kind: x.kind, p_detail: x.detail });
    }
    case 'patient/privacy/withdraw': {
      const x = z.object({ id }).parse(b);
      return rpc(c, 'hms_v6_request_withdraw', { p_slug, p_id: x.id });
    }
    case 'patient/privacy/export': {
      const x = z.object({ id }).parse(b);
      return rpc(c, 'hms_v6_my_export', { p_slug, p_id: x.id });
    }
    default:
      return undefined;
  }
}
