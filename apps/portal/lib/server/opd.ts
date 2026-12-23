import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { rpc, scope, type sessionClient } from './supabase';
import { privacyNoticeVersion } from './notice';

// Phase 2 (OPD, patient identity, queue, scheduling) routes, shared by the v2 handler. Every call goes through a
// database function that performs its own authorisation; nothing here decides who may do what.
type Client = Awaited<ReturnType<typeof sessionClient>>;
type Args = { p_org: string; p_branch: string };
const id = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^\d{2}:\d{2}$/);
const text = (max: number) => z.string().trim().max(max);

/** GET routes. Returns undefined when the path is not one of ours. */
export async function opdGet(
  c: Client,
  path: string,
  q: URLSearchParams,
  args: Args,
): Promise<unknown | undefined> {
  if (path === 'opd/board')
    return rpc(c, 'hms_v5_opd_board', {
      ...args,
      p_date: q.has('date') ? day.parse(q.get('date')) : null,
      p_doctor: q.has('doctor') ? id.parse(q.get('doctor')) : null,
    });
  if (path === 'patients/search')
    return rpc(c, 'hms_v5_patient_search', {
      ...args,
      p_q: z.string().trim().min(2).max(100).parse(q.get('q')),
    });
  if (path === 'patients/duplicates') return rpc(c, 'hms_v5_duplicate_reviews', args);
  if (path === 'schedule/overview') return rpc(c, 'hms_v5_schedule_overview', args);
  if (path === 'notices/followups') return rpc(c, 'hms_v5_notice_followups', args);
  if (path === 'rxdraft') return rpc(c, 'hms_v5_rxdraft_get', { p_id: id.parse(q.get('id')) });
  return undefined;
}

const item = z.object({
  medicine: z.string().trim().min(1).max(180),
  dose: z.string().trim().max(100),
  frequency: z.string().trim().max(100),
  duration: z.string().trim().max(100),
  instructions: z.string().max(500),
});

const register = z.object({
  name: text(100).min(2),
  birth: day.nullable().optional(),
  dobBasis: z.enum(['exact', 'estimated', 'unknown']),
  ageYears: z.number().int().min(0).max(130).nullable().optional(),
  sex: z.enum(['female', 'male', 'other', 'unknown']),
  phone: text(20).optional(),
  phoneBelongsTo: text(100).optional(),
  email: text(254).optional(),
  address: text(300).optional(),
  emergencyName: text(100).optional(),
  emergencyPhone: text(20).optional(),
  guardianName: text(100).optional(),
  guardianRelationship: text(60).optional(),
  guardianPhone: text(20).optional(),
  distinctReason: text(300).optional(),
  consent: z.literal(true),
});

/** POST routes for staff. Returns undefined when the path is not one of ours. */
export async function opdPost(c: Client, path: string, b: unknown, args: Args): Promise<unknown | undefined> {
  if (path === 'patients/register') {
    const { consent: _consent, ...x } = register.parse(b);
    void _consent;
    const clean = Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && v !== ''));
    return rpc(c, 'hms_v5_patient_register', {
      ...args,
      p_args: { ...clean, notice: await privacyNoticeVersion(c) },
    });
  }
  if (path === 'patients/duplicates/close') {
    const x = z.object({ id }).parse(b);
    return rpc(c, 'hms_v5_duplicate_review_close', { ...args, p_id: x.id });
  }
  if (path === 'walkin/create') {
    const x = z
      .object({
        patientId: id,
        doctorId: id,
        requestId: id.optional(),
        checkIn: z.boolean(),
        consent: z.literal(true),
      })
      .parse(b);
    return rpc(c, 'hms_v5_walkin_create', {
      ...args,
      p_patient: x.patientId,
      p_doctor: x.doctorId,
      p_request: x.requestId ?? randomUUID(),
      p_notice: await privacyNoticeVersion(c),
      p_check_in: x.checkIn,
    });
  }
  if (path === 'queue/action') {
    const x = z
      .object({
        entryId: id,
        action: z.enum(['call', 'recall', 'skip', 'requeue', 'start', 'no_show', 'cancel']),
        reason: text(300).optional(),
      })
      .parse(b);
    return rpc(c, 'hms_v5_queue_action', {
      ...args,
      p_entry: x.entryId,
      p_action: x.action,
      p_reason: x.reason || null,
    });
  }
  if (path === 'queue/call-next') {
    const x = z.object({ doctorId: id }).parse(b);
    return rpc(c, 'hms_v5_queue_call_next', { ...args, p_doctor: x.doctorId });
  }
  if (path === 'queue/priority') {
    const x = z.object({ entryId: id, level: z.number().int().min(0).max(2), reason: text(300) }).parse(b);
    return rpc(c, 'hms_v5_queue_priority', {
      ...args,
      p_entry: x.entryId,
      p_level: x.level,
      p_reason: x.reason,
    });
  }
  if (path === 'queue/transfer') {
    const x = z
      .object({ entryId: id, targetDoctorId: id, reason: text(300).min(3), requestId: id.optional() })
      .parse(b);
    return rpc(c, 'hms_v5_queue_transfer', {
      ...args,
      p_entry: x.entryId,
      p_target: x.targetDoctorId,
      p_reason: x.reason,
      p_request: x.requestId ?? randomUUID(),
      p_notice: await privacyNoticeVersion(c),
    });
  }
  if (path === 'followup/book') {
    const x = z.object({ fromId: id, slotId: id, requestId: id.optional() }).parse(b);
    return rpc(c, 'hms_v5_followup_book', {
      ...args,
      p_from: x.fromId,
      p_slot: x.slotId,
      p_request: x.requestId ?? randomUUID(),
      p_notice: await privacyNoticeVersion(c),
    });
  }
  if (path === 'schedule/settings') {
    const x = z
      .object({
        walkinEnabled: z.boolean().optional(),
        walkinDailyLimit: z.number().int().min(0).max(500).optional(),
        sameDayBooking: z.boolean().optional(),
        bookingCutoffMinutes: z.number().int().min(0).max(1440).optional(),
        maxAdvanceDays: z.number().int().min(1).max(365).optional(),
        followupWindowDays: z.number().int().min(0).max(90).optional(),
        queueOrdering: z.enum(['check_in_time', 'appointment_time', 'earlier_of']).optional(),
      })
      .parse(b);
    return rpc(c, 'hms_v5_schedule_settings_set', { ...args, p_args: x });
  }
  if (path === 'schedule/capacity') {
    const x = z
      .object({
        doctorId: id,
        dailyLimit: z.number().int().min(1).max(500).nullable(),
        walkinLimit: z.number().int().min(0).max(500).nullable(),
      })
      .parse(b);
    return rpc(c, 'hms_v5_doctor_capacity_set', {
      ...args,
      p_doctor: x.doctorId,
      p_daily: x.dailyLimit,
      p_walkin: x.walkinLimit,
    });
  }
  if (path === 'schedule/break') {
    const x = z
      .object({
        doctorId: id,
        weekday: z.number().int().min(0).max(6),
        start: time,
        end: time,
        label: text(80),
      })
      .parse(b);
    return rpc(c, 'hms_v5_break_add', {
      ...args,
      p_doctor: x.doctorId,
      p_weekday: x.weekday,
      p_start: x.start,
      p_end: x.end,
      p_label: x.label,
    });
  }
  if (path === 'schedule/break/remove')
    return rpc(c, 'hms_v5_break_remove', { ...args, p_id: z.object({ id }).parse(b).id });
  if (path === 'schedule/holiday') {
    const x = z.object({ date: day, label: text(80).min(2) }).parse(b);
    return rpc(c, 'hms_v5_holiday_add', { ...args, p_date: x.date, p_label: x.label });
  }
  if (path === 'schedule/holiday/remove')
    return rpc(c, 'hms_v5_holiday_remove', { ...args, p_id: z.object({ id }).parse(b).id });
  if (path === 'notices/followup') {
    const x = z.object({ id, note: text(300).min(3) }).parse(b);
    return rpc(c, 'hms_v5_notice_followup_log', { ...args, p_id: x.id, p_note: x.note });
  }
  if (path === 'rxdraft/save') {
    const x = z
      .object({
        id,
        items: z.array(item).max(25),
        followUp: day.nullable(),
        release: z.boolean(),
        baseVersion: z.number().int().min(0),
      })
      .parse(b);
    return rpc(c, 'hms_v5_rxdraft_save', {
      p_id: x.id,
      p_items: x.items,
      p_follow: x.followUp,
      p_release: x.release,
      p_base_version: x.baseVersion,
    });
  }
  if (path === 'rxdraft/discard')
    return rpc(c, 'hms_v5_rxdraft_discard', { p_id: z.object({ id }).parse(b).id });
  return undefined;
}

/** POST routes for the signed-in patient (no staff context). */
export async function patientPost(c: Client, path: string, b: unknown): Promise<unknown | undefined> {
  if (path === 'patient/notice/ack') {
    const x = z.object({ id }).parse(b);
    return rpc(c, 'hms_v5_notice_ack', { p_slug: scope().p_slug, p_id: x.id });
  }
  return undefined;
}
