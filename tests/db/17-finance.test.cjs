'use strict';
// Phase 3 feature checks (kept small): numbering (D-12), collection and receipts, discounts and charges, credit notes, refunds with
// approval, offline reversal by two people, duplicate capture (D-8), reconciliation, paid-visit transfer, cash closing, documents,
// and the Phase 2 business-rule corrections (late arrivals, free follow-ups, quiet duplicate flag for online registration).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { rand } = require('./fixtures.cjs');

let st, ORG, MAIN, rec, billing, admin, docA, pool;
const NOTICE = S.NOTICE;
const birth = () =>
  `${1950 + Math.floor(Math.random() * 50)}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}-${String(1 + Math.floor(Math.random() * 28)).padStart(2, '0')}`;
const phone = () => `+9190004${String(Math.floor(Math.random() * 90000) + 10000)}`;
const register = async (name) => {
  const r = await L.rpc(rec, 'hms_v5_patient_register', {
    p_org: ORG,
    p_branch: MAIN,
    p_args: { notice: NOTICE, name, dobBasis: 'exact', birth: birth(), sex: 'female', phone: phone() },
  });
  assert.ok(r.ok && r.data.ok, JSON.stringify(r));
  return r.data.id;
};
const walkin = async (label = 'Fin', doctor = st.doctors.doctorA) => {
  const pid = await register(`QA ${label} ${rand()}`);
  const w = await L.rpc(rec, 'hms_v5_walkin_create', {
    p_org: ORG,
    p_branch: MAIN,
    p_patient: pid,
    p_doctor: doctor,
    p_request: randomUUID(),
    p_notice: NOTICE,
    p_check_in: true,
  });
  assert.ok(w.ok, w.message);
  return { apt: w.data.id, pid, entry: w.data.queue.entryId };
};
const detail = async (apt) => {
  const r = await L.rpc(billing, 'hms_v6_invoice_detail', { p_org: ORG, p_branch: MAIN, p_appointment: apt });
  assert.ok(r.ok, r.message);
  return r.data;
};
const collect = (apt, amount, method = 'cash', ref = null, request = randomUUID(), label = null) =>
  L.rpc(billing, 'hms_v6_collect', {
    p_org: ORG,
    p_branch: MAIN,
    p_appointment: apt,
    p_amount: amount,
    p_method: method,
    p_label: label,
    p_reference: ref,
    p_request: request,
  });
const FEE = 50000;

before(async () => {
  st = L.loadState();
  ORG = st.org1.id;
  MAIN = st.branches.main.id;
  rec = await L.signInAal2(st.users.reception1);
  billing = await L.signInAal2(st.users.billing1);
  admin = await L.signInAal2(st.users.admin1);
  docA = await L.signInAal2(st.users.doctorA);
  pool = await Promise.all(st.poolKeys.slice(60, 64).map((k) => L.signIn(st.users[k])));
  // working hours around the clock and roomy limits, restored afterwards
  L.script(`insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select '${ORG}','${st.doctors.doctorA}','${MAIN}',w,'00:00','23:59',30 from generate_series(0,6) w;
    insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select '${ORG}','${st.doctors.doctorB}','${MAIN}',w,'00:00','23:59',30 from generate_series(0,6) w;
    update hms.hospital_settings set walkin_daily_limit=300;`);
});
after(() => {
  L.script(`delete from hms.doctor_schedules where organization_id='${ORG}' and start_local='00:00' and end_local='23:59';
    update hms.hospital_settings set walkin_daily_limit=20, late_arrival_policy='by_arrival', followup_max_free=1;
    update hms.finance_settings set discount_approval_paise=50000;`);
});

test('D-12: invoice, receipt and credit-note numbers are financial-year sequences, unique under concurrency', async () => {
  const made = await Promise.all(Array.from({ length: 6 }, (_, i) => walkin('Num' + i)));
  const nums = L.rows(
    `select invoice_number from hms.invoices where appointment_id in (${made.map((m) => `'${m.apt}'`).join(',')})`,
  ).map((r) => r.invoice_number);
  assert.equal(new Set(nums).size, 6, 'six distinct numbers');
  for (const n of nums) assert.match(n, /^INV-\d{4}-\d{6}$/);
  const serial = nums.map((n) => Number(n.slice(-6))).sort((a, b) => a - b);
  assert.equal(serial[5] - serial[0], 5, 'consecutive, no gaps');
  const r = await collect(made[0].apt, FEE, 'cash');
  assert.ok(r.ok, r.message);
  assert.match(r.data.receiptNumber, /^RCP-\d{4}-\d{6}$/);
  assert.equal(L.scalar(`select count(*) from hms.invoices where invoice_number !~ '^INV-'`), 0);
});

test('collection: part payments, no overpayment, references for non-cash, idempotent, billing only', async () => {
  const w = await walkin('Collect');
  const byReception = await L.rpc(rec, 'hms_v6_collect', {
    p_org: ORG,
    p_branch: MAIN,
    p_appointment: w.apt,
    p_amount: 1,
    p_method: 'cash',
    p_label: null,
    p_reference: null,
    p_request: randomUUID(),
  });
  assert.ok(L.isDenied(byReception), 'reception cannot collect');
  const part = await collect(w.apt, 20000, 'cash');
  assert.ok(part.ok, part.message);
  assert.equal(part.data.money.balancePaise, 30000);
  assert.equal(L.scalar(`select status from hms.invoices where appointment_id='${w.apt}'`), 'issued');
  assert.equal((await collect(w.apt, 30001, 'cash')).message, 'OVERPAYMENT');
  assert.equal((await collect(w.apt, 30000, 'upi_offline')).message, 'REFERENCE_REQUIRED');
  const req = randomUUID();
  const upi = await collect(w.apt, 30000, 'upi_offline', 'UPI-QA-123456', req);
  assert.ok(upi.ok, upi.message);
  const again = await collect(w.apt, 30000, 'upi_offline', 'UPI-QA-123456', req);
  assert.equal(again.data.paymentId, upi.data.paymentId, 'the same request does not collect twice');
  assert.equal(L.scalar(`select status from hms.invoices where appointment_id='${w.apt}'`), 'settled');
  assert.equal(
    L.scalar(
      `select count(*) from hms.receipts r join hms.invoices i on i.id=r.invoice_id where i.appointment_id='${w.apt}'`,
    ),
    2,
  );
  assert.equal(
    (await collect(w.apt, 1, 'cash')).message,
    'NOT_PAYABLE',
    'a settled invoice takes no more money',
  );
});

test('discounts need a reason and approval above the limit; charges reopen a settled invoice', async () => {
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_finance_set', {
        p_org: ORG,
        p_branch: MAIN,
        p_args: { discountApprovalPaise: 10000 },
      })
    ).ok,
  );
  const svc = await L.rpc(admin, 'hms_v6_service_save', {
    p_org: ORG,
    p_branch: MAIN,
    p_id: null,
    p_code: 'DRESS' + rand().slice(0, 4).toUpperCase(),
    p_name: 'Dressing',
    p_price: 15000,
    p_active: true,
  });
  assert.ok(svc.ok, svc.message);
  const w = await walkin('Disc');
  const adj = (kind, extra, who = billing) =>
    L.rpc(who, 'hms_v6_adjust', {
      p_org: ORG,
      p_branch: MAIN,
      p_appointment: w.apt,
      p_kind: kind,
      p_service: null,
      p_quantity: 1,
      p_amount: null,
      p_reason: null,
      ...extra,
    });
  assert.equal(
    (await adj('discount', { p_amount: 5000 })).message,
    'INVALID_REQUEST',
    'a reason is mandatory',
  );
  const d1 = await adj('discount', { p_amount: 5000, p_reason: 'staff family' });
  assert.ok(d1.ok, d1.message);
  assert.equal(d1.data.netPaise, FEE - 5000);
  assert.equal(
    (await adj('discount', { p_amount: 20000, p_reason: 'hardship' })).message,
    'APPROVAL_REQUIRED',
  );
  assert.ok(
    (await adj('discount', { p_amount: 20000, p_reason: 'hardship case approved' }, admin)).ok,
    'an approver can grant it',
  );
  assert.equal(
    (await adj('discount', { p_amount: 999999, p_reason: 'too much' }, admin)).message,
    'INVALID_REQUEST',
    'never more than the balance',
  );
  const pay = await collect(w.apt, FEE - 25000, 'cash');
  assert.ok(pay.ok, pay.message);
  assert.equal(L.scalar(`select status from hms.invoices where appointment_id='${w.apt}'`), 'settled');
  const sid = svc.data;
  const ch = await adj('service_charge', { p_service: sid, p_quantity: 2 });
  assert.ok(ch.ok, ch.message);
  assert.equal(ch.data.balancePaise, 30000);
  assert.equal(
    L.scalar(`select status from hms.invoices where appointment_id='${w.apt}'`),
    'issued',
    'reopened for the new charge',
  );
  assert.throws(() => L.sql(`update hms.invoice_adjustments set amount_paise=1`), /IMMUTABLE_RECORD/);
});

test('refunds: request, approval by a different person, rejection, manual payout, partial refunds, credit notes', async () => {
  const w = await walkin('Refund');
  const p = await collect(w.apt, FEE, 'cash');
  const payId = L.scalar(`select id from hms.payments where id='${p.data.paymentId}'`);
  const rq = (amount, kind, who = billing, req = randomUUID()) =>
    L.rpc(who, 'hms_v6_refund_request', {
      p_org: ORG,
      p_branch: MAIN,
      p_payment: payId,
      p_amount: amount,
      p_kind: kind,
      p_note: 'patient request',
      p_request: req,
    });
  assert.equal((await rq(FEE + 1, 'partial')).message, 'REFUND_EXCEEDS_COLLECTED');
  const r1 = await rq(20000, 'partial');
  assert.ok(r1.ok, r1.message);
  assert.equal((await rq(10000, 'partial')).message, 'REFUND_IN_PROGRESS', 'one open refund per payment');
  const decide = (id, ok, note, who = admin) =>
    L.rpc(who, 'hms_v6_refund_decide', {
      p_org: ORG,
      p_branch: MAIN,
      p_refund: id,
      p_approve: ok,
      p_note: note,
    });
  assert.ok(L.isDenied(await decide(r1.data, true, null, billing)), 'billing cannot approve');
  assert.equal((await decide(r1.data, false, null)).message, 'INVALID_REQUEST', 'rejection needs a reason');
  assert.ok((await decide(r1.data, false, 'not eligible')).ok);
  const r2 = await rq(20000, 'partial');
  assert.ok((await decide(r2.data, true, 'ok')).ok);
  const disp = await L.rpc(admin, 'hms_v6_refund_dispatch', {
    p_org: ORG,
    p_branch: MAIN,
    p_refund: r2.data,
  });
  assert.equal(disp.data.mode, 'manual');
  assert.equal(
    (await L.rpc(admin, 'hms_v6_refund_dispatch', { p_org: ORG, p_branch: MAIN, p_refund: r2.data })).message,
    'INVALID_STATE',
    'no second dispatch',
  );
  assert.ok(
    (
      await L.rpc(billing, 'hms_v6_refund_fail', {
        p_org: ORG,
        p_branch: MAIN,
        p_refund: r2.data,
        p_note: 'counter closed',
      })
    ).ok,
  );
  assert.ok(
    (await L.rpc(admin, 'hms_v6_refund_dispatch', { p_org: ORG, p_branch: MAIN, p_refund: r2.data })).ok,
    'a failed refund can be retried',
  );
  const done = await L.rpc(billing, 'hms_v6_refund_complete_manual', {
    p_org: ORG,
    p_branch: MAIN,
    p_refund: r2.data,
    p_method: 'cash',
    p_reference: null,
  });
  assert.ok(done.ok, done.message);
  assert.equal(L.scalar(`select status from hms.payments where id='${payId}'`), 'partially_refunded');
  const d = await detail(w.apt);
  assert.equal(d.creditNotes.length, 1);
  assert.match(d.creditNotes[0].number, /^CN-\d{4}-\d{6}$/);
  assert.equal(d.money.netPaise, FEE - 20000);
  assert.equal(d.money.balancePaise, 0);
  assert.equal(d.money.overpaidPaise, 0);
  const r3 = await rq(30000, 'partial');
  assert.ok(r3.ok, 'the rest can be refunded later: ' + r3.message);
  assert.equal((await rq(30001, 'partial', admin, randomUUID())).ok, false);
});

test('offline reversal needs two different people and keeps the original record', async () => {
  const w = await walkin('Reverse');
  const p = await collect(w.apt, FEE, 'cash');
  const rv = await L.rpc(billing, 'hms_v6_reversal_request', {
    p_org: ORG,
    p_branch: MAIN,
    p_payment: p.data.paymentId,
    p_reason: 'entered against the wrong patient',
  });
  assert.ok(rv.ok, rv.message);
  assert.ok(
    L.isDenied(
      await L.rpc(billing, 'hms_v6_reversal_decide', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: rv.data,
        p_approve: true,
        p_note: null,
      }),
    ),
    'the requester cannot approve',
  );
  const ok = await L.rpc(admin, 'hms_v6_reversal_decide', {
    p_org: ORG,
    p_branch: MAIN,
    p_id: rv.data,
    p_approve: true,
    p_note: 'verified',
  });
  assert.ok(ok.ok, ok.message);
  assert.equal(L.scalar(`select status from hms.payments where id='${p.data.paymentId}'`), 'reversed');
  assert.equal(
    L.scalar(`select status from hms.invoices where appointment_id='${w.apt}'`),
    'issued',
    'the invoice is open again',
  );
  assert.equal(
    L.scalar(`select count(*) from hms.receipts where payment_id='${p.data.paymentId}'`),
    1,
    'the original receipt is kept',
  );
  const doc = await L.rpc(billing, 'hms_v6_document', {
    p_kind: 'receipt',
    p_id: L.scalar(`select id from hms.receipts where payment_id='${p.data.paymentId}'`),
  });
  assert.equal(doc.data.reversed, true, 'the receipt document shows it was reversed');
  assert.throws(
    () => L.sql(`update hms.payments set status='captured' where id='${p.data.paymentId}'`),
    /IMMUTABLE_RECORD/,
  );
});

test('D-8: an additional capture keeps the paid booking paid, is recorded separately and refunded through the workflow', async () => {
  const [s] = S.freeSlots(st.doctors.doctorB, 1, 40);
  const b = await S.book(pool[0], st, { slot: s.id, name: 'QA Pool 60', payment: 'online' });
  assert.ok(b.ok, b.message);
  const uid = L.scalar(`select booking_user_id from hms.appointments where id='${b.data.id}'`);
  const svc = L.serviceClient();
  const claim = await L.rpc(svc, 'hms_claim_order', { p_user: uid, p_appointment: b.data.id });
  const order = 'order_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
  await L.rpc(svc, 'hms_attach_order', {
    p_invoice: claim.data.invoiceId,
    p_claim: claim.data.claim,
    p_order: order,
    p_amount: claim.data.amount,
  });
  const cap = (id, event = null) =>
    L.rpc(svc, 'hms_capture_payment', {
      p_order: order,
      p_payment: id,
      p_amount: claim.data.amount,
      p_currency: 'INR',
      p_event: event,
      p_digest: null,
    });
  const first = 'pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
  const second = 'pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
  assert.ok((await cap(first)).ok);
  assert.ok((await cap(second)).ok);
  assert.ok((await cap(second)).ok, 'a replay changes nothing');
  const mine = await L.rpc(pool[0], 'hms_my_bookings', { p_slug: st.org1.slug });
  assert.equal(mine.data.find((x) => x.id === b.data.id).paymentStatus, 'paid');
  assert.equal(
    L.scalar(
      `select count(*) from hms.payments p join hms.invoices i on i.id=p.invoice_id where i.appointment_id='${b.data.id}'`,
    ),
    2,
  );
  assert.equal(
    L.scalar(
      `select count(*) from hms.payments p join hms.invoices i on i.id=p.invoice_id where i.appointment_id='${b.data.id}' and p.applied`,
    ),
    1,
  );
  const issues = await L.rpc(billing, 'hms_v6_issues', { p_org: ORG, p_branch: MAIN });
  const issue = issues.data.find((x) => x.kind === 'duplicate_capture' && x.providerPaymentId === second);
  assert.ok(issue, 'a reconciliation issue exists');
  const rr = await L.rpc(billing, 'hms_v6_issue_refund', {
    p_org: ORG,
    p_branch: MAIN,
    p_issue: issue.id,
    p_request: randomUUID(),
  });
  assert.ok(rr.ok, rr.message);
  assert.equal(
    (
      await L.rpc(billing, 'hms_v6_issue_refund', {
        p_org: ORG,
        p_branch: MAIN,
        p_issue: issue.id,
        p_request: randomUUID(),
      })
    ).ok,
    false,
    'no second refund for the same issue',
  );
  assert.ok(
    (
      await L.rpc(admin, 'hms_v6_refund_decide', {
        p_org: ORG,
        p_branch: MAIN,
        p_refund: rr.data,
        p_approve: true,
        p_note: null,
      })
    ).ok,
  );
  const disp = await L.rpc(admin, 'hms_v6_refund_dispatch', {
    p_org: ORG,
    p_branch: MAIN,
    p_refund: rr.data,
  });
  assert.equal(disp.data.mode, 'provider');
  const rfnd = 'rfnd_QA' + randomUUID().replace(/-/g, '').slice(0, 12);
  const ev = 'evt_' + randomUUID();
  const hook = await L.rpc(svc, 'hms_v6_webhook_refund', {
    p_event: ev,
    p_digest: 'x',
    p_provider_refund: rfnd,
    p_provider_payment: second,
    p_amount: claim.data.amount,
    p_status: 'processed',
    p_receipt: disp.data.receipt,
  });
  assert.equal(hook.data.applied, true, JSON.stringify(hook));
  const replay = await L.rpc(svc, 'hms_v6_webhook_refund', {
    p_event: ev,
    p_digest: 'x',
    p_provider_refund: rfnd,
    p_provider_payment: second,
    p_amount: claim.data.amount,
    p_status: 'processed',
    p_receipt: disp.data.receipt,
  });
  assert.equal(replay.data.duplicate, true);
  const after1 = await L.rpc(pool[0], 'hms_my_bookings', { p_slug: st.org1.slug });
  assert.equal(
    after1.data.find((x) => x.id === b.data.id).paymentStatus,
    'paid',
    'refunding the extra payment does not change the paid booking',
  );
  assert.equal(L.scalar(`select status from hms.reconciliation_issues where id='${issue.id}'`), 'resolved');
  assert.equal(
    L.scalar(
      `select count(*) from hms.credit_notes c join hms.invoices i on i.id=c.invoice_id where i.appointment_id='${b.data.id}'`,
    ),
    0,
    'no credit note for a duplicate',
  );
  const unknown = await L.rpc(svc, 'hms_v6_webhook_refund', {
    p_event: 'evt_' + randomUUID(),
    p_digest: 'x',
    p_provider_refund: 'rfnd_QAunknown1',
    p_provider_payment: first,
    p_amount: 1,
    p_status: 'processed',
    p_receipt: 'RF-' + '0'.repeat(32),
  });
  assert.equal(unknown.data.matched, false, 'an unmatched refund event is held for review, not applied');
});

test('paid visit transfer: billing approves, money moves between the two invoices only, history is kept', async () => {
  const w = await walkin('Xfer');
  assert.equal(
    (
      await L.rpc(rec, 'hms_v6_transfer_request', {
        p_org: ORG,
        p_branch: MAIN,
        p_appointment: w.apt,
        p_target: st.doctors.doctorB,
        p_reason: 'wrong doctor',
        p_notice: NOTICE,
      })
    ).message,
    'NOT_TRANSFERABLE',
    'an unpaid visit uses the ordinary transfer',
  );
  assert.ok((await collect(w.apt, FEE, 'cash')).ok);
  const q = await L.rpc(rec, 'hms_v6_transfer_quote', {
    p_org: ORG,
    p_branch: MAIN,
    p_appointment: w.apt,
    p_target: st.doctors.doctorB,
  });
  assert.equal(q.data.eligible, true, JSON.stringify(q.data));
  const rq = await L.rpc(rec, 'hms_v6_transfer_request', {
    p_org: ORG,
    p_branch: MAIN,
    p_appointment: w.apt,
    p_target: st.doctors.doctorB,
    p_reason: 'wrong doctor',
    p_notice: NOTICE,
  });
  assert.ok(rq.ok, rq.message);
  assert.ok(
    L.isDenied(
      await L.rpc(rec, 'hms_v6_transfer_decide', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: rq.data,
        p_approve: true,
        p_note: null,
      }),
    ),
    'reception cannot approve',
  );
  const ok = await L.rpc(billing, 'hms_v6_transfer_decide', {
    p_org: ORG,
    p_branch: MAIN,
    p_id: rq.data,
    p_approve: true,
    p_note: null,
  });
  assert.ok(ok.ok, ok.message);
  assert.equal(L.scalar(`select status from hms.appointments where id='${w.apt}'`), 'cancelled');
  const n = ok.data.appointmentId;
  assert.equal(L.scalar(`select status from hms.appointments where id='${n}'`), 'checked_in');
  assert.equal(L.scalar(`select doctor_id from hms.appointments where id='${n}'`), st.doctors.doctorB);
  assert.equal(L.scalar(`select status from hms.invoices where appointment_id='${n}'`), 'settled');
  const od = await detail(w.apt);
  assert.equal(od.money.balancePaise, 0);
  assert.equal(od.creditNotes[0].kind, 'transfer_out');
  assert.equal(od.payments.length, 1, 'the original payment is still there');
  assert.equal(L.scalar(`select count(*) from hms.queue_entries where appointment_id='${n}'`), 1);
  assert.equal(
    (
      await L.rpc(billing, 'hms_v6_transfer_decide', {
        p_org: ORG,
        p_branch: MAIN,
        p_id: rq.data,
        p_approve: true,
        p_note: null,
      })
    ).ok,
    false,
    'a decided transfer is final',
  );
});

test('documents: staff with billing access and the owning patient can read them; others cannot', async () => {
  const w = await walkin('Doc');
  const c = await collect(w.apt, FEE, 'cash');
  const rid = L.scalar(`select id from hms.receipts where payment_id='${c.data.paymentId}'`);
  const d = await L.rpc(billing, 'hms_v6_document', { p_kind: 'receipt', p_id: rid });
  assert.ok(d.ok && d.data.header.legalName && d.data.number);
  assert.equal(d.data.header.gstRegistered, false, 'GST is not assumed');
  assert.ok(
    L.isDenied(await L.rpc(rec, 'hms_v6_document', { p_kind: 'receipt', p_id: rid })),
    'reception has no billing access',
  );
  assert.ok(
    L.isDenied(await L.rpc(pool[1], 'hms_v6_document', { p_kind: 'receipt', p_id: rid })),
    'another patient cannot read it',
  );
  const info = await L.rpc(L.anonClient(), 'hms_v6_refund_info', { p_slug: st.org1.slug, p_branch: 'MAIN' });
  assert.equal(info.data.etaMinDays, 3);
  assert.equal(info.data.estimate, true);
  const st2 = await L.rpc(billing, 'hms_v6_statement', {
    p_org: ORG,
    p_branch: MAIN,
    p_patient: w.pid,
    p_from: '2026-01-01',
    p_to: '2027-12-31',
  });
  assert.equal(st2.data.invoices.length, 1);
});

test('Phase 2 corrections: late arrivals queue by arrival; free follow-ups are bounded; online duplicates are flagged quietly', async () => {
  // late arrival: slot two hours ago, arrival now -> ordered by arrival, not by the old slot time
  const [s] = S.freeSlots(st.doctors.doctorA, 1, 20);
  const b = await S.book(pool[2], st, { slot: s.id, name: 'QA Pool 62' });
  assert.ok(b.ok, b.message);
  L.script(
    `update hms.appointment_slots set starts_at=now()-interval '2 hours',ends_at=now()-interval '90 minutes' where id='${s.id}'`,
  );
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' })).ok);
  const gap = Number(
    L.scalar(
      `select extract(epoch from (sort_at - now())) from hms.queue_entries where appointment_id='${b.data.id}'`,
    ),
  );
  assert.ok(Math.abs(gap) < 120, 'sort time is the arrival time: ' + gap);
  // follow-up: one free follow-up per original consultation, then the normal fee
  const w = await walkin('Follow');
  L.script(`update hms.appointments set status='completed' where id='${w.apt}';`);
  const [f1, f2] = S.freeSlots(st.doctors.doctorA, 2, 24);
  const fu = (slot) =>
    L.rpc(rec, 'hms_v5_followup_book', {
      p_org: ORG,
      p_branch: MAIN,
      p_from: w.apt,
      p_slot: slot,
      p_request: randomUUID(),
      p_notice: NOTICE,
    });
  const a1 = await fu(f1.id);
  assert.ok(a1.ok, a1.message);
  assert.equal(a1.data.freeFollowUp, true);
  assert.equal(a1.data.feePaise, 0);
  const a2 = await fu(f2.id);
  assert.ok(a2.ok, a2.message);
  assert.equal(a2.data.freeFollowUp, false, 'a second follow-up of the same visit is not free');
  assert.equal(a2.data.feePaise, FEE);
  // online duplicate: same name and birth date as an existing patient -> staff review, nothing said to the patient
  const existing = await L.rpc(rec, 'hms_v5_patient_register', {
    p_org: ORG,
    p_branch: MAIN,
    p_args: {
      notice: NOTICE,
      name: 'QA Quiet Match',
      dobBasis: 'exact',
      birth: '1975-05-05',
      sex: 'male',
      phone: phone(),
    },
  });
  assert.ok(existing.data.ok);
  const [s3] = S.freeSlots(st.doctors.doctorB, 1, 30);
  const ob = await S.book(pool[3], st, { slot: s3.id, name: 'QA Quiet Match', birth: '1975-05-05' });
  assert.ok(ob.ok, ob.message);
  assert.ok(
    !JSON.stringify(ob.data).includes(existing.data.mrn),
    'nothing about the other patient reaches the booker',
  );
  const reviews = await L.rpc(rec, 'hms_v5_duplicate_reviews', { p_org: ORG, p_branch: MAIN });
  assert.ok(
    reviews.data.some((r) => /Automatic flag/.test(r.reason)),
    'staff see an automatic review',
  );
});

test('dashboard and daily cash closing: figures come from the ledger; a closed day is final', async () => {
  const dash = await L.rpc(billing, 'hms_v6_dashboard', { p_org: ORG, p_branch: MAIN, p_date: null });
  assert.ok(dash.ok, dash.message);
  assert.ok(dash.data.cashPaise > 0 && dash.data.collectionsPaise >= dash.data.cashPaise);
  assert.equal(dash.data.netPaise, dash.data.collectionsPaise - dash.data.refundsPaise);
  const prev = await L.rpc(billing, 'hms_v6_cash_preview', { p_org: ORG, p_branch: MAIN, p_date: null });
  assert.ok(prev.data.expectedPaise > 0);
  const base = { p_org: ORG, p_branch: MAIN, p_date: prev.data.date, p_opening: null };
  assert.equal(
    (
      await L.rpc(billing, 'hms_v6_cash_close', {
        ...base,
        p_counted: prev.data.expectedPaise - 100,
        p_explanation: null,
      })
    ).message,
    'EXPLANATION_REQUIRED',
  );
  assert.ok(
    L.isDenied(
      await L.rpc(rec, 'hms_v6_cash_close', {
        ...base,
        p_counted: prev.data.expectedPaise,
        p_explanation: null,
      }),
    ),
  );
  const closed = await L.rpc(billing, 'hms_v6_cash_close', {
    ...base,
    p_counted: prev.data.expectedPaise - 100,
    p_explanation: 'short by one note, checked twice',
  });
  assert.ok(closed.ok, closed.message);
  assert.equal(closed.data.differencePaise, -100);
  assert.equal(
    (
      await L.rpc(billing, 'hms_v6_cash_close', {
        ...base,
        p_counted: prev.data.expectedPaise,
        p_explanation: null,
      })
    ).message,
    'ALREADY_CLOSED',
  );
  const w = await walkin('AfterClose');
  assert.equal(
    (await collect(w.apt, FEE, 'cash')).message,
    'DAY_CLOSED',
    'no cash receipts after the day is closed',
  );
  assert.ok((await collect(w.apt, FEE, 'upi_offline', 'UPI-AFTER-1')).ok, 'other methods are unaffected');
  assert.throws(() => L.sql(`update hms.cash_closings set counted_paise=0`), /IMMUTABLE_RECORD/);
  const hist = await L.rpc(billing, 'hms_v6_cash_history', { p_org: ORG, p_branch: MAIN });
  assert.equal(hist.data.length, 1);
  void docA;
});
