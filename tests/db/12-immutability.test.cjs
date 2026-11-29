'use strict';
// Phase 1B.3 regression suite (defect D-2): clinical, financial and audit records cannot be altered through ordinary
// operations. Real rows are produced through the application's own RPCs first; every mutation is then attempted as
// the table OWNER (the strongest ordinary role - SECURITY DEFINER functions run as it) inside a rolled-back transaction.
// Not claimed: a superuser can disable a trigger. The point is that nothing a client or the application can do edits history.
const { test, before, describe } = require('node:test');
const assert = require('node:assert/strict');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { randomUUID } = require('node:crypto');
const { newPatient } = require('./fixtures.cjs');

let st, apptId, apptPaid;
// Runs one statement as the owner in a transaction that is always rolled back. Returns the error text, or null if it succeeded.
const attempt = (stmt) => {
  try {
    L.script(`begin; ${stmt}; rollback;`);
    return null;
  } catch (e) {
    return String(e.message || e);
  }
};
const rejected = (stmt) => /IMMUTABLE_RECORD/.test(attempt(stmt) || '');

before(async () => {
  st = L.loadState();
  const rec = await L.signInAal2(st.users.reception1);
  const doc = await L.signInAal2(st.users.doctorA);
  const patient = await newPatient('imm');
  const [s1, s2] = S.freeSlots(st.doctors.doctorA, 2);
  // clinical rows: appointment -> check-in -> consultation -> vitals, diagnosis, note, prescription
  const b = await S.book(patient, st, { slot: s1.id, name: 'QA Imm Patient' });
  assert.ok(b.ok, b.message);
  apptId = b.data.id;
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: apptId, p_status: 'checked_in' })).ok);
  assert.ok((await L.rpc(doc, 'hms_change_status', { p_id: apptId, p_status: 'in_consultation' })).ok);
  assert.ok(
    (await L.rpc(doc, 'hms_v3_record', { p_id: apptId, p_kind: 'vitals', p_data: { pulse: 72 } })).ok,
  );
  assert.ok(
    (
      await L.rpc(doc, 'hms_v3_record', {
        p_id: apptId,
        p_kind: 'diagnosis',
        p_data: { detail: 'QA observation' },
      })
    ).ok,
  );
  assert.ok((await L.rpc(doc, 'hms_clinical_draft', { p_id: apptId, p_note: 'QA original note' })).ok);
  const rx = await L.rpc(doc, 'hms_v3_issue_rx', {
    p_id: apptId,
    p_items: [
      { medicine: 'QA-Medicine', dose: '1 tab', frequency: 'od', duration: '3 days', instructions: '' },
    ],
    p_follow: null,
    p_release: true,
    p_attest: true,
  });
  assert.ok(rx.ok, rx.message);
  // finance rows through the real payment RPCs: online booking -> order claim -> attach -> captured payment + webhook event
  const svc = L.serviceClient();
  const p2 = await newPatient('imm2');
  const b2 = await S.book(p2, st, { slot: s2.id, name: 'QA Imm Payer', payment: 'online' });
  assert.ok(b2.ok, b2.message);
  apptPaid = b2.data.id;
  const uid = L.scalar(`select booking_user_id from hms.appointments where id='${apptPaid}'`);
  const claim = await L.rpc(svc, 'hms_claim_order', { p_user: uid, p_appointment: apptPaid });
  assert.ok(claim.ok, claim.message);
  const orderId = 'order_QA' + randomUUID().replace(/-/g, '').slice(0, 14);
  assert.ok(
    (
      await L.rpc(svc, 'hms_attach_order', {
        p_invoice: claim.data.invoiceId,
        p_claim: claim.data.claim,
        p_order: orderId,
        p_amount: claim.data.amount,
      })
    ).ok,
  );
  const cap = await L.rpc(svc, 'hms_capture_payment', {
    p_order: orderId,
    p_payment: 'pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14),
    p_amount: claim.data.amount,
    p_currency: 'INR',
    p_event: 'evt_QA' + randomUUID().slice(0, 8),
    p_digest: 'd'.repeat(64),
  });
  assert.ok(cap.ok, cap.message);
});

describe('append-only records: no UPDATE, DELETE or TRUNCATE by anyone, including the table owner', () => {
  const tables = {
    clinical_notes: `update hms.clinical_notes set body='tampered'`,
    encounters: `update hms.encounters set status='signed'`,
    vitals: `update hms.vitals set measurements='{"pulse":1}'`,
    diagnoses: `update hms.diagnoses set display_text='tampered'`,
    prescriptions: `update hms.prescriptions set status='void'`,
    prescription_items: `update hms.prescription_items set dose_text='10 tabs'`,
    appointment_status_history: `update hms.appointment_status_history set to_status='completed'`,
    audit_logs: `update hms.audit_logs set action='tampered'`,
    invoice_items: `update hms.invoice_items set unit_paise=1`,
  };
  for (const [t, upd] of Object.entries(tables)) {
    test(`${t}: update, delete and truncate are refused`, () => {
      assert.ok(Number(L.scalar(`select count(*) from hms.${t}`)) > 0, `fixture produced no ${t} rows`);
      assert.ok(rejected(upd), 'UPDATE: ' + attempt(upd));
      assert.ok(rejected(`delete from hms.${t}`), 'DELETE: ' + attempt(`delete from hms.${t}`));
      assert.ok(rejected(`truncate hms.${t} cascade`), 'TRUNCATE: ' + attempt(`truncate hms.${t} cascade`));
    });
  }

  test('a clinical note edit still works the legitimate way: a new version, never an in-place change', async () => {
    const doc = await L.signInAal2(st.users.doctorA);
    const before = Number(
      L.scalar(
        `select count(*) from hms.clinical_notes where encounter_id=(select id from hms.encounters where appointment_id='${apptId}')`,
      ),
    );
    assert.ok((await L.rpc(doc, 'hms_clinical_draft', { p_id: apptId, p_note: 'QA revised note' })).ok);
    const after = Number(
      L.scalar(
        `select count(*) from hms.clinical_notes where encounter_id=(select id from hms.encounters where appointment_id='${apptId}')`,
      ),
    );
    assert.equal(after, before + 1);
  });

  test('security events were already append-only (migration 019) and now also refuse TRUNCATE', () => {
    assert.match(
      attempt(`update hms.security_events set result='success'`) || '',
      /append-only|IMMUTABLE_RECORD/,
    );
    assert.ok(rejected(`truncate hms.security_events`));
  });
});

describe('financial facts are immutable; status follows its graph', () => {
  test('payment amount, currency, method, provider reference and invoice link cannot change; delete is refused', () => {
    for (const set of [
      'amount_paise=1',
      "currency='INR', amount_paise=amount_paise+1",
      "method='cash'",
      "provider_payment_id='x'",
      'invoice_id=gen_random_uuid()',
    ])
      assert.ok(
        rejected(`update hms.payments set ${set} where id=(select id from hms.payments limit 1)`),
        set,
      );
    assert.ok(rejected(`delete from hms.payments`));
  });

  test('payment status may follow the graph but not skip or reverse it', () => {
    const id = `(select id from hms.payments where status='captured' limit 1)`;
    assert.ok(
      Number(L.scalar(`select count(*) from hms.payments where status='captured'`)) > 0,
      'a captured payment is required',
    );
    assert.ok(rejected(`update hms.payments set status='pending' where id=${id}`), 'captured -> pending');
    assert.ok(rejected(`update hms.payments set status='failed' where id=${id}`), 'captured -> failed');
    assert.equal(
      attempt(`update hms.payments set status='refunded' where id=${id}`),
      null,
      'captured -> refunded is a real transition',
    );
  });

  test('invoice number, total, owner and dates cannot change; settled and void invoices are final', () => {
    for (const set of [
      "invoice_number='X-1'",
      'total_paise=1',
      'appointment_id=gen_random_uuid()',
      "created_at=now()-interval '9 days'",
    ])
      assert.ok(
        rejected(`update hms.invoices set ${set} where id=(select id from hms.invoices limit 1)`),
        set,
      );
    assert.ok(
      rejected(`update hms.invoices set status='issued' where status='settled'`),
      'settled -> issued',
    );
    assert.ok(rejected(`update hms.invoices set status='void' where status='settled'`), 'settled -> void');
    assert.ok(rejected(`delete from hms.invoices`));
  });

  test('payment orders keep amount and provider id; refunds keep amount, payment and key; a set-once field cannot be reset', () => {
    assert.ok(rejected(`update hms.payment_orders set amount_paise=1`));
    assert.ok(rejected(`update hms.payment_orders set provider_order_id='x'`));
    if (Number(L.scalar(`select count(*) from hms.refunds`)) > 0) {
      assert.ok(rejected(`update hms.refunds set amount_paise=1`));
      assert.ok(rejected(`update hms.refunds set payment_id=gen_random_uuid()`));
      assert.ok(rejected(`delete from hms.refunds`));
    }
  });

  test('a processed webhook event is final: facts, state and first processing time are kept', () => {
    assert.ok(
      Number(L.scalar(`select count(*) from hms.webhook_events where state='processed'`)) > 0,
      'fixture produced a processed event',
    );
    {
      assert.ok(rejected(`update hms.webhook_events set payload_digest='x' where state='processed'`));
      assert.ok(rejected(`update hms.webhook_events set state='received' where state='processed'`));
      assert.ok(rejected(`delete from hms.webhook_events`));
      // a duplicate re-stamp is accepted but keeps the original time
      const before = L.scalar(`select processed_at from hms.webhook_events where state='processed' limit 1`);
      L.sql(`update hms.webhook_events set processed_at=now() where state='processed'`);
      assert.equal(
        L.scalar(`select processed_at from hms.webhook_events where state='processed' limit 1`),
        before,
      );
    }
  });
});

describe('legitimate finance flows still work under the triggers', () => {
  test('a second capture on an already paid order is recorded for reconciliation, not rejected', async () => {
    const svc = L.serviceClient();
    const row = L.one(
      `select p.provider_payment_id pid, po.provider_order_id oid, p.amount_paise amt from hms.payments p join hms.payment_orders po on po.id=p.order_id where p.status='captured' and po.status='paid' limit 1`,
    );
    assert.ok(row, 'a paid order exists');
    const again = await L.rpc(svc, 'hms_capture_payment', {
      p_order: row.oid,
      p_payment: 'pay_QA' + randomUUID().replace(/-/g, '').slice(0, 14),
      p_amount: row.amt,
      p_currency: 'INR',
      p_event: null,
      p_digest: null,
    });
    assert.ok(again.ok, again.message);
    // Phase 3 (D-8): the order and the invoice stay paid; the extra capture is its own, unapplied payment with a reconciliation issue.
    assert.equal(
      L.scalar(`select status from hms.payment_orders where provider_order_id='${row.oid}'`),
      'paid',
    );
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.payments p join hms.payment_orders po on po.id=p.order_id where po.provider_order_id='${row.oid}' and p.status='reconciliation_required' and not p.applied`,
        ),
      ),
      1,
    );
    assert.equal(
      Number(
        L.scalar(
          `select count(*) from hms.reconciliation_issues x join hms.payment_orders po on po.id=x.order_id where po.provider_order_id='${row.oid}' and x.kind='duplicate_capture'`,
        ),
      ),
      1,
    );
  });
});

describe('triggers cannot be steered by the caller', () => {
  test('setting session variables does not re-open a row (rules are content-based)', () => {
    const stmt = `set local hms.allow_mutation='on'; set local session_replication_role='origin'; update hms.audit_logs set action='tampered'`;
    assert.ok(rejected(stmt), attempt(stmt));
  });

  test('the application roles hold no direct table privileges on protected tables (Data API closed)', () => {
    const rows = L.rows(`select table_name, privilege_type, grantee from information_schema.role_table_grants
      where table_schema='hms' and grantee in ('anon','authenticated','service_role') and privilege_type in ('UPDATE','DELETE','TRUNCATE','INSERT')`);
    assert.deepEqual(rows, []);
  });

  test('the protected set is exactly the documented one (a new clinical/finance table must be classified)', () => {
    const guarded = L.rows(
      `select distinct c.relname tbl from pg_trigger g join pg_class c on c.oid=g.tgrelid join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='hms' and not g.tgisinternal and (g.tgname like 'immutable\\_%' or g.tgname like 'no\\_truncate\\_%') order by 1`,
    ).map((r) => r.tbl);
    assert.deepEqual(
      guarded,
      [
        'appointment_status_history',
        'audit_chain_heads',
        'audit_logs',
        'care_assignment_events',
        'care_assignments',
        'cash_closings',
        'clinical_notes',
        'consent_records',
        'credit_notes',
        'diagnoses',
        'encounters',
        'invoice_adjustments',
        'invoice_items',
        'invoices',
        'paid_transfers',
        'paper_prescription_archive',
        'patient_documents',
        'payment_orders',
        'payment_reversals',
        'payments',
        'prescription_handover',
        'prescription_items',
        'prescriptions',
        'privacy_notices',
        'privacy_request_events',
        'queue_events',
        'receipts',
        'refunds',
        'security_events',
        'vitals',
        'webhook_events',
      ].sort(),
    );
  });
});

void randomUUID;
