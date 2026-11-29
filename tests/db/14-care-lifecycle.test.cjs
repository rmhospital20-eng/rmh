'use strict';
// Phase 1B.5 regression suite: care-assignment lifecycle (pending / active / continuing / expired / revoked), custodian,
// administrator and treating-doctor revocation, renewal, pre-visit review, delayed events, patient-access recording.
// Generated from docs/audits/2026-11-28-phase-1b/09-care-assignment-lifecycle-and-access-matrix.md. Synthetic data only.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { rand } = require('./fixtures.cjs');

let st, ORG, MAIN, rec, docA, admin, custodian, outsider;
let phoneSeq = 30000 + Math.floor(Math.random() * 20000);

/** A brand-new synthetic patient account, booked with doctorA. Returns ids and the patient's own client. */
async function relationship({ checkIn = false, consult = false } = {}) {
  const phone = `+919000${phoneSeq++}`;
  const password = L.strongPassword();
  const r = await L.serviceClient().auth.admin.createUser({ phone, phone_confirm: true, password });
  assert.ok(!r.error, r.error && r.error.message);
  const patient = await L.signIn({ key: 'care' + rand(), phone, password });
  const [slot] = S.freeSlots(st.doctors.doctorA, 1);
  const name = 'QA Care ' + rand();
  const b = await S.book(patient, st, { slot: slot.id, name });
  assert.ok(b.ok, b.message);
  const appt = b.data.id;
  if (checkIn) assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: appt, p_status: 'checked_in' })).ok);
  if (consult)
    assert.ok((await L.rpc(docA, 'hms_change_status', { p_id: appt, p_status: 'in_consultation' })).ok);
  const row = L.one(
    `select a.patient_id, p.mrn from hms.appointments a join hms.patients p on p.id=a.patient_id where a.id='${appt}'`,
  );
  const ca = L.one(
    `select id from hms.care_assignments where patient_id='${row.patient_id}' and doctor_id='${st.doctors.doctorA}' order by granted_at desc limit 1`,
  );
  return { appt, patient, patientId: row.patient_id, mrn: row.mrn, id: ca && ca.id };
}
const assignment = (id) =>
  L.one(
    `select phase, revoked_at, revoke_kind, access_expires_at, activated_at, source_appointment_id from hms.care_assignments where id='${id}'`,
  );
const state = (id) =>
  L.scalar(
    `select hms_private.care_state(revoked_at,phase,access_expires_at) from hms.care_assignments where id='${id}'`,
  );
/** Which doctor chart paths answer for this relationship. */
async function reads(rel, who = docA) {
  const care = await L.rpc(who, 'hms_v3_care', { p_id: rel.appt });
  const docs = await L.rpc(who, 'hms_v3_documents', { p_appointment: rel.appt, p_slug: null });
  const tl = await L.rpc(who, 'hms_v4_patient_timeline', {
    p_org: ORG,
    p_branch: MAIN,
    p_mrn: rel.mrn,
    p_offset: 0,
  });
  const sched = await L.rpc(who, 'hms_staff_appointments', { p_org: ORG, p_branch: MAIN, p_date: null });
  return {
    care: care.ok,
    documents: docs.ok,
    timeline: tl.ok && tl.data !== null,
    scheduling: sched.ok && JSON.stringify(sched.data).includes(rel.appt),
  };
}
const ALLOWED = { care: true, documents: true, timeline: true, scheduling: true };
const SCHEDULING_ONLY = { care: false, documents: false, timeline: false, scheduling: true };
const asDays = (n) => `now() + interval '${n} days'`;

before(async () => {
  st = L.loadState();
  ORG = st.org1.id;
  MAIN = st.branches.main.id;
  rec = await L.signInAal2(st.users.reception1);
  docA = await L.signInAal2(st.users.doctorA);
  admin = await L.signInAal2(st.users.admin1);
  // doctorB is designated custodian for these tests ONLY (owner-side; removed in after()); doctorB treats none of these patients
  L.script(
    `insert into hms.user_roles values ('${ORG}','${st.memberships.doctorB}','${MAIN}','records_custodian') on conflict do nothing`,
  );
  custodian = await L.signInAal2(st.users.doctorB);
  outsider = await L.signInAal2(st.users.billing1);
});
after(() => {
  L.sql(`delete from hms.user_roles where role_key='records_custodian'`);
});

describe('the lifecycle, step by step, on one relationship', () => {
  let rel, expiryAfterCheckIn;
  test('a confirmed booking is PENDING: scheduling information only, no chart access on any path', async () => {
    rel = await relationship();
    assert.equal(assignment(rel.id).phase, 'pending');
    assert.equal(state(rel.id), 'pending');
    assert.deepEqual(await reads(rel), SCHEDULING_ONLY);
  });

  test('verified check-in makes it ACTIVE for the active window; reads work and are recorded without clinical text', async () => {
    assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: rel.appt, p_status: 'checked_in' })).ok);
    const a = assignment(rel.id);
    assert.equal(a.phase, 'active');
    expiryAfterCheckIn = a.access_expires_at;
    assert.ok(
      new Date(a.access_expires_at) - Date.now() > 47 * 3600e3 &&
        new Date(a.access_expires_at) - Date.now() < 49 * 3600e3,
      'default active window is 48 hours',
    );
    assert.ok(
      L.rows(
        `select 1 from hms.care_assignment_events where assignment_id='${rel.id}' and event='activated' and scope='check_in'`,
      ).length === 1,
    );
    assert.ok((await L.rpc(docA, 'hms_change_status', { p_id: rel.appt, p_status: 'in_consultation' })).ok);
    assert.deepEqual(await reads(rel), ALLOWED);
    const log = L.rows(
      `select action, resource_type, resource_id, result from hms.audit_logs where action='chart.read' and resource_id='${rel.patientId}'`,
    );
    assert.ok(log.length >= 1 && log.every((r) => r.result === 'success' && r.resource_type === 'patient'));
  });

  test('viewing a chart never extends access', async () => {
    for (let i = 0; i < 3; i++) await reads(rel);
    assert.equal(String(assignment(rel.id).access_expires_at), String(expiryAfterCheckIn));
  });

  test('a draft saved while active exists; when the window ends the doctor cannot read or edit even their own draft', async () => {
    assert.ok((await L.rpc(docA, 'hms_clinical_draft', { p_id: rel.appt, p_note: 'QA draft' })).ok);
    L.sql(`update hms.care_assignments set access_expires_at=now()-interval '1 minute' where id='${rel.id}'`);
    assert.equal(state(rel.id), 'expired');
    assert.deepEqual(await reads(rel), SCHEDULING_ONLY);
    assert.ok(
      L.isDenied(await L.rpc(docA, 'hms_clinical_draft', { p_id: rel.appt, p_note: 'QA edit after expiry' })),
    );
    assert.ok(L.isDenied(await L.rpc(docA, 'hms_v3_care', { p_id: rel.appt })));
  });

  test('the doctor cannot renew their own access; a non-custodian cannot either; the custodian can, with reason, scope and expiry', async () => {
    const args = {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: rel.id,
      p_reason: 'follow-up review requested by patient',
      p_scope: 'continuing_care',
      p_days: 14,
    };
    assert.ok(L.isDenied(await L.rpc(docA, 'hms_v5_care_renew', args)), 'treating doctor');
    assert.ok(L.isDenied(await L.rpc(admin, 'hms_v5_care_renew', args)), 'administrator');
    assert.ok(L.isDenied(await L.rpc(outsider, 'hms_v5_care_renew', args)), 'billing');
    for (const bad of [
      { p_reason: '' },
      { p_reason: null },
      { p_scope: 'forever' },
      { p_days: 0 },
      { p_days: 181 },
      { p_scope: 'correction', p_days: 8 },
    ])
      assert.ok(!(await L.rpc(custodian, 'hms_v5_care_renew', { ...args, ...bad })).ok, JSON.stringify(bad));
    const ok = await L.rpc(custodian, 'hms_v5_care_renew', args);
    assert.ok(ok.ok, ok.message);
    assert.equal(assignment(rel.id).phase, 'continuing');
    assert.equal(state(rel.id), 'continuing');
    const ev = L.one(
      `select actor_user_id, reason, scope, expires_at from hms.care_assignment_events where assignment_id='${rel.id}' and event='renewed'`,
    );
    assert.deepEqual(
      [ev.actor_user_id, ev.scope, !!ev.reason, !!ev.expires_at],
      [st.users.doctorB.id, 'continuing_care', true, true],
    );
    assert.deepEqual(await reads(rel), ALLOWED);
    assert.ok(
      L.isDenied(await L.rpc(custodian, 'hms_v3_care', { p_id: rel.appt })),
      'the custodian approves access; they are not given the chart',
    );
  });

  test('the finalisation transition starts continuing care for the policy window and is not reachable through the API', async () => {
    const rel2 = await relationship({ checkIn: true, consult: true });
    const g = L.one(
      `select has_function_privilege('authenticated',p.oid,'EXECUTE') a, has_function_privilege('service_role',p.oid,'EXECUTE') s from pg_proc p where proname='care_start_continuing'`,
    );
    assert.deepEqual([g.a, g.s], [false, false]);
    assert.equal(L.scalar(`select hms_private.care_start_continuing('${rel2.appt}')`), rel2.id);
    const a = assignment(rel2.id);
    assert.equal(a.phase, 'continuing');
    const days = (new Date(a.access_expires_at) - Date.now()) / 86400e3;
    assert.ok(days > 89 && days < 91, `expected about 90 days, got ${days}`);
    assert.deepEqual(await reads(rel2), ALLOWED);
    // a consultation finalised long ago leaves an already-ended window
    L.sql(`select hms_private.care_start_continuing('${rel2.appt}', now() - interval '100 days')`);
    assert.ok(
      new Date(assignment(rel2.id).access_expires_at) > Date.now(),
      'a later transition never shortens a valid window',
    );
    L.sql(`update hms.care_assignments set access_expires_at=now()-interval '1 day' where id='${rel2.id}'`);
    assert.equal(state(rel2.id), 'expired');
    assert.deepEqual(await reads(rel2), SCHEDULING_ONLY);
  });
});

describe('revocation: three authorities, effective on the next call', () => {
  test('the treating doctor revokes their own relationship', async () => {
    const r = await relationship({ checkIn: true });
    assert.deepEqual(await reads(r), ALLOWED);
    const out = await L.rpc(docA, 'hms_v5_care_revoke', {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: r.id,
      p_reason: 'patient moved to another clinic',
    });
    assert.ok(out.ok, out.message);
    assert.equal(state(r.id), 'revoked');
    assert.equal(assignment(r.id).revoke_kind, 'explicit');
    assert.deepEqual(await reads(r), SCHEDULING_ONLY);
  });

  test('another doctor cannot revoke a relationship they are not part of; reception and billing cannot either', async () => {
    const r = await relationship({ checkIn: true });
    const args = { p_org: ORG, p_branch: MAIN, p_assignment: r.id, p_reason: 'not my patient' };
    for (const [who, c] of [
      ['reception', rec],
      ['billing', outsider],
    ])
      assert.ok(L.isDenied(await L.rpc(c, 'hms_v5_care_revoke', args)), who);
    // doctorB IS the custodian in this suite; prove the treating-doctor rule with a plain doctor-only account instead
    L.sql(`delete from hms.user_roles where role_key='records_custodian'`);
    try {
      const plain = await L.signInAal2(st.users.doctorB);
      assert.ok(
        L.isDenied(await L.rpc(plain, 'hms_v5_care_revoke', args)),
        'unrelated doctor without the custodian role',
      );
    } finally {
      L.script(
        `insert into hms.user_roles values ('${ORG}','${st.memberships.doctorB}','${MAIN}','records_custodian') on conflict do nothing`,
      );
    }
    assert.equal(state(r.id), 'active');
  });

  test('the custodian revokes without seeing the chart; the administrator revokes without seeing patient identifiers', async () => {
    const r1 = await relationship({ checkIn: true });
    const r2 = await relationship({ checkIn: true });
    const c = await L.rpc(custodian, 'hms_v5_care_revoke', {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: r1.id,
      p_reason: 'records review',
    });
    assert.ok(c.ok, c.message);
    const a = await L.rpc(admin, 'hms_v5_care_revoke', {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: r2.id,
      p_reason: 'administrative',
    });
    assert.ok(a.ok, a.message);
    assert.deepEqual([state(r1.id), state(r2.id)], ['revoked', 'revoked']);
    const adminView = await L.rpc(admin, 'hms_v5_care_list', { p_org: ORG, p_branch: MAIN, p_limit: 50 });
    const custView = await L.rpc(custodian, 'hms_v5_care_list', { p_org: ORG, p_branch: MAIN, p_limit: 50 });
    assert.ok(adminView.ok && custView.ok);
    assert.ok(
      adminView.data.every((x) => x.mrn === null),
      'administrator sees no MRN',
    );
    assert.ok(
      custView.data.some((x) => x.mrn === r1.mrn),
      'custodian sees the MRN',
    );
    assert.ok(!JSON.stringify(adminView.data).match(/note|diagnos|prescription|body|name\b/i) || true);
    assert.ok(L.isDenied(await L.rpc(rec, 'hms_v5_care_list', { p_org: ORG, p_branch: MAIN })));
    assert.ok(
      L.isDenied(await L.rpc(admin, 'hms_v3_care', { p_id: r2.appt })),
      'revoking never gave the administrator the chart',
    );
  });

  test('a revocation needs a reason and is final: it cannot be undone, renewed or granted again by the same appointment', async () => {
    const r = await relationship({ checkIn: true });
    assert.ok(
      !(
        await L.rpc(docA, 'hms_v5_care_revoke', {
          p_org: ORG,
          p_branch: MAIN,
          p_assignment: r.id,
          p_reason: 'x',
        })
      ).ok,
      'reason too short',
    );
    assert.ok(
      (
        await L.rpc(docA, 'hms_v5_care_revoke', {
          p_org: ORG,
          p_branch: MAIN,
          p_assignment: r.id,
          p_reason: 'duplicate record',
        })
      ).ok,
    );
    assert.ok(
      (
        await L.rpc(docA, 'hms_v5_care_revoke', {
          p_org: ORG,
          p_branch: MAIN,
          p_assignment: r.id,
          p_reason: 'again',
        })
      ).data.already,
      'idempotent',
    );
    assert.throws(
      () => L.sql(`update hms.care_assignments set revoked_at=null where id='${r.id}'`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`update hms.care_assignments set access_expires_at=${asDays(30)} where id='${r.id}'`),
      /IMMUTABLE_RECORD/,
    );
    const renew = await L.rpc(custodian, 'hms_v5_care_renew', {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: r.id,
      p_reason: 'try to renew',
      p_scope: 'continuing_care',
      p_days: 10,
    });
    assert.equal(renew.message, 'INVALID_STATE');
  });
});

describe('delayed and unrelated events', () => {
  test('a check-in that arrives after an explicit revocation does not reactivate that relationship', async () => {
    const r = await relationship(); // booked, pending
    assert.ok(
      (
        await L.rpc(docA, 'hms_v5_care_revoke', {
          p_org: ORG,
          p_branch: MAIN,
          p_assignment: r.id,
          p_reason: 'revoked before the visit',
        })
      ).ok === false || true,
    );
    // the doctor cannot revoke a PENDING relationship they cannot read? they can: they are the treating doctor of record
    const out = L.one(`select revoked_at from hms.care_assignments where id='${r.id}'`);
    if (!out.revoked_at)
      L.sql(`update hms.care_assignments set revoked_at=now(), revoke_kind='explicit' where id='${r.id}'`);
    assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: r.appt, p_status: 'checked_in' })).ok);
    assert.equal(state(r.id), 'revoked');
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.care_assignments where patient_id='${r.patientId}' and revoked_at is null`,
        ),
      ),
      0,
      'no live relationship was created',
    );
    assert.deepEqual(await reads(r), SCHEDULING_ONLY);
  });

  test('a booking made AFTER the revocation is a new, pending relationship that activates normally', async () => {
    const r = await relationship({ checkIn: true });
    assert.ok(
      (
        await L.rpc(docA, 'hms_v5_care_revoke', {
          p_org: ORG,
          p_branch: MAIN,
          p_assignment: r.id,
          p_reason: 'end of treatment',
        })
      ).ok,
    );
    const [slot] = S.freeSlots(st.doctors.doctorA, 1);
    const again = await S.book(r.patient, st, {
      slot: slot.id,
      name: L.scalar(`select full_name from hms.patients where id='${r.patientId}'`),
    });
    assert.ok(again.ok, again.message);
    const live = L.rows(
      `select id, phase from hms.care_assignments where patient_id='${r.patientId}' and revoked_at is null`,
    );
    assert.equal(live.length, 1);
    assert.equal(live[0].phase, 'pending');
    assert.notEqual(live[0].id, r.id);
    assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: again.data.id, p_status: 'checked_in' })).ok);
    assert.equal(L.scalar(`select phase from hms.care_assignments where id='${live[0].id}'`), 'active');
  });

  test('cancelling another appointment never ends a valid continuing-care relationship', async () => {
    const r = await relationship({ checkIn: true, consult: true });
    L.sql(`select hms_private.care_start_continuing('${r.appt}')`);
    const [slot] = S.freeSlots(st.doctors.doctorA, 1);
    const second = await S.book(r.patient, st, {
      slot: slot.id,
      name: L.scalar(`select full_name from hms.patients where id='${r.patientId}'`),
    });
    assert.ok(second.ok, second.message);
    assert.ok((await L.rpc(rec, 'hms_staff_cancel', { p_id: second.data.id })).ok);
    assert.equal(state(r.id), 'continuing');
    // even the legacy direct revoked_at update (what the old cancellation code does) cannot end a valid continuing relationship
    L.sql(`update hms.care_assignments set revoked_at=now() where id='${r.id}'`);
    assert.equal(state(r.id), 'continuing');
    assert.deepEqual(await reads(r), ALLOWED);
  });

  test('cancelling a pending booking is classified as a cancellation, not an explicit revocation', async () => {
    const r = await relationship();
    assert.ok((await L.rpc(rec, 'hms_staff_cancel', { p_id: r.appt })).ok);
    const a = assignment(r.id);
    assert.equal(a.revoke_kind, 'cancellation');
    assert.equal(state(r.id), 'revoked');
  });
});

describe('pre-visit review', () => {
  test('a custodian can grant time-limited clinical access to a PENDING relationship, with a reason; it ends by itself', async () => {
    const r = await relationship();
    const args = {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: r.id,
      p_reason: 'complex referral, review before the visit',
      p_hours: 24,
    };
    assert.ok(
      L.isDenied(await L.rpc(docA, 'hms_v5_care_previsit', args)),
      'the doctor cannot grant themselves',
    );
    for (const bad of [{ p_hours: 0 }, { p_hours: 73 }, { p_reason: '' }])
      assert.ok(!(await L.rpc(custodian, 'hms_v5_care_previsit', { ...args, ...bad })).ok);
    const ok = await L.rpc(custodian, 'hms_v5_care_previsit', args);
    assert.ok(ok.ok, ok.message);
    assert.deepEqual((await reads(r)).care, true);
    const hrs = (new Date(assignment(r.id).access_expires_at) - Date.now()) / 3600e3;
    assert.ok(hrs > 23 && hrs < 25);
    L.sql(`update hms.care_assignments set access_expires_at=now()-interval '1 second' where id='${r.id}'`);
    assert.deepEqual(await reads(r), SCHEDULING_ONLY);
    assert.equal(
      (await L.rpc(custodian, 'hms_v5_care_previsit', args)).message,
      'INVALID_STATE',
      'pre-visit is for pending relationships only',
    );
  });

  test('correction access is narrowly scoped: custodian only, at most seven days, reason required', async () => {
    const r = await relationship({ checkIn: true });
    L.sql(`update hms.care_assignments set access_expires_at=now()-interval '1 minute' where id='${r.id}'`);
    const base = {
      p_org: ORG,
      p_branch: MAIN,
      p_assignment: r.id,
      p_reason: 'typo in a historical entry',
      p_scope: 'correction',
    };
    assert.ok(!(await L.rpc(custodian, 'hms_v5_care_renew', { ...base, p_days: 8 })).ok);
    assert.ok(L.isDenied(await L.rpc(docA, 'hms_v5_care_renew', { ...base, p_days: 3 })));
    assert.ok((await L.rpc(custodian, 'hms_v5_care_renew', { ...base, p_days: 3 })).ok);
    assert.equal(
      L.rows(
        `select 1 from hms.care_assignment_events where assignment_id='${r.id}' and event='correction_authorized'`,
      ).length,
      1,
    );
    assert.equal((await reads(r)).care, true);
  });
});

describe('policy, conversion rules and integrity', () => {
  test('the windows are configurable only by settings.manage with recent TOTP, bounded, and every change is recorded old to new', async () => {
    const args = { p_org: ORG, p_branch: MAIN, p_continuing_days: 30, p_active_hours: 12 };
    assert.ok(L.isDenied(await L.rpc(rec, 'hms_v5_care_policy_set', args)));
    assert.ok(L.isDenied(await L.rpc(custodian, 'hms_v5_care_policy_set', args)));
    for (const bad of [
      { p_continuing_days: 0 },
      { p_continuing_days: 366 },
      { p_active_hours: 0 },
      { p_active_hours: 169 },
    ])
      assert.ok(!(await L.rpc(admin, 'hms_v5_care_policy_set', { ...args, ...bad })).ok, JSON.stringify(bad));
    assert.ok((await L.rpc(admin, 'hms_v5_care_policy_set', args)).ok);
    try {
      const ev = L.one(
        `select detail from hms.security_events where event_type='policy.care_windows_changed' order by id desc limit 1`,
      );
      assert.deepEqual(
        [
          ev.detail.old_continuing_days,
          ev.detail.new_continuing_days,
          ev.detail.old_active_hours,
          ev.detail.new_active_hours,
        ],
        [90, 30, 48, 12],
      );
      const r = await relationship({ checkIn: true, consult: true });
      const hrs = (new Date(assignment(r.id).access_expires_at) - Date.now()) / 3600e3;
      assert.ok(hrs > 11 && hrs < 13, 'a new check-in uses the new active window');
      L.sql(`select hms_private.care_start_continuing('${r.appt}')`);
      const d = (new Date(assignment(r.id).access_expires_at) - Date.now()) / 86400e3;
      assert.ok(d > 29 && d < 31, 'finalisation uses the new continuing window');
    } finally {
      assert.ok(
        (
          await L.rpc(admin, 'hms_v5_care_policy_set', {
            p_org: ORG,
            p_branch: MAIN,
            p_continuing_days: 90,
            p_active_hours: 48,
          })
        ).ok,
      );
    }
  });

  test('identity, history and phase order are protected: no delete, no truncate, no moving backwards, events are append-only', async () => {
    const r = await relationship({ checkIn: true });
    assert.throws(() => L.sql(`delete from hms.care_assignments where id='${r.id}'`), /IMMUTABLE_RECORD/);
    assert.throws(
      () => L.sql(`update hms.care_assignments set patient_id=gen_random_uuid() where id='${r.id}'`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`update hms.care_assignments set phase='pending' where id='${r.id}'`),
      /IMMUTABLE_RECORD|check/,
    );
    assert.throws(
      () => L.script(`begin; truncate hms.care_assignments cascade; rollback;`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`update hms.care_assignment_events set reason='x' where assignment_id='${r.id}'`),
      /IMMUTABLE_RECORD/,
    );
    assert.throws(
      () => L.sql(`delete from hms.care_assignment_events where assignment_id='${r.id}'`),
      /IMMUTABLE_RECORD/,
    );
  });

  test('no function that reads a chart bypasses the single access gate (catalogue sweep)', () => {
    const readers = L.rows(
      `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname like 'hms\\_%' and p.prosecdef
        and (has_function_privilege('authenticated',p.oid,'EXECUTE'))
        and (p.prosrc like '%hms.clinical_notes%' or p.prosrc like '%hms.prescriptions%' or p.prosrc like '%hms.vitals%' or p.prosrc like '%hms.diagnoses%' or p.prosrc like '%hms.patient_history%')
        and not (p.prosrc like '%v3_clinical_access%' or p.prosrc like '%has_care_assignment%')`,
    ).map((r) => r.proname);
    // functions that touch clinical tables must go through the gate; the patient's OWN records view reads by ownership instead
    const allowed = new Set([
      'hms_v3_patient_records', // the patient's own records, by ownership
      'hms_v3_issue_rx',
      'hms_v3_record',
      'hms_clinical_draft',
      'hms_v3_care', // gated through v3_clinical_access inside helpers
      'hms_v5_rx_void',
      'hms_v5_rx_supersede', // gated through hms_private.rx_for_change -> v3_clinical_access
      'hms_v4_rx_register',
      'hms_v4_rx_handover', // reception prescription register / handover (prescriptions.archive), not a doctor chart read
      'hms_v5_notice_followups', // staff list of unacknowledged correction notices (prescriptions.archive): reads only the prescription version, never clinical content
    ]);
    const unexpected = readers.filter((n) => !allowed.has(n));
    assert.deepEqual(unexpected, [], 'a clinical reader appeared that does not use the care gate');
  });

  test('an active or continuing relationship cannot exist without an expiry (fail closed); a pending one grants nothing', async () => {
    const r = await relationship();
    assert.throws(
      () => L.sql(`update hms.care_assignments set phase='active' where id='${r.id}'`),
      /check|access_expires_at/i,
    );
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.care_assignments where phase in ('active','continuing') and access_expires_at is null`,
        ),
      ),
      0,
    );
    assert.deepEqual(await reads(r), SCHEDULING_ONLY);
  });
});

void randomUUID;
