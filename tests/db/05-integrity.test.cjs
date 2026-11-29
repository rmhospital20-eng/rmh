'use strict';
// Data-integrity guarantees that the schema/RPCs are expected to hold today (regression baseline).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');

let st, pr, pool;
let cursor = 40;
const slots = (doctor, n) => {
  const s = S.freeSlots(st.doctors[doctor], n, cursor);
  cursor += n;
  return s;
};
const sqlFails = (stmt) => {
  try {
    L.script(`begin; ${stmt}; rollback;`);
  } catch (e) {
    return String(e.message);
  }
  return null;
};

before(async () => {
  st = L.loadState();
  pr = {
    rec1: await L.signInAal2(st.users.reception1),
    admin1: await L.signInAal2(st.users.admin1),
    svc: L.serviceClient(),
  };
  pool = await Promise.all(st.poolKeys.slice(40, 60).map((k) => L.signIn(st.users[k])));
});

test('database itself refuses overlapping slots for one doctor and a second live appointment on one slot', async () => {
  const [s] = slots('doctorA', 1);
  const dup =
    sqlFails(`insert into hms.appointment_slots(organization_id,branch_id,doctor_id,starts_at,ends_at)
    select organization_id,branch_id,doctor_id,starts_at + interval '5 minutes',ends_at + interval '5 minutes' from hms.appointment_slots where id='${s.id}'`);
  assert.match(dup || '', /exclusion|conflicting key/i, 'overlapping slot was accepted');
  const b = await S.book(pool[0], st, { slot: s.id, name: 'QA Pool 40' });
  assert.ok(b.ok, b.message);
  const second =
    sqlFails(`insert into hms.appointments(organization_id,branch_id,doctor_id,patient_id,slot_id,reference,status,source,fee_paise)
    select organization_id,branch_id,doctor_id,patient_id,slot_id,'BK-FORGED1','confirmed','staff',0 from hms.appointments where id='${b.data.id}'`);
  assert.match(
    second || '',
    /one_live_appointment_per_slot|duplicate key/i,
    'second live appointment accepted for one slot',
  );
});

test('fee is priced by the server: wrong expected fee is rejected and leaves no partial rows', async () => {
  const [s] = slots('doctorA', 1);
  const c = pool[1];
  const before = Number(L.scalar(`select count(*) from hms.patients`));
  const r = await S.book(c, st, { slot: s.id, name: 'QA Pool 41', fee: 100 });
  assert.ok(!r.ok && r.message === 'FEE_CHANGED', r.message);
  assert.equal(
    Number(L.scalar(`select count(*) from hms.patients`)),
    before,
    'FEE_CHANGED left an orphan patient',
  );
  const uid = st.users[st.poolKeys[41]].id;
  assert.equal(Number(L.scalar(`select count(*) from hms.patient_owners where user_id='${uid}'`)), 0);
  assert.equal(Number(L.scalar(`select count(*) from hms.consent_records where recorded_by='${uid}'`)), 0);
  const stale = await S.book(c, st, { slot: s.id, name: 'QA Pool 41', policy: 999 });
  assert.ok(!stale.ok && stale.message === 'POLICY_CHANGED', stale.message);
});

test('booking limits: a 4th active upcoming online booking for one account is refused', async () => {
  const c = pool[2];
  const sl = slots('doctorB', 4);
  const out = [];
  for (const s of sl) out.push(await S.book(c, st, { slot: s.id, name: 'QA Pool 42' }));
  assert.equal(out.filter((o) => o.ok).length, 3, JSON.stringify(out.map((o) => o.ok || o.message)));
  assert.equal(out[3].message, 'BOOKING_LIMIT');
});

test('name mismatch on a second booking is refused (one verified account = one patient)', async () => {
  const c = pool[3];
  const [a, b] = slots('doctorB', 2);
  assert.ok((await S.book(c, st, { slot: a.id, name: 'QA Pool 43' })).ok);
  const r = await S.book(c, st, { slot: b.id, name: 'Someone Else' });
  assert.equal(r.message, 'PATIENT_NAME_MISMATCH');
});

test('reschedule keeps the booking reference and invoice; old slot is released', async () => {
  const c = pool[4];
  const [a, b] = slots('doctorA', 2);
  const bk = await S.book(c, st, { slot: a.id, name: 'QA Pool 44' });
  assert.ok(bk.ok, bk.message);
  const mv = await L.rpc(c, 'hms_v3_reschedule', { p_id: bk.data.id, p_slot: b.id });
  assert.ok(mv.ok, mv.message);
  assert.equal(mv.data.reference, bk.data.reference);
  assert.equal(Number(L.scalar(`select count(*) from hms.invoices where appointment_id='${bk.data.id}'`)), 1);
  const free = S.freeSlots(st.doctors.doctorA, 500, 0).some((x) => x.id === a.id);
  assert.ok(free, 'old slot not released');
});

test('cancellation quote arithmetic is exact in integer paise and the ledger constraint holds', async () => {
  const ctx = await S.staffCtx(pr.admin1, st);
  const setPolicy = async (fee, hours) => {
    const v = await S.policyVersion(st);
    const r = await L.rpc(pr.admin1, 'hms_v4_policy_set', {
      ...ctx,
      p_fee: fee,
      p_hours: hours,
      p_expected: v,
    });
    assert.ok(r.ok, r.message);
  };
  const cases = [
    { fee: 10000, hours: 720, expect: { deduction: 10000, refund: 40000 } },
    { fee: 60000, hours: 720, expect: { deduction: 50000, refund: 0 } }, // fee larger than paid: capped at paid
    { fee: 10000, hours: 0, expect: { deduction: 0, refund: 50000 } }, // free window covers the visit
    { fee: 50000, hours: 720, expect: { deduction: 50000, refund: 0 } }, // fee equals paid
  ];
  try {
    for (let i = 0; i < cases.length; i++) {
      const c = pool[5 + i];
      await setPolicy(cases[i].fee, cases[i].hours);
      const [sl] = slots('doctorB', 1);
      const bk = await S.book(c, st, { slot: sl.id, name: `QA Pool ${45 + i}`, payment: 'online' });
      assert.ok(bk.ok, bk.message);
      const uid = L.scalar(`select booking_user_id from hms.appointments where id='${bk.data.id}'`);
      const claim = await L.rpc(pr.svc, 'hms_claim_order', { p_user: uid, p_appointment: bk.data.id });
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
      const q = await L.rpc(c, 'hms_v4_cancel_quote', { p_id: bk.data.id });
      assert.ok(q.ok && q.data.eligible, JSON.stringify(q));
      assert.equal(q.data.paidPaise, 50000);
      assert.equal(q.data.deductionPaise, cases[i].expect.deduction, `case ${i} deduction`);
      assert.equal(q.data.refundPaise, cases[i].expect.refund, `case ${i} refund`);
      assert.equal(q.data.deductionPaise + q.data.refundPaise, q.data.paidPaise);
      // a stale or tampered confirmation is refused
      const tampered = await L.rpc(c, 'hms_v4_cancel', {
        p_id: bk.data.id,
        p_paid: 50000,
        p_deduction: 0,
        p_refund: 50000,
        p_policy: q.data.policyVersion,
        p_slot: q.data.slotId,
      });
      if (cases[i].expect.deduction !== 0) assert.equal(tampered.message, 'QUOTE_CHANGED');
      // genuine confirmation, repeated 5 times in parallel: exactly one cancellation + at most one refund
      const confirms = await Promise.all(
        Array.from({ length: 5 }, () =>
          L.rpc(c, 'hms_v4_cancel', {
            p_id: bk.data.id,
            p_paid: q.data.paidPaise,
            p_deduction: q.data.deductionPaise,
            p_refund: q.data.refundPaise,
            p_policy: q.data.policyVersion,
            p_slot: q.data.slotId,
          }),
        ),
      );
      assert.ok(
        confirms.every((x) => x.ok),
        JSON.stringify(confirms.find((x) => !x.ok)),
      );
      assert.equal(
        Number(
          L.scalar(`select count(*) from hms.booking_cancellations where appointment_id='${bk.data.id}'`),
        ),
        1,
      );
      assert.equal(
        Number(
          L.scalar(
            `select count(*) from hms.refunds r join hms.payments p on p.id=r.payment_id join hms.invoices i on i.id=p.invoice_id where i.appointment_id='${bk.data.id}'`,
          ),
        ),
        cases[i].expect.refund > 0 ? 1 : 0,
      );
      assert.equal(L.scalar(`select status from hms.appointments where id='${bk.data.id}'`), 'cancelled');
    }
  } finally {
    await setPolicy(0, 24);
  }
  const bad =
    sqlFails(`insert into hms.booking_cancellations(appointment_id,organization_id,branch_id,paid_paise,deduction_paise,refund_paise,policy_version,requested_by)
    select a.id,a.organization_id,a.branch_id,100,30,30,1,a.booking_user_id from hms.appointments a where status='cancelled' limit 1`);
  assert.ok(bad, 'ledger CHECK paid = deduction + refund did not fire');
});

test('audit rows exist for the sensitive actions exercised in this run', () => {
  const actions = L.rows(`select action, count(*) n from hms.audit_logs group by action order by 1`).map(
    (r) => r.action,
  );
  for (const a of [
    'appointment.create',
    'payment.capture',
    'refund.approve',
    'patient.register',
    'booking.cancel_policy.update',
    'appointment.self_cancel.policy',
  ])
    assert.ok(actions.includes(a), `missing audit action ${a}; have ${actions.join(',')}`);
});

test('webhook idempotency table holds one row per provider event and never the payload', () => {
  const cols = L.rows(
    `select column_name from information_schema.columns where table_schema='hms' and table_name='webhook_events'`,
  ).map((c) => c.column_name);
  assert.ok(!cols.includes('payload'), 'raw payload column present');
  const dup = L.rows(`select provider_event_id from hms.webhook_events group by 1 having count(*)>1`);
  assert.deepEqual(dup, []);
});
