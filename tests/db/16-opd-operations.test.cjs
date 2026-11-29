'use strict';
// Phase 2 feature checks (kept small): patient identity and duplicates, search, walk-ins, the unified queue, completion
// through finalisation only, prescription drafts, correction notices, hold release, scheduling rules, follow-ups.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { newPatient, rand } = require('./fixtures.cjs');

let st, ORG, MAIN, rec, docA, docB, admin, billing;
const NOTICE = S.NOTICE;
const phone = () => `+9190002${String(Math.floor(Math.random() * 90000) + 10000)}`;
const reg = (args) =>
  L.rpc(rec, 'hms_v5_patient_register', { p_org: ORG, p_branch: MAIN, p_args: { notice: NOTICE, ...args } });
const register = async (name, extra = {}) => {
  const r = await reg({
    name,
    dobBasis: 'exact',
    birth: `${1950 + Math.floor(Math.random() * 50)}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`,
    sex: 'female',
    phone: phone(),
    ...extra,
  });
  assert.ok(r.ok && r.data.ok, JSON.stringify(r));
  return r.data;
};
const walkin = (patient, doctor, over = {}) =>
  L.rpc(rec, 'hms_v5_walkin_create', {
    p_org: ORG,
    p_branch: MAIN,
    p_patient: patient,
    p_doctor: doctor,
    p_request: randomUUID(),
    p_notice: NOTICE,
    p_check_in: true,
    ...over,
  });
const board = async (who, doctor) =>
  (
    await L.rpc(who, 'hms_v5_opd_board', {
      p_org: ORG,
      p_branch: MAIN,
      p_date: null,
      p_doctor: doctor ?? null,
    })
  ).data;
const qa = (who, entry, action, reason) =>
  L.rpc(who, 'hms_v5_queue_action', {
    p_org: ORG,
    p_branch: MAIN,
    p_entry: entry,
    p_action: action,
    p_reason: reason ?? null,
  });
const entryOf = (appt) =>
  L.one(
    `select id, token, state, priority, source, doctor_id from hms.queue_entries where appointment_id='${appt}'`,
  );

before(async () => {
  st = L.loadState();
  ORG = st.org1.id;
  MAIN = st.branches.main.id;
  rec = await L.signInAal2(st.users.reception1);
  docA = await L.signInAal2(st.users.doctorA);
  docB = await L.signInAal2(st.users.doctorB);
  admin = await L.signInAal2(st.users.admin1);
  billing = await L.signInAal2(st.users.billing1);
  // the test must not depend on the clock: working hours around the clock for these two doctors, removed afterwards
  L.script(`insert into hms.doctor_schedules(id,organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select gen_random_uuid(),'${ORG}','${st.doctors.doctorA}','${MAIN}',w,'00:00','23:59',30 from generate_series(0,6) w;
    insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select '${ORG}','${st.doctors.doctorB}','${MAIN}',w,'00:00','23:59',30 from generate_series(0,6) w;`);
});
after(() => {
  L.script(`delete from hms.doctor_schedules where organization_id='${ORG}' and start_local='00:00' and end_local='23:59';
    delete from hms.doctor_breaks; delete from hms.branch_holidays;
    update hms.doctor_branches set daily_limit=null, walkin_limit=null;
    update hms.hospital_settings set same_day_booking=true, booking_cutoff_minutes=60, walkin_daily_limit=20, queue_ordering='earlier_of';`);
});

test('D-6: online registration records date of birth and sex; the name-only function is retired', async () => {
  const patient = await newPatient('d6');
  const [slot] = S.freeSlots(st.doctors.doctorA, 1, 20);
  const b = await S.book(patient, st, {
    slot: slot.id,
    name: 'QA Online Identity',
    birth: '1992-03-04',
    sex: 'female',
  });
  assert.ok(b.ok, b.message);
  const p = L.one(
    `select birth_date, gender, dob_basis, registered_via from hms.patients where id=(select patient_id from hms.appointments where id='${b.data.id}')`,
  );
  assert.deepEqual(
    [p.birth_date, p.gender, p.dob_basis, p.registered_via],
    ['1992-03-04', 'female', 'exact', 'online'],
  );
  const old = await L.rpc(patient, 'hms_v4_book_self', {
    p_slug: st.org1.slug,
    p_branch: 'MAIN',
    p_slot: slot.id,
    p_name: 'x y',
    p_payment: 'hospital',
    p_request: randomUUID(),
    p_notice: NOTICE,
    p_adult: true,
    p_expected_fee: 0,
    p_policy: 1,
  });
  assert.ok(L.isDenied(old), 'name-only path closed');
});

test('registration: full demographics, estimated and unknown birth dates, guardian rule, no phone or e-mail required, MRN format', async () => {
  const full = await register('QA Full Patient', {
    email: 'qa.full@example.test',
    address: '12 Test Road',
    emergencyName: 'QA Contact',
    emergencyPhone: '+919000011111',
    phoneBelongsTo: 'family',
  });
  assert.match(full.mrn, /^PT-\d{6,}$/);
  const row = L.one(
    `select dob_basis, gender, address, emergency_contact_name from hms.patients where id='${full.id}'`,
  );
  assert.deepEqual(
    [row.dob_basis, row.gender, row.address, row.emergency_contact_name],
    ['exact', 'female', '12 Test Road', 'QA Contact'],
  );
  const est = await register('QA Estimated Age', {
    dobBasis: 'estimated',
    ageYears: 60,
    birth: undefined,
    phone: undefined,
  });
  assert.equal(L.one(`select dob_basis from hms.patients where id='${est.id}'`).dob_basis, 'estimated');
  const unk = await register('QA Unknown Birth', {
    dobBasis: 'unknown',
    birth: undefined,
    phone: undefined,
    sex: undefined,
  });
  const u = L.one(`select birth_date, gender from hms.patients where id='${unk.id}'`);
  assert.deepEqual([u.birth_date, u.gender], [null, 'unknown']);
  const minor = await reg({
    name: 'QA Child',
    dobBasis: 'exact',
    birth: new Date(Date.now() - 5 * 365 * 86400e3).toISOString().slice(0, 10),
  });
  assert.equal(minor.message, 'GUARDIAN_REQUIRED');
  const child = await register('QA Child With Guardian', {
    birth: new Date(Date.now() - 5 * 365 * 86400e3).toISOString().slice(0, 10),
    guardianName: 'QA Parent',
    guardianRelationship: 'parent',
  });
  assert.ok(child.id);
  assert.ok(
    L.isDenied(
      await L.rpc(docA, 'hms_v5_patient_register', {
        p_org: ORG,
        p_branch: MAIN,
        p_args: { name: 'No Right', notice: NOTICE },
      }),
    ),
  );
});

test('D-7: a duplicate is flagged, not silently created; a documented "different person" decision creates a review; shared phones are allowed', async () => {
  const num = phone();
  const first = await register('QA Dup Person', { birth: '1979-07-07', phone: num });
  const dup = await reg({ name: 'person  QA dup', dobBasis: 'exact', birth: '1979-07-07', phone: num });
  assert.equal(dup.data.ok, false, 'normalised name + birth date matches');
  assert.equal(dup.data.duplicates[0].mrn, first.mrn);
  assert.equal(
    L.scalar(`select count(*) from hms.patients where name_key=hms_private.name_key('QA Dup Person')`),
    1,
  );
  const noReason = await reg({
    name: 'QA Dup Person',
    dobBasis: 'exact',
    birth: '1979-07-07',
    phone: num,
    distinctReason: 'x',
  });
  assert.equal(noReason.data.ok, false, 'a reason of real length is required');
  const distinct = await reg({
    name: 'QA Dup Person',
    dobBasis: 'exact',
    birth: '1979-07-07',
    phone: num,
    distinctReason: 'father and son, same name',
  });
  assert.ok(distinct.data.ok, JSON.stringify(distinct));
  const rev = L.one(
    `select status, decided_by, candidate_ids from hms.patient_duplicate_reviews where patient_id='${distinct.data.id}'`,
  );
  assert.deepEqual(
    [rev.status, rev.decided_by, rev.candidate_ids.length],
    ['open', st.users.reception1.id, 1],
  );
  const family = await reg({
    name: 'QA Another Relative',
    dobBasis: 'exact',
    birth: '2001-01-01',
    phone: num,
    phoneBelongsTo: 'family',
  });
  assert.ok(
    family.data.ok && family.data.sharedPhone.length >= 1,
    'a family member sharing the number is registered, with the sharing noted',
  );
  assert.equal(
    L.scalar(`select count(*) from hms.patients where id in ('${first.id}','${distinct.data.id}')`),
    2,
    'nothing was merged',
  );
  // legacy reception function: second identical registration is refused
  const args = {
    p_org: ORG,
    p_branch: MAIN,
    p_name: 'QA Legacy Twin',
    p_phone: phone(),
    p_birth: '1980-02-02',
    p_notice: NOTICE,
  };
  assert.ok((await L.rpc(rec, 'hms_staff_register', args)).ok);
  assert.equal((await L.rpc(rec, 'hms_staff_register', args)).message, 'DUPLICATE_PATIENT');
  const list = await L.rpc(rec, 'hms_v5_duplicate_reviews', { p_org: ORG, p_branch: MAIN });
  assert.ok(list.ok && list.data.some((r) => r.status === 'open'));
});

test('search: MRN, phone, name, birth date and booking reference; masked phone; no clinical fields; reception only', async () => {
  const num = phone();
  const p = await register('QA Searchable Sita', { birth: '1991-09-09', phone: num });
  const q = async (text) =>
    (await L.rpc(rec, 'hms_v5_patient_search', { p_org: ORG, p_branch: MAIN, p_q: text })).data.map(
      (x) => x.mrn,
    );
  assert.ok((await q(p.mrn)).includes(p.mrn), 'MRN');
  assert.ok((await q(num)).includes(p.mrn), 'full mobile number');
  assert.ok((await q(num.slice(-7))).includes(p.mrn), 'part of the number');
  assert.ok((await q('sita qa')).includes(p.mrn), 'name, any word order');
  assert.ok((await q('1991-09-09')).includes(p.mrn), 'date of birth');
  const w = await walkin(p.id, st.doctors.doctorA, { p_check_in: false });
  assert.ok((await q(w.data.reference)).includes(p.mrn), 'booking reference');
  const r = (await L.rpc(rec, 'hms_v5_patient_search', { p_org: ORG, p_branch: MAIN, p_q: p.mrn })).data[0];
  assert.match(r.phoneHint, /^••••\d{4}$/);
  assert.deepEqual(
    Object.keys(r).filter((k) => /note|diagnos|prescription|allerg|history/i.test(k)),
    [],
  );
  assert.ok(
    L.isDenied(await L.rpc(docA, 'hms_v5_patient_search', { p_org: ORG, p_branch: MAIN, p_q: p.mrn })),
    'a doctor uses the care workspace, not the registry search',
  );
});

test('walk-in: no online slot, own reference, doctor token OPD-nnn, queue entry, fee invoice, duplicate and unavailability refused', async () => {
  const p = await register('QA Walkin One');
  const w = await walkin(p.id, st.doctors.doctorA);
  assert.ok(w.ok, w.message);
  assert.match(w.data.reference, /^BK-/);
  assert.match(w.data.queue.tokenLabel, /^OPD-\d{3}$/);
  const a = L.one(
    `select a.source, a.status, s.kind, s.enabled, i.total_paise from hms.appointments a join hms.appointment_slots s on s.id=a.slot_id join hms.invoices i on i.appointment_id=a.id where a.id='${w.data.id}'`,
  );
  assert.deepEqual([a.source, a.status, a.kind, a.enabled], ['walk_in', 'checked_in', 'walk_in', false]);
  assert.ok(
    a.total_paise > 0,
    'the consultation fee is on an invoice (payment through the existing billing workflow)',
  );
  assert.equal(entryOf(w.data.id).state, 'waiting');
  assert.equal(
    L.scalar(`select count(*) from hms.appointment_slots where kind='walk_in' and enabled`),
    0,
    'walk-in anchors are never offered',
  );
  assert.equal((await walkin(p.id, st.doctors.doctorA)).message, 'DUPLICATE_VISIT');
  const same = randomUUID();
  const p2 = await register('QA Walkin Idem');
  const x = await walkin(p2.id, st.doctors.doctorB, { p_request: same });
  const y = await walkin(p2.id, st.doctors.doctorB, { p_request: same });
  assert.equal(x.data.id, y.data.id, 'the same request id never creates a second visit');
  L.sql(
    `insert into hms.doctor_leaves(organization_id,doctor_id,branch_id,starts_at,ends_at) values ('${ORG}','${st.doctors.doctorB}','${MAIN}',now()-interval '1 hour',now()+interval '1 hour')`,
  );
  const p3 = await register('QA Walkin Leave');
  assert.equal((await walkin(p3.id, st.doctors.doctorB)).message, 'DOCTOR_UNAVAILABLE');
  L.sql(`delete from hms.doctor_leaves where doctor_id='${st.doctors.doctorB}'`);
  assert.ok(
    L.isDenied(
      await L.rpc(docA, 'hms_v5_walkin_create', {
        p_org: ORG,
        p_branch: MAIN,
        p_patient: p3.id,
        p_doctor: st.doctors.doctorA,
        p_request: randomUUID(),
        p_notice: NOTICE,
        p_check_in: true,
      }),
    ),
    'doctors do not create walk-ins',
  );
});

test('tokens: per doctor, per local day, unique and contiguous under 8 parallel check-ins; capacity limit is enforced', async () => {
  const patients = await Promise.all(Array.from({ length: 8 }, (_, i) => register('QA Token ' + i + rand())));
  const results = await Promise.all(patients.map((p) => walkin(p.id, st.doctors.doctorA)));
  assert.ok(
    results.every((r) => r.ok),
    JSON.stringify(results.find((r) => !r.ok)),
  );
  const tokens = results.map((r) => r.data.queue.token).sort((a, b) => a - b);
  assert.equal(new Set(tokens).size, 8);
  assert.equal(tokens[7] - tokens[0], 7, 'contiguous');
  const dayTokens = L.rows(
    `select doctor_id, count(*) n, count(distinct token) d from hms.queue_entries group by 1`,
  );
  assert.ok(
    dayTokens.every((r) => Number(r.n) === Number(r.d)),
    'no duplicate token for any doctor',
  );
  L.sql(`update hms.doctor_branches set walkin_limit=1 where doctor_id='${st.doctors.doctorB}'`);
  const loadB = Number(
    L.scalar(
      `select hms_private.doctor_day_load('${ORG}','${MAIN}','${st.doctors.doctorB}',(now() at time zone 'Asia/Kolkata')::date,true)`,
    ),
  );
  L.sql(`update hms.doctor_branches set walkin_limit=${loadB} where doctor_id='${st.doctors.doctorB}'`);
  const p = await register('QA Over Capacity');
  assert.equal((await walkin(p.id, st.doctors.doctorB)).message, 'CAPACITY_REACHED');
  L.sql(`update hms.doctor_branches set walkin_limit=null where doctor_id='${st.doctors.doctorB}'`);
});

test('queue: call next by priority then order, doctor-set priority with a reason, skip, requeue, start, no-show, cancel; each actor limited to their rights', async () => {
  const mk = async (n) =>
    (await walkin((await register('QA Queue ' + n + rand())).id, st.doctors.doctorA)).data;
  const a = await mk('a'),
    b = await mk('b'),
    c = await mk('c');
  // earlier entries from other tests may still be waiting: work with the three just created
  L.sql(
    `update hms.queue_entries set state='completed' where doctor_id='${st.doctors.doctorA}' and appointment_id not in ('${a.id}','${b.id}','${c.id}') and state in ('waiting','requeued','called','skipped')`,
  );
  const ea = entryOf(a.id),
    eb = entryOf(b.id),
    ec = entryOf(c.id);
  assert.ok(
    L.isDenied(
      await L.rpc(docA, 'hms_v5_queue_priority', {
        p_org: ORG,
        p_branch: MAIN,
        p_entry: ec.id,
        p_level: 2,
        p_reason: '',
      }),
    ) ||
      (
        await L.rpc(docA, 'hms_v5_queue_priority', {
          p_org: ORG,
          p_branch: MAIN,
          p_entry: ec.id,
          p_level: 2,
          p_reason: '',
        })
      ).ok === false,
    'a reason is required',
  );
  assert.ok(
    L.isDenied(
      await L.rpc(rec, 'hms_v5_queue_priority', {
        p_org: ORG,
        p_branch: MAIN,
        p_entry: ec.id,
        p_level: 2,
        p_reason: 'reception cannot set clinical priority',
      }),
    ),
  );
  assert.ok(
    (
      await L.rpc(docA, 'hms_v5_queue_priority', {
        p_org: ORG,
        p_branch: MAIN,
        p_entry: ec.id,
        p_level: 2,
        p_reason: 'chest pain on arrival',
      })
    ).ok,
  );
  const n1 = (
    await L.rpc(docA, 'hms_v5_queue_call_next', { p_org: ORG, p_branch: MAIN, p_doctor: st.doctors.doctorA })
  ).data;
  assert.equal(n1.entryId, ec.id, 'the doctor-prioritised patient is called first');
  assert.equal(
    (
      await L.rpc(docA, 'hms_v5_queue_call_next', {
        p_org: ORG,
        p_branch: MAIN,
        p_doctor: st.doctors.doctorA,
      })
    ).data.alreadyCalled,
    true,
    'no second call while one is pending',
  );
  assert.ok(
    L.isDenied(
      await L.rpc(docB, 'hms_v5_queue_call_next', {
        p_org: ORG,
        p_branch: MAIN,
        p_doctor: st.doctors.doctorA,
      }),
    ),
    'another doctor cannot work this queue',
  );
  assert.ok((await qa(rec, ec.id, 'recall')).ok);
  assert.ok(!(await qa(rec, ec.id, 'skip')).ok, 'skip needs a reason');
  assert.ok((await qa(rec, ec.id, 'skip', 'not in waiting area')).ok);
  assert.ok((await qa(rec, ec.id, 'requeue', 'returned')).ok);
  assert.equal(L.one(`select state from hms.queue_entries where id='${ec.id}'`).state, 'requeued');
  const n2 = (
    await L.rpc(docA, 'hms_v5_queue_call_next', { p_org: ORG, p_branch: MAIN, p_doctor: st.doctors.doctorA })
  ).data;
  assert.equal(n2.entryId, ec.id, 'priority still outranks the earlier arrivals');
  assert.ok(
    L.isDenied(await qa(rec, ec.id, 'start')) || !(await qa(rec, ec.id, 'start')).ok,
    'reception cannot start a consultation',
  );
  assert.ok((await qa(docA, ec.id, 'start')).ok);
  const bd = await board(docA, st.doctors.doctorA);
  assert.equal(bd.entries.find((e) => e.id === ec.id).state, 'in_consultation');
  assert.equal(L.one(`select status from hms.appointments where id='${c.id}'`).status, 'in_consultation');
  assert.ok((await qa(rec, eb.id, 'no_show', 'left the hospital')).ok);
  assert.equal(L.one(`select status from hms.appointments where id='${b.id}'`).status, 'no_show');
  assert.ok((await qa(rec, ea.id, 'cancel', 'patient decided not to wait')).ok);
  assert.equal(L.one(`select state from hms.queue_entries where id='${ea.id}'`).state, 'cancelled');
  assert.ok(L.rows(`select 1 from hms.queue_events where entry_id='${ec.id}'`).length >= 5, 'history kept');
  assert.ok(
    !JSON.stringify(bd).match(/diagnos|prescription|note\b/i),
    'the board carries no clinical content',
  );
  // completion is finalisation only
  const done = await L.rpc(docA, 'hms_change_status', { p_id: c.id, p_status: 'completed' });
  assert.ok(!done.ok, 'the old status route can no longer complete a visit');
  assert.ok(
    (await L.rpc(docA, 'hms_v5_draft_save', { p_id: c.id, p_note: 'queue visit note', p_base_version: 0 }))
      .data.ok,
  );
  assert.ok(
    (await L.rpc(docA, 'hms_v5_finalise', { p_id: c.id, p_base_version: 1, p_attest: true })).data.ok,
  );
  assert.equal(L.one(`select state from hms.queue_entries where id='${ec.id}'`).state, 'completed');
  assert.equal(L.one(`select status from hms.appointments where id='${c.id}'`).status, 'completed');
});

test('transfer: an unpaid walk-in moves to another doctor with a new token and history; a paid one is refused', async () => {
  const p = await register('QA Transfer ' + rand());
  const w = (await walkin(p.id, st.doctors.doctorA)).data;
  const e = entryOf(w.id);
  const t = await L.rpc(rec, 'hms_v5_queue_transfer', {
    p_org: ORG,
    p_branch: MAIN,
    p_entry: e.id,
    p_target: st.doctors.doctorB,
    p_reason: 'wrong department',
    p_request: randomUUID(),
    p_notice: NOTICE,
  });
  assert.ok(t.ok, t.message);
  assert.equal(L.one(`select state from hms.queue_entries where id='${e.id}'`).state, 'cancelled');
  assert.equal(entryOf(t.data.id).doctor_id, st.doctors.doctorB);
  const p2 = await register('QA Transfer Paid ' + rand());
  const w2 = (await walkin(p2.id, st.doctors.doctorA)).data;
  assert.ok((await L.rpc(billing, 'hms_collect_offline', { p_id: w2.id, p_method: 'cash' })).ok);
  const bad = await L.rpc(rec, 'hms_v5_queue_transfer', {
    p_org: ORG,
    p_branch: MAIN,
    p_entry: entryOf(w2.id).id,
    p_target: st.doctors.doctorB,
    p_reason: 'wrong doctor',
    p_request: randomUUID(),
    p_notice: NOTICE,
  });
  assert.equal(bad.message, 'PAID_TRANSFER');
});

test('prescription drafts: saved on the server, resumable, version-protected, private, consumed on issue', async () => {
  const p = await register('QA Draft ' + rand());
  const w = (await walkin(p.id, st.doctors.doctorA)).data;
  assert.ok((await qa(docA, entryOf(w.id).id, 'start')).ok);
  const items = [
    { medicine: 'QA-Draft-Med', dose: '1', frequency: 'od', duration: '3 days', instructions: '' },
  ];
  assert.equal((await L.rpc(docA, 'hms_v5_rxdraft_get', { p_id: w.id })).data.exists, false);
  assert.ok(
    (
      await L.rpc(docA, 'hms_v5_rxdraft_save', {
        p_id: w.id,
        p_items: items,
        p_follow: null,
        p_release: true,
        p_base_version: 0,
      })
    ).data.ok,
  );
  const resumed = (await L.rpc(await L.signInAal2(st.users.doctorA), 'hms_v5_rxdraft_get', { p_id: w.id }))
    .data;
  assert.deepEqual(
    [resumed.exists, resumed.version, resumed.items[0].medicine],
    [true, 1, 'QA-Draft-Med'],
    'a new sign-in resumes the draft',
  );
  const stale = (
    await L.rpc(docA, 'hms_v5_rxdraft_save', {
      p_id: w.id,
      p_items: [],
      p_follow: null,
      p_release: false,
      p_base_version: 0,
    })
  ).data;
  assert.deepEqual([stale.ok, stale.conflict, stale.currentVersion], [false, true, 1]);
  assert.ok(L.isDenied(await L.rpc(docB, 'hms_v5_rxdraft_get', { p_id: w.id })), 'only the treating doctor');
  assert.equal(
    L.scalar(
      `select count(*) from hms.prescriptions r join hms.encounters e on e.id=r.encounter_id where e.appointment_id='${w.id}'`,
    ),
    0,
    'a draft is not a prescription',
  );
  const issued = await L.rpc(docA, 'hms_v3_issue_rx', {
    p_id: w.id,
    p_items: items,
    p_follow: null,
    p_release: true,
    p_attest: true,
  });
  assert.ok(issued.ok, issued.message);
  assert.equal(L.scalar(`select count(*) from hms.prescription_drafts where appointment_id='${w.id}'`), 0);
});

test('correction notices: persistent in-app notice without any notification preference, acknowledgement, staff follow-up after a day', async () => {
  const patient = await newPatient('notice');
  const [slot] = S.freeSlots(st.doctors.doctorA, 1, 30);
  const b = await S.book(patient, st, { slot: slot.id, name: 'QA Notice Patient' });
  assert.ok(b.ok, b.message);
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' })).ok);
  assert.ok((await L.rpc(docA, 'hms_change_status', { p_id: b.data.id, p_status: 'in_consultation' })).ok);
  const items = [{ medicine: 'QA-N', dose: '1', frequency: 'od', duration: '2 d', instructions: '' }];
  const rx = (
    await L.rpc(docA, 'hms_v3_issue_rx', {
      p_id: b.data.id,
      p_items: items,
      p_follow: null,
      p_release: true,
      p_attest: true,
    })
  ).data;
  const sup = await L.rpc(docA, 'hms_v5_rx_supersede', {
    p_rx: rx.id,
    p_reason: 'dose corrected',
    p_items: [{ ...items[0], dose: '2' }],
    p_follow: null,
    p_release: true,
    p_attest: true,
  });
  assert.ok(sup.ok, sup.message);
  const rec1 = (await L.rpc(patient, 'hms_v3_patient_records', { p_slug: st.org1.slug })).data;
  assert.equal(rec1.notices.length, 1);
  assert.deepEqual(
    [
      rec1.notices[0].kind,
      rec1.notices[0].acknowledgedAt,
      rec1.notices[0].prescriptionVersion,
      rec1.notices[0].replacementVersion,
    ],
    ['prescription_replaced', null, 1, 2],
  );
  assert.ok(
    !JSON.stringify(rec1.notices).includes('dose corrected'),
    'no clinical reason text in the notice',
  );
  assert.equal(
    (await L.rpc(rec, 'hms_v5_notice_followups', { p_org: ORG, p_branch: MAIN })).data.some(
      (n) => n.id === rec1.notices[0].id,
    ),
    false,
    'not yet due',
  );
  L.sql(
    `update hms.patient_notices set created_at=now()-interval '25 hours' where id='${rec1.notices[0].id}'`,
  );
  const due = (await L.rpc(rec, 'hms_v5_notice_followups', { p_org: ORG, p_branch: MAIN })).data.find(
    (n) => n.id === rec1.notices[0].id,
  );
  assert.ok(due && due.mrn && 'phone' in due, 'staff can see which correction is unacknowledged');
  assert.ok(
    (
      await L.rpc(rec, 'hms_v5_notice_followup_log', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: due.id,
        p_note: 'called, no answer',
      })
    ).ok,
  );
  assert.ok(
    L.isDenied(
      await L.rpc(await newPatient('other'), 'hms_v5_notice_ack', { p_slug: st.org1.slug, p_id: due.id }),
    ),
    'another patient cannot acknowledge',
  );
  assert.ok((await L.rpc(patient, 'hms_v5_notice_ack', { p_slug: st.org1.slug, p_id: due.id })).ok);
  assert.equal(
    (await L.rpc(rec, 'hms_v5_notice_followups', { p_org: ORG, p_branch: MAIN })).data.some(
      (n) => n.id === due.id,
    ),
    false,
  );
  const after = (await L.rpc(patient, 'hms_v3_patient_records', { p_slug: st.org1.slug })).data;
  assert.ok(after.notices[0].acknowledgedAt);
  assert.deepEqual(after.prescriptions.map((x) => [x.version, x.status, x.current]).sort(), [
    [1, 'superseded', false],
    [2, 'signed', true],
  ]);
});

test('D-9: maintenance releases expired unpaid holds, is idempotent, and never touches paid or confirmed visits', async () => {
  const [s1, s2] = S.freeSlots(st.doctors.doctorB, 2, 40);
  const payer = await newPatient('hold');
  const held = await S.book(payer, st, { slot: s1.id, name: 'QA Hold Patient', payment: 'online' });
  assert.ok(held.ok, held.message);
  const keeper = await newPatient('keep');
  const kept = await S.book(keeper, st, { slot: s2.id, name: 'QA Kept Patient' });
  L.sql(`update hms.appointments set hold_expires_at=now()-interval '1 minute' where id='${held.data.id}'`);
  const svc = L.serviceClient();
  assert.ok((await L.rpc(svc, 'hms_v3_maintenance', { p_slug: st.org1.slug, p_branch: 'MAIN' })).ok);
  assert.equal(L.one(`select status from hms.appointments where id='${held.data.id}'`).status, 'expired');
  assert.equal(L.one(`select status from hms.appointments where id='${kept.data.id}'`).status, 'confirmed');
  const hist = Number(
    L.scalar(
      `select count(*) from hms.appointment_status_history where appointment_id='${held.data.id}' and to_status='expired'`,
    ),
  );
  assert.ok((await L.rpc(svc, 'hms_v3_maintenance', { p_slug: st.org1.slug, p_branch: 'MAIN' })).ok);
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.appointment_status_history where appointment_id='${held.data.id}' and to_status='expired'`,
      ),
    ),
    hist,
    'no double release',
  );
  const again = await S.book(await newPatient('hold2'), st, { slot: s1.id, name: 'QA Hold Second' });
  assert.ok(again.ok, 'the released slot can be booked again: ' + again.message);
});

test('scheduling: a holiday or break that would hit booked visits is refused with the list; otherwise unbooked slots are switched off; online rules apply', async () => {
  const [slot] = S.freeSlots(st.doctors.doctorA, 1, 50);
  const pat = await newPatient('sched');
  const bk = await S.book(pat, st, { slot: slot.id, name: 'QA Sched Patient' });
  assert.ok(bk.ok, bk.message);
  const day = L.scalar(
    `select (starts_at at time zone 'Asia/Kolkata')::date from hms.appointment_slots where id='${slot.id}'`,
  );
  const blocked = await L.rpc(admin, 'hms_v5_holiday_add', {
    p_org: ORG,
    p_branch: MAIN,
    p_date: day,
    p_label: 'QA holiday',
  });
  assert.equal(blocked.data.ok, false);
  assert.ok(
    blocked.data.conflicts.some((c) => c.id === bk.data.id),
    'the booked visit is listed, not deleted',
  );
  assert.equal(L.one(`select status from hms.appointments where id='${bk.data.id}'`).status, 'confirmed');
  const [free] = S.freeSlots(st.doctors.doctorB, 1, 60);
  const fday = L.scalar(
    `select (starts_at at time zone 'Asia/Kolkata')::date from hms.appointment_slots where id='${free.id}'`,
  );
  const ok = await L.rpc(admin, 'hms_v5_holiday_add', {
    p_org: ORG,
    p_branch: MAIN,
    p_date: fday,
    p_label: 'QA free holiday',
  });
  if (ok.data.ok) {
    assert.equal(L.one(`select enabled from hms.appointment_slots where id='${free.id}'`).enabled, false);
    const hid = L.one(`select id from hms.branch_holidays where on_date='${fday}'`).id;
    assert.ok((await L.rpc(admin, 'hms_v5_holiday_remove', { p_org: ORG, p_branch: MAIN, p_id: hid })).ok);
    assert.equal(L.one(`select enabled from hms.appointment_slots where id='${free.id}'`).enabled, true);
  }
  assert.ok(
    L.isDenied(
      await L.rpc(rec, 'hms_v5_holiday_add', {
        p_org: ORG,
        p_branch: MAIN,
        p_date: fday,
        p_label: 'reception cannot',
      }),
    ),
  );
  L.sql(`update hms.hospital_settings set booking_cutoff_minutes=1440 where organization_id='${ORG}'`);
  const tomorrow = L.scalar(`select (now() at time zone 'Asia/Kolkata')::date`);
  const offered = (
    await L.rpc(await L.signIn(st.users.pA), 'hms_available_slots', {
      p_slug: st.org1.slug,
      p_branch: 'MAIN',
      p_doctor: st.doctors.doctorA,
      p_date: tomorrow,
    })
  ).data;
  assert.ok(
    offered.every((x) => new Date(x.startsAt) > new Date(Date.now() + 1440 * 60000)),
    'slots inside the cut-off are not offered',
  );
  L.sql(`update hms.hospital_settings set booking_cutoff_minutes=60 where organization_id='${ORG}'`);
  const set = await L.rpc(admin, 'hms_v5_schedule_overview', { p_org: ORG, p_branch: MAIN });
  assert.ok(set.ok && set.data.doctors.length >= 2 && 'queueOrdering' in set.data.settings);
});

test('follow-up: reception books the same doctor for a finalised visit; inside the window it carries no consultation fee', async () => {
  const p = await register('QA Follow ' + rand());
  const w = (await walkin(p.id, st.doctors.doctorA)).data;
  assert.ok((await qa(docA, entryOf(w.id).id, 'start')).ok);
  assert.ok(
    (await L.rpc(docA, 'hms_v5_draft_save', { p_id: w.id, p_note: 'follow-up test', p_base_version: 0 })).data
      .ok,
  );
  assert.ok(
    (await L.rpc(docA, 'hms_v5_finalise', { p_id: w.id, p_base_version: 1, p_attest: true })).data.ok,
  );
  const [slot] = S.freeSlots(st.doctors.doctorA, 1, 70);
  const f = await L.rpc(rec, 'hms_v5_followup_book', {
    p_org: ORG,
    p_branch: MAIN,
    p_from: w.id,
    p_slot: slot.id,
    p_request: randomUUID(),
    p_notice: NOTICE,
  });
  assert.ok(f.ok, f.message);
  const row = L.one(`select a.source, a.fee_paise from hms.appointments a where a.id='${f.data.id}'`);
  assert.deepEqual([row.source, Number(row.fee_paise)], ['follow_up', 0]);
  const [other] = S.freeSlots(st.doctors.doctorB, 1, 70);
  assert.equal(
    (
      await L.rpc(rec, 'hms_v5_followup_book', {
        p_org: ORG,
        p_branch: MAIN,
        p_from: w.id,
        p_slot: other.id,
        p_request: randomUUID(),
        p_notice: NOTICE,
      })
    ).message,
    'INVALID_REQUEST',
    'follow-up is with the same doctor',
  );
});
