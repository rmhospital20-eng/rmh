'use strict';
// DEFECT REPRODUCTIONS (Phase 0). Each test asserts the DESIRED behaviour from the approved decisions and
// the audit reports. They FAIL today by design: the failure is the evidence. Do not edit an assertion to make
// it pass; fix the application in a later, approved phase and the test turns green.
// Each title starts with the audit gap id it evidences. CI reports this suite separately (non-blocking).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { PROBES } = require('./spec/expected-access.cjs');

let st, pr, ctx;
let cursor = 0; // freeSlots() already skips booked slots
before(async () => {
  st = L.loadState();
  pr = {
    rec1: await L.signInAal2(st.users.reception1),
    docA: await L.signInAal2(st.users.doctorA),
    admin1: await L.signInAal2(st.users.admin1),
    svc: L.serviceClient(),
    pool: await Promise.all(st.poolKeys.slice(50, 60).map((k) => L.signIn(st.users[k]))),
  };
  ctx = await S.staffCtx(pr.rec1, st);
});
const slots = (doctor, n) => {
  const s = S.freeSlots(st.doctors[doctor], n, cursor);
  cursor += n;
  return s;
};
const mutationRejected = (stmt) => {
  try {
    L.script(`begin; ${stmt}; rollback;`);
  } catch {
    return true;
  }
  return false;
};

test('[G16/S-06] super_admin must not be able to list patients (no implicit patient/clinical access)', async () => {
  const probe = PROBES.find((p) => p.rpc === 'hms_staff_patients');
  // Phase 1B.2: the matrix no longer exempts admin1 (the defect is fixed); the assertion below is unchanged.
  assert.ok(!probe.knownDefects, 'the matrix must not exempt super_admin any more');
  const r = await L.rpc(pr.admin1, 'hms_staff_patients', {
    p_org: ctx.p_org,
    p_branch: ctx.p_branch,
    p_search: null,
  });
  assert.ok(L.isDenied(r), 'super_admin received patient demographics');
});

test('[G03/S-02] clinical, audit and ledger rows cannot be updated or deleted, even by the table owner', async () => {
  // set up one row of each kind through the application first
  const [s] = slots('doctorA', 1);
  const b = await S.book(pr.pool[0], st, { slot: s.id, name: 'QA Pool 50' });
  assert.ok(b.ok, b.message);
  await L.rpc(pr.rec1, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' });
  await L.rpc(pr.docA, 'hms_change_status', { p_id: b.data.id, p_status: 'in_consultation' });
  await L.rpc(pr.docA, 'hms_clinical_draft', { p_id: b.data.id, p_note: 'QA original note' });
  const rx = await L.rpc(pr.docA, 'hms_v3_issue_rx', {
    p_id: b.data.id,
    p_items: [
      { medicine: 'QA-Medicine', dose: '1 tab', frequency: 'od', duration: '3 days', instructions: '' },
    ],
    p_follow: null,
    p_release: true,
    p_attest: true,
  });
  assert.ok(rx.ok, rx.message);
  // Phase 1B: a payment row must exist for the payments assertion below (an UPDATE that matches no row proves nothing),
  // so this test no longer depends on earlier suites having captured one. The assertion itself is unchanged.
  if (Number(L.scalar(`select count(*) from hms.payments`)) === 0) {
    const [s2] = slots('doctorB', 1);
    const pay = await S.book(pr.pool[7], st, { slot: s2.id, name: 'QA Pool 57', payment: 'online' });
    assert.ok(pay.ok, pay.message);
    const uid = L.scalar(`select booking_user_id from hms.appointments where id='${pay.data.id}'`);
    const claim = await L.rpc(pr.svc, 'hms_claim_order', { p_user: uid, p_appointment: pay.data.id });
    const order = 'order_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
    await L.rpc(pr.svc, 'hms_attach_order', {
      p_invoice: claim.data.invoiceId,
      p_claim: claim.data.claim,
      p_order: order,
      p_amount: claim.data.amount,
    });
    const cap = await L.rpc(pr.svc, 'hms_capture_payment', {
      p_order: order,
      p_payment: 'pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14),
      p_amount: claim.data.amount,
      p_currency: 'INR',
      p_event: null,
      p_digest: null,
    });
    assert.ok(cap.ok, cap.message);
  }
  const tamperable = [
    ['clinical_notes', `update hms.clinical_notes set body='tampered'`],
    ['prescription_items', `update hms.prescription_items set dose_text='10 tabs'`],
    ['prescriptions', `update hms.prescriptions set status='void'`],
    [
      'audit_logs',
      `update hms.audit_logs set action='tampered' where id=(select min(id) from hms.audit_logs)`,
    ],
    ['audit_logs delete', `delete from hms.audit_logs where id=(select min(id) from hms.audit_logs)`],
    [
      'appointment_status_history',
      `update hms.appointment_status_history set to_status='completed' where id=(select min(id) from hms.appointment_status_history)`,
    ],
    ['payments', `update hms.payments set amount_paise=1 where id=(select id from hms.payments limit 1)`],
  ];
  const writable = tamperable.filter(([, stmt]) => !mutationRejected(stmt)).map(([n]) => n);
  assert.deepEqual(writable, [], 'these tables accept in-place modification');
});

test('[G01/CLN-1] a finished consultation can be finalised (signed) so colleagues can later see it', async () => {
  const sign =
    L.rows(`select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
    and proname like 'hms\\_%' and (proname ilike '%final%' or proname ilike '%sign%' or proname ilike '%amend%')`);
  assert.ok(sign.length > 0, 'no RPC exists that sets encounters.status / clinical_notes.signed_at');
  const ever = Number(L.scalar(`select count(*) from hms.encounters where status<>'draft'`));
  assert.ok(ever >= 0);
});

test('[G02/CLN-3] a wrongly issued prescription can be voided or superseded by its doctor', async () => {
  const fn =
    L.rows(`select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname like 'hms\\_%'
    and (prosrc ilike '%set status=''void''%' or prosrc ilike '%set status=''superseded''%') and prosrc ilike '%prescriptions%'`);
  assert.ok(fn.length > 0, 'no function transitions a signed prescription to void/superseded');
});

test('[G04/S-01] a forbidden call is recorded in the audit log as denied, with a request id', async () => {
  const before = Number(L.scalar(`select count(*) from hms.audit_logs where result<>'success'`));
  const r = await L.rpc(await L.signInAal2(st.users.reception1), 'hms_staff_audit', {
    p_org: ctx.p_org,
    p_branch: ctx.p_branch,
  });
  assert.ok(L.isDenied(r));
  assert.ok(
    Number(L.scalar(`select count(*) from hms.audit_logs where result<>'success'`)) > before,
    'denied attempt not audited',
  );
  assert.ok(
    Number(L.scalar(`select count(*) from hms.audit_logs where request_id is not null`)) > 0,
    'request_id is never populated',
  );
});

test('[G04/S-01] audit rows are tamper-evident (hash chain or equivalent)', async () => {
  const cols = L.rows(
    `select column_name from information_schema.columns where table_schema='hms' and table_name='audit_logs'`,
  ).map((c) => c.column_name);
  assert.ok(
    cols.some((c) => /hash|checksum|signature/i.test(c)),
    'no integrity column on audit_logs: ' + cols.join(','),
  );
});

test('[G08/PAT-1] online-registered patients carry date of birth and sex', async () => {
  const [s] = slots('doctorA', 1);
  const b = await S.book(pr.pool[1], st, { slot: s.id, name: 'QA Pool 51' });
  assert.ok(b.ok, b.message);
  const p = L.one(
    `select birth_date, gender from hms.patients where id=(select patient_id from hms.appointments where id='${b.data.id}')`,
  );
  assert.ok(p.birth_date && p.gender, 'online patient created with name only');
});

test('[G08/PAT-2] registering the same person twice (same phone and date of birth) is flagged or refused', async () => {
  const args = {
    ...ctx,
    p_name: 'QA Duplicate Person',
    p_phone: '+919000015555',
    p_birth: '1980-02-02',
    p_notice: S.NOTICE,
  };
  const a = await L.rpc(pr.rec1, 'hms_staff_register', args);
  const b = await L.rpc(pr.rec1, 'hms_staff_register', args);
  const n = Number(L.scalar(`select count(*) from hms.patients where full_name='QA Duplicate Person'`));
  assert.ok(a.ok);
  assert.ok(!b.ok || n === 1, `duplicate chart created silently (${n} patient rows)`);
});

test('[G06/APT-2] an expired hold is released by maintenance without any other traffic on that slot', async () => {
  const [s] = slots('doctorB', 1);
  const b = await S.book(pr.pool[2], st, { slot: s.id, name: 'QA Pool 52', payment: 'online' });
  assert.ok(b.ok, b.message);
  L.sql(`update hms.appointments set hold_expires_at = now() - interval '1 minute' where id='${b.data.id}'`);
  const m = await L.rpc(pr.svc, 'hms_v3_maintenance', { p_slug: st.org1.slug, p_branch: 'MAIN' });
  assert.ok(m.ok, m.message);
  assert.equal(
    L.scalar(`select status from hms.appointments where id='${b.data.id}'`),
    'expired',
    'stale hold still "held"',
  );
});

test('[G07] a walk-in can be queued without a fake appointment slot', async () => {
  const nullable = L.scalar(
    `select is_nullable from information_schema.columns where table_schema='hms' and table_name='appointments' and column_name='slot_id'`,
  );
  const queue = L.scalar(
    `select count(*) from information_schema.tables where table_schema='hms' and table_name in ('queue_entries','opd_queue')`,
  );
  assert.ok(
    nullable === 'YES' || Number(queue) > 0,
    'appointments.slot_id is NOT NULL and there is no queue table',
  );
});

test('[G14/FIN-4] a second capture on an already-paid order does not change what the patient sees', async () => {
  const [s] = slots('doctorB', 1);
  const c = pr.pool[3];
  const b = await S.book(c, st, { slot: s.id, name: 'QA Pool 53', payment: 'online' });
  assert.ok(b.ok, b.message);
  const uid = L.scalar(`select booking_user_id from hms.appointments where id='${b.data.id}'`);
  const claim = await L.rpc(pr.svc, 'hms_claim_order', { p_user: uid, p_appointment: b.data.id });
  const order = 'order_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
  await L.rpc(pr.svc, 'hms_attach_order', {
    p_invoice: claim.data.invoiceId,
    p_claim: claim.data.claim,
    p_order: order,
    p_amount: claim.data.amount,
  });
  const cap = (id) =>
    L.rpc(pr.svc, 'hms_capture_payment', {
      p_order: order,
      p_payment: id,
      p_amount: claim.data.amount,
      p_currency: 'INR',
      p_event: null,
      p_digest: null,
    });
  await cap('pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14));
  await cap('pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14));
  const mine = await L.rpc(c, 'hms_my_bookings', { p_slug: st.org1.slug });
  const row = mine.data.find((x) => x.id === b.data.id);
  assert.equal(
    row.paymentStatus,
    'paid',
    `patient now sees "${row.paymentStatus}" for a correctly paid visit`,
  );
});

test('[G15/S-04] a password-only attacker cannot self-enrol TOTP on a staff account and reach staff RPCs', async () => {
  // A staff account with a role but whose owner has not yet enrolled a factor (the onboarding window).
  const email = `newstaff-${randomUUID().slice(0, 6)}@qa.example.test`;
  const password = L.strongPassword();
  const created = await L.serviceClient().auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!created.error, created.error && created.error.message);
  const uid = created.data.user.id;
  const mem = randomUUID();
  L.script(`
    insert into hms.profiles(user_id,display_name) values ('${uid}','QA new staff');
    insert into hms.memberships(id,organization_id,user_id) values ('${mem}','${st.org1.id}','${uid}');
    insert into hms.membership_branches values ('${st.org1.id}','${mem}','${st.branches.main.id}');
    insert into hms.user_roles values ('${st.org1.id}','${mem}','${st.branches.main.id}','receptionist');`);
  const attacker = await L.signIn({ key: 'attacker', email, password }); // knows only the password
  const enr = await attacker.auth.mfa.enroll({ factorType: 'totp' });
  let reached = false;
  if (!enr.error) {
    const ch = await attacker.auth.mfa.challenge({ factorId: enr.data.id });
    const v = await attacker.auth.mfa.verify({
      factorId: enr.data.id,
      challengeId: ch.data.id,
      code: L.totp(enr.data.totp.secret),
    });
    if (!v.error)
      reached =
        (await L.rpc(attacker, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' })).data !==
        null;
  }
  assert.equal(
    reached,
    false,
    'password-only attacker obtained a staff context by enrolling their own authenticator',
  );
});

test('[G11/FIN-2] invoice numbers follow a human, financial-year sequence (format subject to accountant approval)', async () => {
  const n = L.scalar(`select invoice_number from hms.invoices order by created_at desc limit 1`);
  assert.match(n, /^INV-\d{4}-\d{6}$/, 'invoice number is ' + n);
});
