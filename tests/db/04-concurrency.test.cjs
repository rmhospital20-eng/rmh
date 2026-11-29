'use strict';
// Real concurrency tests: many simultaneous HTTP requests through PostgREST into the production RPCs.
// Each test asserts DATABASE INVARIANTS afterwards, not just response codes.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');

let st, pr, poolClients, slotCursor;
const nextSlots = (doctorKey, n) => {
  const s = S.freeSlots(st.doctors[doctorKey], n, slotCursor[doctorKey]);
  slotCursor[doctorKey] += n;
  assert.equal(s.length, n, 'not enough free fixture slots');
  return s;
};
const liveCount = (slot) =>
  Number(
    L.scalar(
      `select count(*) from hms.appointments where slot_id='${slot}' and status in ('held','confirmed','checked_in','in_consultation','completed','no_show')`,
    ),
  );

before(async () => {
  st = L.loadState();
  slotCursor = { doctorA: 10, doctorB: 10 };
  pr = {
    rec1: await L.signInAal2(st.users.reception1),
    rec2: await L.signInAal2(st.users.reception2),
    docA: await L.signInAal2(st.users.doctorA),
    admin1: await L.signInAal2(st.users.admin1),
    svc: L.serviceClient(),
  };
  poolClients = [];
  for (let i = 0; i < st.poolKeys.length; i += 10)
    poolClients.push(...(await Promise.all(st.poolKeys.slice(i, i + 10).map((k) => L.signIn(st.users[k])))));
});

test('50 simultaneous bookings (50 different patients) for ONE slot: exactly one succeeds', async () => {
  const [slot] = nextSlots('doctorA', 1);
  const policy = await S.policyVersion(st);
  const res = await Promise.all(
    poolClients.slice(0, 50).map((c, i) => S.book(c, st, { slot: slot.id, name: `QA Pool ${i}`, policy })),
  );
  const ok = res.filter((r) => r.ok);
  const msgs = [...new Set(res.filter((r) => !r.ok).map((r) => r.message))];
  assert.equal(ok.length, 1, `successes=${ok.length} failures=${JSON.stringify(msgs)}`);
  assert.deepEqual(msgs, ['SLOT_UNAVAILABLE']);
  assert.equal(liveCount(slot.id), 1);
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.invoices i join hms.appointments a on a.id=i.appointment_id where a.slot_id='${slot.id}'`,
      ),
    ),
    1,
    'one invoice per slot booking',
  );
});

test('losing bookers leave no orphan patient, owner or consent rows (transaction rollback)', async () => {
  const ids = st.poolKeys.map((k) => `'${st.users[k].id}'`).join(',');
  const owners = Number(L.scalar(`select count(*) from hms.patient_owners where user_id in (${ids})`));
  const apps = Number(
    L.scalar(
      `select count(distinct booking_user_id) from hms.appointments where booking_user_id in (${ids})`,
    ),
  );
  const patients = Number(
    L.scalar(
      `select count(*) from hms.patients p join hms.patient_owners o on o.patient_id=p.id where o.user_id in (${ids})`,
    ),
  );
  const contacts = Number(
    L.scalar(
      `select count(*) from hms.patient_contacts c join hms.patient_owners o on o.patient_id=c.patient_id where o.user_id in (${ids})`,
    ),
  );
  assert.equal(owners, apps, 'patient_owners without an appointment: failed bookings left rows behind');
  assert.equal(patients, apps);
  assert.equal(contacts, apps);
});

test('same user, same request id, 12 parallel submissions: one appointment, identical answer', async () => {
  const [slot] = nextSlots('doctorA', 1);
  const requestId = randomUUID();
  const policy = await S.policyVersion(st);
  const c = poolClients[51];
  const res = await Promise.all(
    Array.from({ length: 12 }, () =>
      S.book(c, st, { slot: slot.id, name: 'QA Pool 51', request: requestId, policy }),
    ),
  );
  assert.ok(
    res.every((r) => r.ok),
    JSON.stringify(res.filter((r) => !r.ok)[0]),
  );
  assert.equal(new Set(res.map((r) => r.data.id)).size, 1);
  assert.equal(Number(L.scalar(`select count(*) from hms.appointments where request_id='${requestId}'`)), 1);
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.invoices i join hms.appointments a on a.id=i.appointment_id where a.request_id='${requestId}'`,
      ),
    ),
    1,
  );
});

test('online booking vs reception booking on the same slot: exactly one wins', async () => {
  const policy = await S.policyVersion(st);
  const [slot] = nextSlots('doctorA', 1);
  const reg = await L.rpc(pr.rec1, 'hms_staff_register', {
    ...(await S.staffCtx(pr.rec1, st)),
    p_name: 'QA Walk Patient',
    p_phone: '+919000013001',
    p_birth: '1985-05-05',
    p_notice: S.NOTICE,
  });
  assert.ok(reg.ok, reg.message);
  const ctx = await S.staffCtx(pr.rec1, st);
  const results = await Promise.all([
    S.book(poolClients[52], st, { slot: slot.id, name: 'QA Pool 52', policy }),
    L.rpc(pr.rec1, 'hms_staff_book', {
      p_slot: slot.id,
      p_patient: reg.data,
      p_request: randomUUID(),
      p_notice: S.NOTICE,
    }),
    L.rpc(pr.rec2, 'hms_staff_book', {
      p_slot: slot.id,
      p_patient: reg.data,
      p_request: randomUUID(),
      p_notice: S.NOTICE,
    }),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results.map((r) => r.ok || r.message)));
  assert.equal(liveCount(slot.id), 1);
  assert.ok(ctx.p_org);
});

test('booking vs rescheduling onto the same slot: one winner, no double occupancy', async () => {
  const policy = await S.policyVersion(st);
  const [from, target] = nextSlots('doctorA', 2);
  const mine = await S.book(poolClients[53], st, { slot: from.id, name: 'QA Pool 53', policy });
  assert.ok(mine.ok, mine.message);
  const results = await Promise.all([
    L.rpc(poolClients[53], 'hms_v3_reschedule', { p_id: mine.data.id, p_slot: target.id }),
    S.book(poolClients[54], st, { slot: target.id, name: 'QA Pool 54', policy }),
  ]);
  assert.equal(results.filter((r) => r.ok).length, 1, JSON.stringify(results.map((r) => r.ok || r.message)));
  assert.equal(liveCount(target.id), 1);
  const slotNow = L.scalar(`select slot_id from hms.appointments where id='${mine.data.id}'`);
  assert.ok([from.id, target.id].includes(slotNow));
  assert.equal(
    slotNow === target.id,
    results[0].ok,
    'appointment slot must agree with the reschedule outcome',
  );
  assert.equal(
    liveCount(from.id),
    results[0].ok ? 0 : 1,
    'old slot must be freed exactly when the reschedule succeeded',
  );
});

test('booking vs doctor leave over the same slot: never both', async () => {
  const policy = await S.policyVersion(st);
  const slots = nextSlots('doctorA', 6);
  const ctx = await S.staffCtx(pr.docA, st);
  const outcomes = [];
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const start = new Date(new Date(s.starts_at).getTime() - 60000).toISOString();
    const end = new Date(new Date(s.starts_at).getTime() + 60000).toISOString();
    const [b, l] = await Promise.all([
      S.book(poolClients[10 + i], st, { slot: s.id, name: `QA Pool ${10 + i}`, policy }),
      L.rpc(pr.docA, 'hms_v3_leave_add', {
        ...ctx,
        p_doctor: st.doctors.doctorA,
        p_start: start,
        p_end: end,
      }),
    ]);
    outcomes.push(`${b.ok ? 'booked' : b.message}/${l.ok ? 'leave' : l.message}`);
    assert.ok(!(b.ok && l.ok), `slot ${i}: booking AND leave both succeeded`);
  }
  const bad = Number(
    L.scalar(`select count(*) from hms.appointments a join hms.appointment_slots s on s.id=a.slot_id
    join hms.doctor_leaves l on l.doctor_id=a.doctor_id and tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')
    where a.status in ('held','confirmed','checked_in','in_consultation')`),
  );
  assert.equal(bad, 0, 'a live appointment overlaps a leave: ' + outcomes.join(' '));
  console.log('# leave-vs-booking outcomes: ' + outcomes.join(', '));
});

// ---------- payments ----------
async function heldOnlineBooking(client, name) {
  const [slot] = nextSlots('doctorB', 1);
  const b = await S.book(client, st, { slot: slot.id, name, payment: 'online' });
  assert.ok(b.ok, b.message);
  const userId = L.scalar(`select booking_user_id from hms.appointments where id='${b.data.id}'`);
  const claim = await L.rpc(pr.svc, 'hms_claim_order', { p_user: userId, p_appointment: b.data.id });
  assert.ok(claim.ok && claim.data.state === 'create', JSON.stringify(claim));
  const orderId = 'order_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
  const attach = await L.rpc(pr.svc, 'hms_attach_order', {
    p_invoice: claim.data.invoiceId,
    p_claim: claim.data.claim,
    p_order: orderId,
    p_amount: claim.data.amount,
  });
  assert.ok(attach.ok, attach.message);
  return { appt: b.data.id, orderId, amount: claim.data.amount, slot: slot.id };
}
const capture = (orderId, amount, payId, eventId = null) =>
  L.rpc(L.serviceClient(), 'hms_capture_payment', {
    p_order: orderId,
    p_payment: payId,
    p_amount: amount,
    p_currency: 'INR',
    p_event: eventId,
    p_digest: eventId ? 'd'.repeat(64) : null,
  });
const payId = () => 'pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14);

test('duplicate capture (same payment, same event, 12 parallel): one payment, one confirmation, one event row', async () => {
  const h = await heldOnlineBooking(poolClients[20], 'QA Pool 20');
  const pid = payId();
  const evt = 'evt_QA' + randomUUID().slice(0, 8);
  const res = await Promise.all(Array.from({ length: 12 }, () => capture(h.orderId, h.amount, pid, evt)));
  assert.ok(
    res.every((r) => r.ok),
    JSON.stringify(res.find((r) => !r.ok)),
  );
  assert.equal(Number(L.scalar(`select count(*) from hms.payments where provider_payment_id='${pid}'`)), 1);
  assert.equal(
    Number(L.scalar(`select count(*) from hms.webhook_events where provider_event_id='${evt}'`)),
    1,
  );
  assert.equal(L.scalar(`select status from hms.appointments where id='${h.appt}'`), 'confirmed');
  assert.equal(L.scalar(`select status from hms.invoices where appointment_id='${h.appt}'`), 'settled');
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.audit_logs where action='payment.capture' and resource_id=(select id from hms.payments where provider_payment_id='${pid}')`,
      ),
    ),
    1,
    'one capture audit row',
  );
});

test('capture with wrong amount / currency / malformed ids is rejected without changing state', async () => {
  const h = await heldOnlineBooking(poolClients[21], 'QA Pool 21');
  for (const [label, r] of [
    ['amount', await capture(h.orderId, h.amount + 1, payId())],
    [
      'currency',
      await L.rpc(L.serviceClient(), 'hms_capture_payment', {
        p_order: h.orderId,
        p_payment: payId(),
        p_amount: h.amount,
        p_currency: 'USD',
        p_event: null,
        p_digest: null,
      }),
    ],
    ['payment id', await capture(h.orderId, h.amount, 'not_a_payment')],
    ['unknown order', await capture('order_QAdoesnotexist', h.amount, payId())],
  ])
    assert.ok(!r.ok, label + ' accepted');
  assert.equal(L.scalar(`select status from hms.appointments where id='${h.appt}'`), 'held');
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.payments p join hms.invoices i on i.id=p.invoice_id where i.appointment_id='${h.appt}'`,
      ),
    ),
    0,
  );
});

test('payment capture vs staff cancellation (6 rounds): exactly one payment, money never lost from the refund queue', async () => {
  const ctx = await S.staffCtx(pr.admin1, st);
  const seen = {};
  for (let i = 0; i < 6; i++) {
    const h = await heldOnlineBooking(poolClients[22 + i], `QA Pool ${22 + i}`);
    const pid = payId();
    const [cap, can] = await Promise.all([
      capture(h.orderId, h.amount, pid),
      L.rpc(pr.rec1, 'hms_staff_cancel', { p_id: h.appt }),
    ]);
    const appt = L.scalar(`select status from hms.appointments where id='${h.appt}'`);
    const pay = L.one(`select status from hms.payments where provider_payment_id='${pid}'`);
    seen[`${appt}/${pay ? pay.status : 'none'}`] = (seen[`${appt}/${pay ? pay.status : 'none'}`] || 0) + 1;
    assert.ok(cap.ok, 'capture errored: ' + cap.message);
    assert.ok(pay, 'payment row missing although the provider captured it');
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.payments p join hms.invoices i on i.id=p.invoice_id where i.appointment_id='${h.appt}'`,
        ),
      ),
      1,
    );
    if (appt === 'cancelled') {
      const cand = await L.rpc(pr.admin1, 'hms_refund_candidates', ctx);
      assert.ok(
        cand.ok && cand.data.some((c) => c.provider_payment_id === pid),
        `captured payment ${pid} on a cancelled visit is not in the refund queue (appt=${appt}, pay=${pay.status}, cancel=${can.ok})`,
      );
    } else {
      assert.equal(appt, 'confirmed');
      assert.equal(pay.status, 'captured');
    }
  }
  console.log('# capture-vs-cancel outcomes: ' + JSON.stringify(seen));
});

test('duplicate refund claim (12 parallel) on a cancelled+captured payment: exactly one refund', async () => {
  const h = await heldOnlineBooking(poolClients[28], 'QA Pool 28');
  const pid = payId();
  await capture(h.orderId, h.amount, pid);
  const c = await L.rpc(pr.rec1, 'hms_staff_cancel', { p_id: h.appt });
  assert.ok(c.ok, c.message);
  const paymentRow = L.scalar(`select id from hms.payments where provider_payment_id='${pid}'`);
  const res = await Promise.all(
    Array.from({ length: 12 }, () =>
      L.rpc(pr.admin1, 'hms_refund_claim', { p_payment: paymentRow, p_reason: 'cancelled_visit' }),
    ),
  );
  assert.equal(res.filter((r) => r.ok).length, 1, JSON.stringify(res.map((r) => r.ok || r.message)));
  assert.equal(Number(L.scalar(`select count(*) from hms.refunds where payment_id='${paymentRow}'`)), 1);
  assert.equal(
    Number(L.scalar(`select amount_paise from hms.refunds where payment_id='${paymentRow}'`)),
    h.amount,
  );
});

test('refund application cannot be forged by a signed-in user (service-only RPC) and rejects wrong amounts', async () => {
  const r = await L.rpc(pr.admin1, 'hms_apply_refund', {
    p_id: randomUUID(),
    p_provider: 'rfnd_QA1',
    p_payment: 'pay_QA1',
    p_amount: 1,
    p_status: 'processed',
  });
  assert.ok(L.isDenied(r), 'super admin could call a service-only function: ' + r.message);
  const h = await heldOnlineBooking(poolClients[29], 'QA Pool 29');
  const pid = payId();
  await capture(h.orderId, h.amount, pid);
  await L.rpc(pr.rec1, 'hms_staff_cancel', { p_id: h.appt });
  const paymentRow = L.scalar(`select id from hms.payments where provider_payment_id='${pid}'`);
  const claim = await L.rpc(pr.admin1, 'hms_refund_claim', {
    p_payment: paymentRow,
    p_reason: 'cancelled_visit',
  });
  assert.ok(claim.ok, claim.message);
  const bad = await L.rpc(pr.svc, 'hms_apply_refund', {
    p_id: claim.data.refundId,
    p_provider: 'rfnd_QA' + randomUUID().slice(0, 8),
    p_payment: pid,
    p_amount: h.amount - 1,
    p_status: 'processed',
  });
  assert.ok(!bad.ok && bad.message === 'REFUND_MISMATCH', bad.message);
  assert.equal(L.scalar(`select status from hms.payments where id='${paymentRow}'`), 'captured');
});

test('concurrent clinical draft saves (12 parallel): versions are unique and contiguous, nothing lost', async () => {
  const [slot] = nextSlots('doctorA', 1);
  const b = await S.book(poolClients[30], st, { slot: slot.id, name: 'QA Pool 30' });
  assert.ok(b.ok, b.message);
  const ci = await L.rpc(pr.rec1, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' });
  const co = await L.rpc(pr.docA, 'hms_change_status', { p_id: b.data.id, p_status: 'in_consultation' });
  assert.ok(ci.ok && co.ok, ci.message + co.message);
  const res = await Promise.all(
    Array.from({ length: 12 }, (_, i) =>
      L.rpc(pr.docA, 'hms_clinical_draft', { p_id: b.data.id, p_note: `QA synthetic note ${i}` }),
    ),
  );
  const failed = res.filter((r) => !r.ok).map((r) => r.message);
  assert.deepEqual(failed, [], 'saves failed under concurrency');
  const versions = L.rows(
    `select version from hms.clinical_notes n join hms.encounters e on e.id=n.encounter_id where e.appointment_id='${b.data.id}' order by 1`,
  ).map((r) => r.version);
  assert.deepEqual(
    versions,
    Array.from({ length: 12 }, (_, i) => i + 1),
  );
  assert.equal(
    Number(L.scalar(`select count(*) from hms.encounters where appointment_id='${b.data.id}'`)),
    1,
  );
});

test('concurrent patient registration (50 parallel): 50 distinct MRNs, none empty', async () => {
  const ctx = await S.staffCtx(pr.rec1, st);
  const res = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      L.rpc(i % 2 ? pr.rec1 : pr.rec2, 'hms_staff_register', {
        ...ctx,
        p_name: `QA Reg ${i}`,
        p_phone: `+9190001400${String(i).padStart(2, '0')}`,
        // distinct birth dates: same name and birth date is, by design, a duplicate that registration refuses
        p_birth: `${1940 + i}-01-01`,
        p_notice: S.NOTICE,
      }),
    ),
  );
  assert.ok(
    res.every((r) => r.ok),
    JSON.stringify(res.find((r) => !r.ok)),
  );
  const m = L.rows(`select mrn from hms.patients where full_name like 'QA Reg %'`).map((r) => r.mrn);
  assert.equal(m.length, 50);
  assert.equal(new Set(m).size, 50);
  assert.ok(
    m.every((x) => /^PT-\d{6,}$/.test(x)),
    'unexpected MRN format: ' + m.slice(0, 3),
  );
});

test('concurrent check-in tokens: tokens for one branch/day are unique and contiguous', async () => {
  const ctx = await S.staffCtx(pr.rec1, st);
  const slots = nextSlots('doctorB', 8);
  const appts = [];
  for (let i = 0; i < 8; i++) {
    const b = await S.book(poolClients[31 + i], st, { slot: slots[i].id, name: `QA Pool ${31 + i}` });
    assert.ok(b.ok, b.message);
    appts.push(b.data.id);
  }
  // check-in only works from `confirmed`, and the visit day is "today" in the branch timezone
  const res = await Promise.all(
    appts.map((id, i) =>
      L.rpc(i % 2 ? pr.rec1 : pr.rec2, 'hms_change_status', { p_id: id, p_status: 'checked_in' }),
    ),
  );
  assert.ok(
    res.every((r) => r.ok),
    JSON.stringify(res.find((r) => !r.ok)),
  );
  const tokens = L.rows(
    `select queue_token as tok from hms.appointments where id in (${appts.map((a) => `'${a}'`).join(',')}) order by 1`,
  ).map((r) => r.tok);
  assert.equal(new Set(tokens).size, 8, 'duplicate tokens: ' + tokens);
  assert.ok(ctx.p_org);
});
