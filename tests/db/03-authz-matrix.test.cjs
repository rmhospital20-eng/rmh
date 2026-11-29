'use strict';
// Runtime authorization matrix through the real PostgREST + GoTrue stack.
// Expected results come from spec/expected-access.cjs (independent of hms.role_permissions).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { PRINCIPALS, PROBES } = require('./spec/expected-access.cjs');

let st, pr, sc, version;
before(async () => {
  st = L.loadState();
  pr = await S.principals(st);
  sc = await S.buildScenario(st, pr);
  version = await S.policyVersion(st);
  if (!sc.checkIn.ok || !sc.consult.ok)
    console.log(
      `# scenario state change: check-in=${sc.checkIn.message || 'ok'} consult=${sc.consult.message || 'ok'}`,
    );
});

function classify(probe, res) {
  if (!res.ok) return L.isDenied(res) ? 'D' : 'A'; // business-rule errors mean authorisation passed
  if (probe.nullIsDenied && (res.data === null || res.data === undefined)) return 'D';
  return 'A';
}

for (const probe of PROBES) {
  test(`matrix: ${probe.rpc}: ${probe.note}`, async () => {
    const version2 = await S.policyVersion(st);
    const args = S.argsFor(probe.args, st, sc, version2);
    const wrong = [];
    for (const who of PRINCIPALS) {
      if ((probe.unspecified || []).includes(who)) continue;
      if (probe.knownDefects && probe.knownDefects[who]) continue; // asserted in 07-defect-repro.test.cjs
      // Mutating probes need a fresh argument set per principal (unique slugs).
      const a = probe.args === 'contentSave' ? S.argsFor('contentSave', st, sc, version2) : args;
      const res = await L.rpc(pr[who], probe.rpc, a);
      const got = classify(probe, res);
      const want = probe.allow.includes(who) ? 'A' : 'D';
      if (got !== want)
        wrong.push(`${who}: expected ${want} got ${got} (${res.ok ? 'ok' : res.message.slice(0, 60)})`);
    }
    assert.deepEqual(wrong, [], `${probe.rpc} access differs from spec`);
  });
}

test('AAL1 (password only, no TOTP) sessions of every staff role are refused by every staff probe', async () => {
  const wrong = [];
  const staffKeys = ['reception1', 'billing1', 'doctorA', 'doctorB', 'nurse1', 'content1', 'admin1'];
  for (const key of staffKeys) {
    const c = await L.signIn(st.users[key]);
    for (const probe of PROBES) {
      if (
        [
          'hms_my_bookings',
          'hms_v3_patient_records',
          'hms_v3_preferences',
          'hms_v4_find_booking',
          'hms_v3_invoice',
          'hms_v4_cancel_quote',
          'hms_v3_move_slots',
        ].includes(probe.rpc)
      )
        continue; // patient-facing
      const res = await L.rpc(c, probe.rpc, S.argsFor(probe.args, st, sc, version));
      if (classify(probe, res) !== 'D') wrong.push(`${key} AAL1 ${probe.rpc}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('data scoping: billing sees money but no patient identity; doctor B sees nothing of doctor A; reception sees names', async () => {
  const bill = await L.rpc(pr.bill1, 'hms_staff_appointments', {
    p_org: sc.p_org,
    p_branch: sc.p_branch,
    p_date: null,
  });
  assert.ok(bill.ok && bill.data.length >= 2);
  assert.ok(
    bill.data.every((r) => r.patient === null && r.patientId === null),
    'billing saw patient identity',
  );
  assert.ok(
    bill.data.some((r) => r.feePaise !== null),
    'billing should see fees',
  );
  const dB = await L.rpc(pr.docB, 'hms_staff_appointments', {
    p_org: sc.p_org,
    p_branch: sc.p_branch,
    p_date: null,
  });
  assert.ok(dB.ok);
  assert.ok(
    dB.data.every((r) => r.doctor === 'Dr QA B'),
    "doctor B saw another doctor's appointment",
  );
  assert.ok(!dB.data.some((r) => r.id === sc.apptA));
  const rec = await L.rpc(pr.rec1, 'hms_staff_appointments', {
    p_org: sc.p_org,
    p_branch: sc.p_branch,
    p_date: null,
  });
  assert.ok(rec.data.some((r) => r.patient === 'QA Patient A'));
  assert.ok(
    rec.data.every((r) => r.feePaise === null),
    'reception should not see fees',
  );
});

test("patient isolation: B never receives A's bookings, invoices or records", async () => {
  const mine = await L.rpc(pr.pB, 'hms_my_bookings', { p_slug: st.org1.slug });
  assert.ok(mine.ok && mine.data.every((b) => b.id !== sc.apptA && b.id));
  const rec = await L.rpc(pr.pB, 'hms_v3_patient_records', { p_slug: st.org1.slug });
  assert.ok(rec.ok);
  assert.notEqual(rec.data.profile && rec.data.profile.mrn, sc.mrnA);
  const inv = await L.rpc(pr.pB, 'hms_v3_invoice', { p_id: sc.apptA });
  assert.ok(L.isDenied(inv), "B read A's invoice");
});

test('guessing identifiers: sequential references and MRNs yield nothing to a non-owner', async () => {
  const ref = sc.refA; // e.g. BK-0000007
  const m = ref.match(/^BK-([0-9A-Z]{7})$/);
  assert.ok(m, 'reference format ' + ref);
  const found = [];
  for (let n = 1; n <= 40; n++) {
    const guess = 'BK-' + n.toString(36).toUpperCase().padStart(7, '0');
    const r = await L.rpc(pr.pB, 'hms_v4_find_booking', {
      p_slug: st.org1.slug,
      p_branch: 'MAIN',
      p_reference: guess,
      p_identity: 'QA Patient A',
    });
    if (r.ok && r.data) found.push(guess);
  }
  assert.deepEqual(found, [], 'non-owner resolved a booking by guessing');
  // the references ARE guessable (informational): record sequence evidence for the identifier finding
  console.log(`# references are sequential base-36: ${sc.refA} and ${sc.refB}`);
});

test('membership revocation takes effect on the next call without re-login', async () => {
  const c = await L.signInAal2(st.users.billing1);
  const before = await L.rpc(c, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' });
  assert.ok(before.ok && before.data);
  L.sql(`update hms.memberships set active=false where id='${st.memberships.billing1}'`);
  try {
    const after = await L.rpc(c, 'hms_staff_appointments', {
      p_org: sc.p_org,
      p_branch: sc.p_branch,
      p_date: null,
    });
    assert.ok(L.isDenied(after), 'revoked member still served: ' + JSON.stringify(after).slice(0, 120));
  } finally {
    L.sql(`update hms.memberships set active=true where id='${st.memberships.billing1}'`);
  }
});

test('role removal takes effect on the next call', async () => {
  const c = await L.signInAal2(st.users.reception2);
  const ok = await L.rpc(c, 'hms_staff_slots', {
    p_org: sc.p_org,
    p_branch: sc.p_branch,
    p_date: S.tomorrow(),
  });
  assert.ok(ok.ok, ok.message);
  L.sql(`delete from hms.user_roles where membership_id='${st.memberships.reception2}'`);
  try {
    const after = await L.rpc(c, 'hms_staff_slots', {
      p_org: sc.p_org,
      p_branch: sc.p_branch,
      p_date: S.tomorrow(),
    });
    assert.ok(L.isDenied(after));
  } finally {
    L.sql(
      `insert into hms.user_roles values ('${st.org1.id}','${st.memberships.reception2}','${st.branches.main.id}','receptionist') on conflict do nothing`,
    );
  }
});

test('patient OTP sign-in works with Supabase test OTP and yields a session that can book-list but not use staff APIs', async () => {
  const c = L.anonClient();
  const phone = '+919000000001';
  const a = await c.auth.signInWithOtp({ phone });
  assert.ok(!a.error, a.error && a.error.message);
  const v = await c.auth.verifyOtp({ phone, token: '123456', type: 'sms' });
  assert.ok(!v.error, v.error && v.error.message);
  const list = await L.rpc(c, 'hms_my_bookings', { p_slug: st.org1.slug });
  assert.ok(list.ok);
  const staff = await L.rpc(c, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' });
  assert.ok(classify({ nullIsDenied: true }, staff) === 'D');
});
