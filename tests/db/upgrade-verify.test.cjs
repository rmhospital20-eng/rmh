'use strict';
// Runs AFTER tests/db/upgrade.cjs has migrated an existing database (base 018, or 019 with HMS_UPGRADE_BASE) to the latest
// migration. Not part of `pnpm test:db` (see suites.cjs). Synthetic data only.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const U = require('./upgrade-lib.cjs');

let st, snap, base, from018;
before(() => {
  st = L.loadState();
  snap = JSON.parse(fs.readFileSync(path.join(__dirname, '.state', 'upgrade-snapshot.json'), 'utf8'));
  base = snap.baseVersion;
  from018 = base === '202611240018';
});

test('the vulnerable baseline really was vulnerable (so the checks below are not vacuous)', () => {
  assert.deepEqual(snap.baseline, {
    r2_service_accepts_unauthenticated_actor: true,
    d2_audit_row_updatable_by_owner: true,
    d1_super_admin_lists_patients: true,
    historical_relationship_live_before: true,
  });
});

test('every migration after the base is recorded, in order, and nothing else was added to the history', () => {
  assert.equal(
    L.scalar(`select max(version) from supabase_migrations.schema_migrations`),
    U.latestMigration(),
  );
  const applied = L.rows(`select version from supabase_migrations.schema_migrations order by version`).map(
    (r) => r.version,
  );
  assert.equal(applied[0], '202611240001');
  assert.equal(new Set(applied).size, applied.length);
  for (const t of [
    'staff_onboarding',
    'security_events',
    'security_policy',
    'operation_grants',
    'audit_chain_heads',
    'care_assignment_events',
  ])
    assert.equal(L.scalar(`select to_regclass('hms.${t}') is not null`), true, t);
  if (from018)
    assert.equal(
      Number(L.scalar('select count(*) from hms.staff_onboarding')),
      0,
      'no onboarding rows are invented',
    );
});

test('every existing row is preserved: counts and content hashes over the ORIGINAL columns of every table', () => {
  for (const [t, was] of Object.entries(snap.tables)) {
    const now = U.project(t, was.cols);
    assert.deepEqual({ n: now.n, h: now.h }, { n: was.n, h: was.h }, `${t} changed during the upgrade`);
  }
});

test('migration 022 caused no data loss: finance and clinical rows are still there and now immutable', () => {
  assert.ok(Number(L.scalar('select count(*) from hms.payments')) >= 1);
  assert.throws(() => L.sql(`update hms.clinical_notes set body='tampered'`), /IMMUTABLE_RECORD/);
  assert.throws(() => L.sql(`update hms.payments set amount_paise=1`), /IMMUTABLE_RECORD/);
  assert.throws(() => L.sql(`update hms.audit_logs set action='tampered'`), /IMMUTABLE_RECORD/);
});

test('audit chain: rows that existed before are not rewritten, each stream commits to them, and the chain verifies', () => {
  const org = st.org1.id;
  for (const kind of ['audit', 'security']) {
    const v = JSON.parse(L.sql(`select hms_private.verify_stream('${kind}','${org}')::text`));
    assert.equal(v.ok, true, kind + ' ' + JSON.stringify(v));
  }
  const head = L.one(`select pre_rows, pre_max_id from hms.audit_chain_heads where stream='audit:${org}'`);
  assert.equal(
    head.pre_rows,
    Number(
      L.scalar(
        `select count(*) from hms.audit_logs where organization_id='${org}' and id<=${head.pre_max_id}`,
      ),
    ),
  );
  assert.ok(head.pre_rows > 0, 'the stream committed to the pre-existing rows');
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.audit_logs where organization_id='${org}' and id<=${head.pre_max_id} and seq is not null`,
      ),
    ),
    0,
    'old rows were never given chain values',
  );
  // new activity is sealed and the chain stays unbroken
  L.sql(`select hms_private.v3_audit('${org}','${st.branches.main.id}','qa.after-upgrade','qa',null)`);
  const last = L.one(
    `select seq from hms.audit_logs where organization_id='${org}' and action='qa.after-upgrade'`,
  );
  assert.equal(
    last.seq,
    1 +
      Number(
        L.scalar(
          `select max(seq) from hms.audit_logs where organization_id='${org}' and action<>'qa.after-upgrade' and seq is not null`,
        ) || 0,
      ),
  );
  assert.equal(JSON.parse(L.sql(`select hms_private.verify_stream('audit','${org}')::text`)).ok, true);
});

test('policy defaults exist for an organisation that never had a policy row', () => {
  assert.equal(
    Number(L.scalar(`select hms_private.policy_value('${st.org1.id}','continuing_care_days')`)),
    90,
  );
  assert.equal(
    Number(L.scalar(`select hms_private.policy_value('${st.org1.id}','active_access_hours')`)),
    48,
  );
});

test('the retired actor-parameter upload functions are closed; the grant-based ones exist', () => {
  for (const fn of ['hms_v3_document_add', 'hms_v4_paper_add']) {
    const g = L.one(
      `select has_function_privilege('service_role',p.oid,'EXECUTE') s from pg_proc p where p.proname='${fn}'`,
    );
    assert.equal(g.s, false, fn);
  }
  assert.equal(
    L.scalar(
      `select count(*) from pg_proc where proname in ('hms_v5_document_add','hms_v5_paper_add','hms_v5_invite_staff')`,
    ),
    3,
  );
});

if (from018) {
  test('FAIL-CLOSED (base 018): pre-existing staff, including the administrator, are denied until attested', async () => {
    const admin = await L.signInAal2(st.users.admin1);
    assert.equal(
      (await L.rpc(admin, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' })).data,
      null,
    );
    assert.ok(
      L.isDenied(await L.rpc(admin, 'hms_v3_team', { p_org: st.org1.id, p_branch: st.branches.main.id })),
    );
    const rec = await L.signInAal2(st.users.reception1);
    assert.ok(
      L.isDenied(
        await L.rpc(rec, 'hms_staff_patients', {
          p_org: st.org1.id,
          p_branch: st.branches.main.id,
          p_search: null,
        }),
      ),
    );
  });
} else {
  test('base 019: staff who were already onboarded keep access across the upgrade, with the same approved factors', async () => {
    const admin = await L.signInAal2(st.users.admin1);
    const ctx = await L.rpc(admin, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' });
    assert.ok(ctx.ok && ctx.data && ctx.data.roles.includes('super_admin'), JSON.stringify(ctx));
    assert.ok((await L.rpc(admin, 'hms_v3_team', { p_org: st.org1.id, p_branch: st.branches.main.id })).ok);
  });
}

test('patients are unaffected: their bookings, invoices and care records are still served', async () => {
  const pA = await L.signIn(st.users.pA);
  const mine = await L.rpc(pA, 'hms_my_bookings', { p_slug: st.org1.slug });
  assert.ok(mine.ok, mine.message);
  assert.ok(JSON.stringify(mine.data).includes(snap.seeded.apptA), 'booking A still visible to its owner');
  const slot =
    L.rows(`select s.id from hms.appointment_slots s where s.doctor_id='${st.doctors.doctorA}' and s.starts_at>now()
    and not exists(select 1 from hms.appointments a where a.slot_id=s.id) order by s.starts_at offset 5 limit 1`)[0];
  const pC = await L.signIn(st.users[st.poolKeys[58]]);
  const fresh = await S.book(pC, st, { slot: slot.id, name: 'QA Patient C after upgrade' });
  assert.ok(fresh.ok, 'new bookings still work after the upgrade: ' + fresh.message);
});

test('payment invariants survive: the paid invoice stays settled and a duplicate capture is idempotent', async () => {
  const { orderId, paymentId, amount, appointment } = snap.seeded.paid;
  assert.equal(
    Number(L.scalar(`select count(*) from hms.payments where provider_payment_id='${paymentId}'`)),
    1,
  );
  const again = await L.rpc(L.serviceClient(), 'hms_capture_payment', {
    p_order: orderId,
    p_payment: paymentId,
    p_amount: amount,
    p_currency: 'INR',
    p_event: null,
    p_digest: null,
  });
  assert.ok(again.ok, again.message);
  assert.equal(
    Number(L.scalar(`select count(*) from hms.payments where provider_payment_id='${paymentId}'`)),
    1,
    'no second payment row',
  );
  assert.equal(
    L.scalar(`select i.status from hms.invoices i where i.appointment_id='${appointment}'`),
    'settled',
  );
});

if (from018) {
  test('owner attestation script restores access for exactly the people listed, and only them', async () => {
    const real = fs.readFileSync(path.join(L.ROOT, 'supabase', 'setup', '02_attest_staff.sql'), 'utf8');
    const emails = [
      'admin1',
      'reception1',
      'reception2',
      'doctorA',
      'doctorB',
      'billing1',
      'content1',
      'nurse1',
    ]
      .map((k) => `'${st.users[k].email}'`)
      .join(',');
    const script = real
      .replace("'REPLACE_HOSPITAL_SLUG'", `'${st.org1.slug}'`)
      .replace("'REPLACE_in_person_or_second_channel'", "'in_person'")
      .replace("'REPLACE_short_note_without_ID_numbers'", "'upgrade test, synthetic staff'")
      .replace("'REPLACE_type_CONFIRMED_IN_PERSON_after_checking_each_person'", "'CONFIRMED_IN_PERSON'")
      .replace("ARRAY['REPLACE_EMAIL_1']", `ARRAY[${emails}]`);
    assert.throws(() => L.script(real), /Replace all setup placeholders/);
    L.script(script);
    const admin = await L.signInAal2(st.users.admin1);
    assert.deepEqual(
      (await L.rpc(admin, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' })).data.roles,
      ['super_admin'],
    );
    const rec = await L.signInAal2(st.users.reception1);
    assert.ok(
      (
        await L.rpc(rec, 'hms_staff_patients', {
          p_org: st.org1.id,
          p_branch: st.branches.main.id,
          p_search: null,
        })
      ).ok,
    );
    const unlisted = await L.signInAal2(st.users.crossbranch1);
    assert.ok(
      L.isDenied(
        await L.rpc(unlisted, 'hms_staff_patients', {
          p_org: st.org1.id,
          p_branch: st.branches.br2.id,
          p_search: null,
        }),
      ),
      'an unlisted staff member stays denied',
    );
    assert.equal(
      Number(L.scalar(`select count(*) from hms.staff_onboarding where source='owner_attestation'`)),
      8,
    );
  });
}

test('D-1 on the upgraded database: super_admin can no longer list patients; reception still can', async () => {
  const admin = await L.signInAal2(st.users.admin1);
  assert.ok(
    L.isDenied(
      await L.rpc(admin, 'hms_staff_patients', {
        p_org: st.org1.id,
        p_branch: st.branches.main.id,
        p_search: null,
      }),
    ),
  );
  const rec = await L.signInAal2(st.users.reception1);
  assert.ok(
    (
      await L.rpc(rec, 'hms_staff_patients', {
        p_org: st.org1.id,
        p_branch: st.branches.main.id,
        p_search: null,
      })
    ).ok,
  );
});

test('care conversion: a live visit stays readable (active); a HISTORICAL visit is not granted access; nothing is auto-signed', async () => {
  const doc = await L.signInAal2(st.users.doctorA);
  const live = await L.rpc(doc, 'hms_v3_care', { p_id: snap.seeded.apptA });
  assert.ok(live.ok, 'the consultation in progress at upgrade time must not be cut off: ' + live.message);
  const hist = await L.rpc(doc, 'hms_v3_care', { p_id: snap.seeded.historical });
  assert.ok(L.isDenied(hist), 'a visit completed before the upgrade gets no automatic chart access');
  const states =
    L.rows(`select a.id, hms_private.care_state(ca.revoked_at,ca.phase,ca.access_expires_at) s from hms.appointments a
    join hms.care_assignments ca on ca.patient_id=a.patient_id and ca.doctor_id=a.doctor_id where a.id in ('${snap.seeded.apptA}','${snap.seeded.historical}','${snap.seeded.apptB}')`);
  const byId = Object.fromEntries(states.map((r) => [r.id, r.s]));
  assert.equal(byId[snap.seeded.apptA], 'active');
  assert.equal(byId[snap.seeded.historical], 'pending');
  assert.equal(byId[snap.seeded.apptB], 'pending');
  assert.equal(
    Number(L.scalar(`select count(*) from hms.encounters where status<>'draft'`)),
    0,
    'no historical encounter was marked signed',
  );
});

test('the existing clinical draft is intact and still readable by the assigned doctor during the live visit', async () => {
  const doc = await L.signInAal2(st.users.doctorA);
  const r = await L.rpc(doc, 'hms_clinical_draft', { p_id: snap.seeded.apptA, p_note: null });
  assert.ok(r.ok, r.message);
  assert.equal(r.data.note, 'upgrade-path synthetic note');
});
