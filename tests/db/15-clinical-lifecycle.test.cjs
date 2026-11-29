'use strict';
// Phase 1C feature checks (kept deliberately small): finalisation, amendment, prescription void/supersede, allergy
// status, version conflicts, unsigned-draft privacy. Synthetic data only.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { newPatient } = require('./fixtures.cjs');

let st, rec, docA, docB, custodianless;
let n = 0;
const items = [
  { medicine: 'QA-Medicine', dose: '1 tab', frequency: 'od', duration: '3 days', instructions: '' },
];

/** A fresh visit with doctorA, checked in and in consultation. */
async function visit() {
  const patient = await newPatient('c1c');
  const [slot] = S.freeSlots(st.doctors.doctorA, 1);
  const b = await S.book(patient, st, { slot: slot.id, name: 'QA Clinical ' + ++n });
  assert.ok(b.ok, b.message);
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' })).ok);
  assert.ok((await L.rpc(docA, 'hms_change_status', { p_id: b.data.id, p_status: 'in_consultation' })).ok);
  return { appt: b.data.id, patient };
}
const ctx = async (id, who = docA) => (await L.rpc(who, 'hms_v5_consult_context', { p_id: id })).data;
const issue = (id) =>
  L.rpc(docA, 'hms_v3_issue_rx', {
    p_id: id,
    p_items: items,
    p_follow: null,
    p_release: true,
    p_attest: true,
  });

before(async () => {
  st = L.loadState();
  rec = await L.signInAal2(st.users.reception1);
  docA = await L.signInAal2(st.users.doctorA);
  docB = await L.signInAal2(st.users.doctorB);
  custodianless = await L.signInAal2(st.users.billing1);
});

test('finalisation: one transaction signs the note and encounter, completes the visit, starts 90-day continuing care', async () => {
  const v = await visit();
  assert.ok(
    (
      await L.rpc(docA, 'hms_v5_draft_save', {
        p_id: v.appt,
        p_note: 'Fever for 3 days. Advised rest.',
        p_base_version: 0,
      })
    ).data.ok,
  );
  assert.equal(
    (await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: false })).message,
    'INVALID_REQUEST',
    'explicit confirmation is required',
  );
  assert.ok(
    L.isDenied(await L.rpc(docB, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true })),
    'another doctor cannot finalise',
  );
  assert.ok(
    L.isDenied(await L.rpc(rec, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true })),
    'reception cannot finalise',
  );
  const r = await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true });
  assert.ok(r.ok && r.data.ok, r.message);
  const e = L.one(
    `select e.status, e.signed_by, e.signed_at, a.status astatus from hms.encounters e join hms.appointments a on a.id=e.appointment_id where a.id='${v.appt}'`,
  );
  assert.deepEqual(
    [e.status, e.astatus, e.signed_by, !!e.signed_at],
    ['signed', 'completed', st.users.doctorA.id, true],
  );
  assert.equal(
    L.scalar(
      `select count(*) from hms.clinical_notes where encounter_id=(select id from hms.encounters where appointment_id='${v.appt}') and signed_at is not null`,
    ),
    1,
  );
  const days = (new Date(r.data.accessUntil) - Date.now()) / 86400e3;
  assert.ok(days > 89 && days < 91, 'continuing care window');
  assert.equal(
    (await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true })).message,
    'SIGNED_RECORD',
    'no duplicate finalisation',
  );
  assert.equal(
    (await L.rpc(docA, 'hms_v5_draft_save', { p_id: v.appt, p_note: 'late edit', p_base_version: 1 }))
      .message,
    'INVALID_STATUS',
    'a completed visit takes no more draft edits',
  );
  assert.throws(
    () =>
      L.sql(
        `update hms.clinical_notes set body='x' where encounter_id=(select id from hms.encounters where appointment_id='${v.appt}')`,
      ),
    /IMMUTABLE_RECORD/,
  );
});

test('an empty consultation cannot be finalised; historical encounters are never auto-signed', async () => {
  const v = await visit();
  assert.equal(
    (await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 0, p_attest: true })).message,
    'NOTE_REQUIRED',
  );
  assert.equal(
    Number(
      L.scalar(`select count(*) from hms.encounters where status<>'draft' and appointment_id='${v.appt}'`),
    ),
    0,
  );
});

test('version conflict: a stale draft save is refused with the current text and overwrites nothing', async () => {
  const v = await visit();
  assert.ok(
    (await L.rpc(docA, 'hms_v5_draft_save', { p_id: v.appt, p_note: 'first', p_base_version: 0 })).data.ok,
  );
  const second = await L.rpc(docA, 'hms_v5_draft_save', {
    p_id: v.appt,
    p_note: 'from another tab',
    p_base_version: 1,
  });
  assert.ok(second.data.ok);
  const stale = (
    await L.rpc(docA, 'hms_v5_draft_save', { p_id: v.appt, p_note: 'stale edit', p_base_version: 1 })
  ).data;
  assert.deepEqual(
    [stale.ok, stale.conflict, stale.currentVersion, stale.currentNote],
    [false, true, 2, 'from another tab'],
  );
  assert.equal((await ctx(v.appt)).note.body, 'from another tab');
  const f = (await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true })).data;
  assert.equal(f.conflict, true, 'finalising a stale version is refused too');
});

test('unsigned drafts stay private; a signed note becomes visible to a colleague only with their own authorisation', async () => {
  const v = await visit();
  await L.rpc(docA, 'hms_v5_draft_save', { p_id: v.appt, p_note: 'private draft', p_base_version: 0 });
  assert.ok(
    L.isDenied(await L.rpc(docB, 'hms_v5_consult_context', { p_id: v.appt })),
    'colleague denied before and after signing without a relationship',
  );
  await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true });
  assert.ok(L.isDenied(await L.rpc(docB, 'hms_v5_consult_context', { p_id: v.appt })));
});

test('amendment: reason mandatory, original preserved, new signed version linked, only the treating doctor, no access renewal', async () => {
  const v = await visit();
  await L.rpc(docA, 'hms_v5_draft_save', { p_id: v.appt, p_note: 'original text', p_base_version: 0 });
  await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true });
  const before = L.scalar(
    `select access_expires_at from hms.care_assignments where patient_id=(select patient_id from hms.appointments where id='${v.appt}')`,
  );
  assert.ok(
    !(await L.rpc(docA, 'hms_v5_amend', { p_id: v.appt, p_reason: '', p_note: 'x', p_base_version: 1 })).ok,
    'reason required',
  );
  assert.ok(
    L.isDenied(
      await L.rpc(docB, 'hms_v5_amend', {
        p_id: v.appt,
        p_reason: 'not mine to change',
        p_note: 'x',
        p_base_version: 1,
      }),
    ),
  );
  const am = await L.rpc(docA, 'hms_v5_amend', {
    p_id: v.appt,
    p_reason: 'dose corrected',
    p_note: 'amended text',
    p_base_version: 1,
  });
  assert.ok(am.ok && am.data.ok, am.message);
  const c = await ctx(v.appt);
  assert.equal(c.note.body, 'amended text');
  assert.equal(c.encounter.status, 'amended');
  const orig = c.versions.find((x) => x.version === 1);
  assert.equal(orig.body, 'original text', 'the signed original is preserved');
  const amended = c.versions.find((x) => x.version === 2);
  assert.deepEqual([amended.amendmentReason, amended.amendsVersion], ['dose corrected', 1]);
  assert.equal(
    L.scalar(
      `select access_expires_at from hms.care_assignments where patient_id=(select patient_id from hms.appointments where id='${v.appt}')`,
    ),
    before,
    'amending never renews chart access',
  );
  assert.equal(
    (await L.rpc(docA, 'hms_v5_amend', { p_id: v.appt, p_reason: 'stale', p_note: 'y', p_base_version: 1 }))
      .data.conflict,
    true,
  );
});

test("amendment after the access window needs the custodian's correction authorisation, and nothing else grants it", async () => {
  const v = await visit();
  await L.rpc(docA, 'hms_v5_draft_save', { p_id: v.appt, p_note: 'note', p_base_version: 0 });
  await L.rpc(docA, 'hms_v5_finalise', { p_id: v.appt, p_base_version: 1, p_attest: true });
  L.sql(
    `update hms.care_assignments set access_expires_at=now()-interval '1 minute' where patient_id=(select patient_id from hms.appointments where id='${v.appt}')`,
  );
  assert.ok(
    L.isDenied(
      await L.rpc(docA, 'hms_v5_amend', {
        p_id: v.appt,
        p_reason: 'late correction',
        p_note: 'z',
        p_base_version: 1,
      }),
    ),
  );
  assert.ok(
    L.isDenied(
      await L.rpc(custodianless, 'hms_v5_amend', {
        p_id: v.appt,
        p_reason: 'billing cannot',
        p_note: 'z',
        p_base_version: 1,
      }),
    ),
  );
});

test('prescription: void withdraws, supersede replaces atomically, content is kept, status is never "current" once withdrawn', async () => {
  const v = await visit();
  const rx1 = (await issue(v.appt)).data;
  assert.equal(rx1.current, true);
  const bad = await L.rpc(docA, 'hms_v5_rx_void', { p_rx: rx1.id, p_reason: '' });
  assert.ok(!bad.ok);
  assert.ok(L.isDenied(await L.rpc(docB, 'hms_v5_rx_void', { p_rx: rx1.id, p_reason: 'not my patient' })));
  const sup = await L.rpc(docA, 'hms_v5_rx_supersede', {
    p_rx: rx1.id,
    p_reason: 'wrong dose',
    p_items: [{ ...items[0], dose: '2 tabs' }],
    p_follow: null,
    p_release: true,
    p_attest: true,
  });
  assert.ok(sup.ok, sup.message);
  const old = L.one(
    `select status, superseded_by, status_reason from hms.prescriptions where id='${rx1.id}'`,
  );
  assert.deepEqual(
    [old.status, old.superseded_by, old.status_reason],
    ['superseded', sup.data.id, 'wrong dose'],
  );
  assert.equal(
    L.scalar(`select dose_text from hms.prescription_items where prescription_id='${rx1.id}'`),
    '1 tab',
    'original content retained',
  );
  assert.deepEqual([sup.data.current, sup.data.replacesId], [true, rx1.id]);
  assert.equal(
    L.scalar(
      `select count(*) from hms.prescriptions where encounter_id=(select encounter_id from hms.prescriptions where id='${rx1.id}') and status='signed'`,
    ),
    1,
    'exactly one current prescription',
  );
  assert.equal(
    (await L.rpc(docA, 'hms_v5_rx_void', { p_rx: rx1.id, p_reason: 'again' })).message,
    'INVALID_STATUS',
    'a replaced prescription cannot be voided',
  );
  const voided = await L.rpc(docA, 'hms_v5_rx_void', { p_rx: sup.data.id, p_reason: 'issued in error' });
  assert.ok(voided.ok && voided.data.status === 'void' && voided.data.current === false);
  assert.throws(
    () => L.sql(`update hms.prescriptions set status='signed' where id='${sup.data.id}'`),
    /IMMUTABLE_RECORD/,
  );
  assert.throws(
    () => L.sql(`update hms.prescriptions set status='void' where id='${rx1.id}'`),
    /IMMUTABLE_RECORD/,
  );
  // reception handover only works for an issued prescription
  const rh = await L.rpc(rec, 'hms_v4_rx_handover', { p_id: sup.data.id, p_method: 'printed' });
  assert.ok(!rh.ok, 'a withdrawn prescription cannot be handed over');
});

test("the patient sees withdrawn and replaced prescriptions labelled, without the doctor's reason; a correction notice is queued", async () => {
  const v = await visit();
  const rx = (await issue(v.appt)).data;
  const sup = await L.rpc(docA, 'hms_v5_rx_supersede', {
    p_rx: rx.id,
    p_reason: 'clinical correction detail',
    p_items: items,
    p_follow: null,
    p_release: true,
    p_attest: true,
  });
  assert.ok(sup.ok, sup.message);
  const mine = (await L.rpc(v.patient, 'hms_v3_patient_records', { p_slug: st.org1.slug })).data
    .prescriptions;
  const oldView = mine.find((x) => x.id === rx.id);
  assert.deepEqual(
    [oldView.status, oldView.current, oldView.supersededBy],
    ['superseded', false, sup.data.id],
  );
  assert.ok(!('statusReason' in oldView), "the doctor's reason is not shown to the patient");
  assert.equal(mine.find((x) => x.id === sup.data.id).current, true);
});

test('allergy status: not recorded, none known and known are distinct and shown to the authorised doctor only', async () => {
  const v = await visit();
  assert.equal((await ctx(v.appt)).allergies.status, 'not_recorded');
  assert.ok(
    (await L.rpc(docA, 'hms_v5_allergy_set', { p_id: v.appt, p_status: 'none_known', p_detail: null })).ok,
  );
  assert.equal((await ctx(v.appt)).allergies.status, 'none_known');
  assert.ok(
    (
      await L.rpc(docA, 'hms_v5_allergy_set', {
        p_id: v.appt,
        p_status: 'known',
        p_detail: 'Penicillin: rash',
      })
    ).ok,
  );
  const c = await ctx(v.appt);
  assert.deepEqual([c.allergies.status, c.allergies.items[0].detail], ['known', 'Penicillin: rash']);
  assert.ok(
    L.isDenied(
      await L.rpc(docB, 'hms_v5_allergy_set', { p_id: v.appt, p_status: 'none_known', p_detail: null }),
    ),
  );
  assert.ok(L.isDenied(await L.rpc(rec, 'hms_v5_consult_context', { p_id: v.appt })));
});
