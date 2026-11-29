'use strict';
// Phase 3 feature checks (kept small): medical document lifecycle, privacy management, notification management, reports and the
// waiting-room display data.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { rand } = require('./fixtures.cjs');

let st, ORG, MAIN, rec, billing, admin, docA, svc, pool;
const NOTICE = S.NOTICE;
let visit, patientId, docId;

before(async () => {
  st = L.loadState();
  ORG = st.org1.id;
  MAIN = st.branches.main.id;
  rec = await L.signInAal2(st.users.reception1);
  billing = await L.signInAal2(st.users.billing1);
  admin = await L.signInAal2(st.users.admin1);
  docA = await L.signInAal2(st.users.doctorA);
  svc = L.serviceClient();
  pool = await Promise.all(st.poolKeys.slice(64, 68).map((k) => L.signIn(st.users[k])));
  L.script(`insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select '${ORG}','${st.doctors.doctorA}','${MAIN}',w,'00:00','23:59',30 from generate_series(0,6) w;`);
  // a real visit of a portal patient, in consultation with doctor A
  const [s] = S.freeSlots(st.doctors.doctorA, 1, 10);
  const b = await S.book(pool[0], st, { slot: s.id, name: 'QA Pool 64' });
  assert.ok(b.ok, b.message);
  visit = b.data.id;
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: visit, p_status: 'checked_in' })).ok);
  assert.ok((await L.rpc(docA, 'hms_change_status', { p_id: visit, p_status: 'in_consultation' })).ok);
  patientId = L.scalar(`select patient_id from hms.appointments where id='${visit}'`);
});
after(() => {
  L.script(
    `delete from hms.doctor_schedules where organization_id='${ORG}' and start_local='00:00' and end_local='23:59';`,
  );
});

const move = (who, id, to, reason = null) =>
  L.rpc(who, 'hms_v6_document_move', { p_id: id, p_to: to, p_reason: reason });
const mine = () => L.rpc(pool[0], 'hms_v6_my_documents', { p_slug: st.org1.slug });

test('documents: upload waits for verification; only a released document reaches the patient; withdrawal removes it', async () => {
  const g = await L.rpc(docA, 'hms_v5_document_grant', { p_appointment: visit });
  assert.ok(g.ok, g.message);
  const add = await L.rpc(svc, 'hms_v6_document_add', {
    p_grant: g.data.grant,
    p_path: `${ORG}/${patientId}/${randomUUID()}`,
    p_mime: 'application/pdf',
    p_bytes: 2048,
    p_name: 'blood-test.pdf',
    p_category: 'diagnostic_report',
    p_source: 'City Lab',
    p_date: '2026-11-01',
  });
  assert.ok(add.ok, add.message);
  docId = add.data;
  assert.equal(
    (
      await L.rpc(svc, 'hms_v6_document_add', {
        p_grant: g.data.grant,
        p_path: `${ORG}/${patientId}/x`,
        p_mime: 'application/pdf',
        p_bytes: 1,
        p_name: 'a',
        p_category: 'other',
        p_source: null,
        p_date: null,
      })
    ).ok,
    false,
    'a grant works once',
  );
  const list = await L.rpc(docA, 'hms_v6_documents', { p_appointment: visit });
  const d = list.data.find((x) => x.id === docId);
  assert.equal(d.lifecycle, 'pending_verification');
  assert.equal(d.category, 'diagnostic_report');
  assert.equal((await mine()).data.length, 0, 'the patient sees nothing yet');
  assert.ok(
    (await L.rpc(docA, 'hms_v3_document_access', { p_id: docId })).ok,
    'the clinician can open it to verify',
  );
  assert.ok(L.isDenied(await move(rec, docId, 'verified')), 'reception cannot verify');
  assert.ok(L.isDenied(await move(pool[0], docId, 'released')), 'a patient cannot release');
  assert.equal((await move(docA, docId, 'released')).ok, false, 'verify before release');
  assert.ok((await move(docA, docId, 'verified')).ok);
  assert.equal((await mine()).data.length, 0, 'verified is still private');
  assert.ok((await move(docA, docId, 'released')).ok);
  assert.equal((await mine()).data.length, 1);
  assert.ok(
    (await L.rpc(pool[0], 'hms_v3_document_access', { p_id: docId })).ok,
    'the patient gets a path only for a released document',
  );
  assert.equal((await move(docA, docId, 'withdrawn')).message, 'INVALID_REQUEST', 'a reason is required');
  assert.ok((await move(docA, docId, 'withdrawn', 'wrong patient report')).ok);
  assert.equal((await mine()).data.length, 0);
  assert.ok(
    L.isDenied(await L.rpc(pool[0], 'hms_v3_document_access', { p_id: docId })),
    'withdrawn documents are not served to the patient',
  );
  assert.throws(
    () => L.sql(`update hms.patient_documents set lifecycle='released' where id='${docId}'`),
    /IMMUTABLE_RECORD/,
  );
  assert.throws(
    () => L.sql(`update hms.patient_documents set patient_visible=true where id='${docId}'`),
    /IMMUTABLE_RECORD/,
  );
  assert.throws(() => L.sql(`delete from hms.patient_documents where id='${docId}'`), /IMMUTABLE_RECORD/);
  assert.ok(
    (await move(docA, docId, 'verified')).ok,
    'a withdrawn document can be corrected and verified again',
  );
  assert.ok((await move(docA, docId, 'rejected', 'unreadable scan')).ok);
  assert.ok(
    L.isDenied(await L.rpc(docA, 'hms_v3_document_access', { p_id: docId })),
    'a rejected file is never served',
  );
});

test('privacy: versioned notices, separate optional consent, requests with an audit trail, no automatic deletion', async () => {
  const pub = (version, en) =>
    L.rpc(admin, 'hms_v6_notice_publish', {
      p_org: ORG,
      p_branch: MAIN,
      p_version: version,
      p_title: 'Privacy notice',
      p_body_en: en,
      p_body_hi: null,
      p_effective: null,
    });
  const v = 'QA-' + rand().slice(0, 4);
  assert.ok(
    (await pub(v + 'a', 'This notice explains how the hospital uses your information for your care.')).ok,
  );
  let state = await L.rpc(pool[0], 'hms_v6_privacy_state', { p_slug: st.org1.slug });
  assert.equal(state.data.needsAcknowledgement, true);
  assert.ok((await L.rpc(pool[0], 'hms_v6_privacy_ack', { p_slug: st.org1.slug, p_version: v + 'a' })).ok);
  state = await L.rpc(pool[0], 'hms_v6_privacy_state', { p_slug: st.org1.slug });
  assert.equal(state.data.needsAcknowledgement, false);
  assert.ok((await pub(v + 'b', 'The notice was updated and explains the change in plain words.')).ok);
  state = await L.rpc(pool[0], 'hms_v6_privacy_state', { p_slug: st.org1.slug });
  assert.equal(state.data.needsAcknowledgement, true, 'a new version asks again');
  assert.ok(
    state.data.history.some((h) => h.purpose === 'privacy_notice' && h.version === v + 'a'),
    'the old acknowledgement is kept',
  );
  assert.equal(
    (await L.rpc(pool[0], 'hms_v6_privacy_ack', { p_slug: st.org1.slug, p_version: v + 'a' })).message,
    'NOTICE_CHANGED',
  );
  assert.ok(
    L.isDenied(
      await L.rpc(pool[0], 'hms_v6_consent_set', {
        p_slug: st.org1.slug,
        p_purpose: 'appointment_booking',
        p_granted: false,
      }),
    ),
    'necessary processing is not an optional consent',
  );
  assert.ok(
    (
      await L.rpc(pool[0], 'hms_v6_consent_set', {
        p_slug: st.org1.slug,
        p_purpose: 'marketing_communications',
        p_granted: true,
      })
    ).ok,
  );
  assert.ok(
    (
      await L.rpc(pool[0], 'hms_v6_consent_set', {
        p_slug: st.org1.slug,
        p_purpose: 'marketing_communications',
        p_granted: false,
      })
    ).ok,
  );
  state = await L.rpc(pool[0], 'hms_v6_privacy_state', { p_slug: st.org1.slug });
  assert.equal(state.data.optional.find((o) => o.purpose === 'marketing_communications').granted, false);
  assert.ok(
    state.data.history.filter((h) => h.purpose === 'marketing_communications').length >= 2,
    'grant and withdrawal are both on record',
  );
  assert.throws(() => L.sql(`update hms.consent_records set status='granted'`), /IMMUTABLE_RECORD/);

  const rq = await L.rpc(pool[0], 'hms_v6_request_create', {
    p_slug: st.org1.slug,
    p_kind: 'export',
    p_detail: 'Please send me a copy of my records',
  });
  assert.ok(rq.ok, rq.message);
  const list = await L.rpc(admin, 'hms_v6_requests', { p_org: ORG, p_branch: MAIN });
  const row = list.data.find((r) => r.id === rq.data);
  assert.ok(
    row && row.mrn && row.name === null,
    'an administrator sees the request but not the patient name',
  );
  assert.ok(
    L.isDenied(await L.rpc(rec, 'hms_v6_requests', { p_org: ORG, p_branch: MAIN })),
    'reception has no privacy access',
  );
  assert.equal(
    (
      await L.rpc(admin, 'hms_v6_request_update', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: rq.data,
        p_status: 'completed',
        p_note: null,
      })
    ).message,
    'INVALID_REQUEST',
  );
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_request_update', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: rq.data,
        p_status: 'in_review',
        p_note: null,
      })
    ).ok,
  );
  assert.ok(
    L.isDenied(await L.rpc(admin, 'hms_v6_request_export', { p_org: ORG, p_branch: MAIN, p_id: rq.data })),
    'exporting needs the records custodian',
  );
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_request_update', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: rq.data,
        p_status: 'completed',
        p_note: 'Copy prepared; download it from your privacy page',
      })
    ).ok,
  );
  const pkg = await L.rpc(pool[0], 'hms_v6_my_export', { p_slug: st.org1.slug, p_id: rq.data });
  assert.ok(pkg.ok, pkg.message);
  assert.equal(pkg.data.profile.mrn, L.scalar(`select mrn from hms.patients where id='${patientId}'`));
  assert.ok(pkg.data.appointments.length >= 1);
  assert.equal(
    (await L.rpc(pool[1], 'hms_v6_my_export', { p_slug: st.org1.slug, p_id: rq.data })).ok,
    false,
    'another patient cannot download it',
  );
  assert.ok(
    L.isDenied(
      await L.rpc(admin, 'hms_v6_hold_place', {
        p_org: ORG,
        p_branch: MAIN,
        p_mrn: pkg.data.profile.mrn,
        p_reason: 'dispute',
        p_reference: null,
      }),
    ),
    'a legal hold is placed by the custodian',
  );
  const rt = await L.rpc(admin, 'hms_v6_retention_save', {
    p_org: ORG,
    p_branch: MAIN,
    p_class: 'audit_logs',
    p_years: 8,
    p_action: 'review',
    p_basis: 'QA placeholder, not a legal opinion',
  });
  assert.ok(rt.ok, rt.message);
  assert.ok(
    (await L.rpc(admin, 'hms_v6_retention_approve', { p_org: ORG, p_branch: MAIN, p_class: 'audit_logs' }))
      .ok,
  );
  assert.equal(
    (
      await L.rpc(admin, 'hms_v6_retention_approve', {
        p_org: ORG,
        p_branch: MAIN,
        p_class: 'clinical_records',
      })
    ).ok,
    false,
    'nothing is approved without years and a basis',
  );
  assert.equal(
    L.scalar(`select count(*) from hms.patients where id='${patientId}'`),
    1,
    'no record was removed',
  );
});

test('notifications: bilingual templates, no clinical wording, history and a guarded retry', async () => {
  const t = await L.rpc(admin, 'hms_v6_templates', { p_org: ORG, p_branch: MAIN });
  assert.ok(t.ok, t.message);
  assert.equal(t.data.length, 24, 'twelve templates in two languages');
  assert.ok(t.data.some((x) => x.key === 'refund_initiated' && x.language === 'hi'));
  assert.equal(
    (
      await L.rpc(admin, 'hms_v6_template_save', {
        p_org: ORG,
        p_branch: MAIN,
        p_key: 'record_available',
        p_language: 'en',
        p_subject: 'Document available',
        p_body: 'Your diagnosis report is ready, sign in to read it.',
        p_active: true,
      })
    ).message,
    'INVALID_REQUEST',
    'clinical wording is refused',
  );
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_template_save', {
        p_org: ORG,
        p_branch: MAIN,
        p_key: 'record_available',
        p_language: 'en',
        p_subject: 'Document available',
        p_body: 'A document is available in your patient portal. Sign in securely to view it.',
        p_active: true,
      })
    ).ok,
  );
  assert.ok(L.isDenied(await L.rpc(rec, 'hms_v6_templates', { p_org: ORG, p_branch: MAIN })));
  L.script(`insert into hms.notification_jobs(organization_id,appointment_id,channel,template_key,idempotency_key,state,last_error_code)
    values ('${ORG}','${visit}','sms','record_available','qa-job-${rand()}','dead_letter','delivery_unknown')`);
  const jobId = L.scalar(
    `select id from hms.notification_jobs where appointment_id='${visit}' and template_key='record_available' order by created_at desc limit 1`,
  );
  assert.ok((await L.rpc(pool[0], 'hms_v6_language_set', { p_slug: st.org1.slug, p_language: 'hi' })).ok);
  const txt = await L.rpc(svc, 'hms_v6_job_text', { p_job: jobId });
  assert.equal(txt.data.language, 'hi', 'the patient language is used');
  assert.ok(!/diagnos|mg\b/i.test(txt.data.body));
  const hist = await L.rpc(admin, 'hms_v6_notification_history', {
    p_org: ORG,
    p_branch: MAIN,
    p_state: 'dead_letter',
  });
  const h = hist.data.find((x) => x.id === jobId);
  assert.ok(
    h && h.reference && !('recipient' in h),
    'history shows the booking reference, never a contact or a name',
  );
  assert.equal(
    (
      await L.rpc(admin, 'hms_v6_notification_retry', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: jobId,
        p_confirm: false,
      })
    ).message,
    'CONFIRMATION_REQUIRED',
    'an unknown outcome may already have been delivered',
  );
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_notification_retry', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: jobId,
        p_confirm: true,
      })
    ).ok,
  );
  assert.equal(L.scalar(`select state from hms.notification_jobs where id='${jobId}'`), 'queued');
  const sum = await L.rpc(admin, 'hms_v6_notification_summary', {
    p_org: ORG,
    p_branch: MAIN,
    p_from: '2026-10-01',
    p_to: '2026-12-31',
  });
  assert.ok(sum.ok && sum.data.byTemplate.record_available >= 1);
});

test('reports: calculated from the records, limited by role, bounded date ranges', async () => {
  const from = '2026-10-01';
  const to = '2026-12-31';
  const opd = await L.rpc(rec, 'hms_v6_report_opd', { p_org: ORG, p_branch: MAIN, p_from: from, p_to: to });
  assert.ok(opd.ok, opd.message);
  assert.equal(
    opd.data.totals.appointments,
    Number(
      L.scalar(
        `select count(*) from hms.appointments where branch_id='${MAIN}' and status not in ('held','expired','rescheduled')`,
      ),
    ),
  );
  assert.ok(opd.data.doctors.length >= 1 && opd.data.patients.new + opd.data.patients.returning >= 1);
  const fin = await L.rpc(billing, 'hms_v6_report_finance', {
    p_org: ORG,
    p_branch: MAIN,
    p_from: from,
    p_to: to,
  });
  assert.ok(fin.ok, fin.message);
  assert.equal(fin.data.netPaise, fin.data.grossPaise - fin.data.refundsPaise);
  assert.ok(
    L.isDenied(
      await L.rpc(rec, 'hms_v6_report_finance', { p_org: ORG, p_branch: MAIN, p_from: from, p_to: to }),
    ),
    'reception has no financial report',
  );
  const adm = await L.rpc(admin, 'hms_v6_report_admin', {
    p_org: ORG,
    p_branch: MAIN,
    p_from: from,
    p_to: to,
  });
  assert.ok(adm.ok, adm.message);
  assert.ok(adm.data.staffActivity.length >= 1 && 'privacyRequests' in adm.data.pending);
  assert.ok(!JSON.stringify(adm.data).includes('QA Pool'), 'no patient names in the administrative report');
  assert.ok(
    L.isDenied(
      await L.rpc(billing, 'hms_v6_report_admin', { p_org: ORG, p_branch: MAIN, p_from: from, p_to: to }),
    ),
  );
  assert.equal(
    (await L.rpc(rec, 'hms_v6_report_opd', { p_org: ORG, p_branch: MAIN, p_from: from, p_to: '2030-01-01' }))
      .message,
    'INVALID_REQUEST',
    'unbounded ranges are refused',
  );
});

test('waiting-room display: tokens, doctor and queue state only', async () => {
  const [s] = S.freeSlots(st.doctors.doctorA, 1, 14);
  const b = await S.book(pool[2], st, { slot: s.id, name: 'QA Pool 66 Display' });
  assert.ok(b.ok, b.message);
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' })).ok);
  const d = await L.rpc(rec, 'hms_v6_waiting_display', { p_org: ORG, p_branch: MAIN });
  assert.ok(d.ok, d.message);
  const doc = d.data.doctors.find((x) => x.next.length || x.nowServing.length);
  assert.ok(doc, 'the doctor with a queue is listed');
  for (const t of [...doc.next, ...doc.nowServing.map((x) => x.token)]) assert.match(t, /^OPD-[0-9]{3}$/);
  const text = JSON.stringify(d.data);
  assert.ok(
    !text.includes('QA Pool') && !text.includes('PT-') && !text.includes('APT-'),
    'no names, MRNs or references on the screen',
  );
  assert.ok(
    L.isDenied(await L.rpc(pool[2], 'hms_v6_waiting_display', { p_org: ORG, p_branch: MAIN })),
    'patients cannot read it',
  );
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_room_set', {
        p_org: ORG,
        p_branch: MAIN,
        p_doctor: st.doctors.doctorA,
        p_label: 'Room 4',
      })
    ).ok,
  );
  void NOTICE;
});
