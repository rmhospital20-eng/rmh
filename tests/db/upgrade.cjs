'use strict';
// Upgrade-path test (Phase 1A): an EXISTING installation at migration 018 with representative synthetic records is
// upgraded with only the newer migrations, and data, role boundaries, booking and payment invariants must survive.
// This is separate from `pnpm test:db`, which proves a FRESH installation through all migrations.
//
// DESTRUCTIVE to the disposable stack only (resets it to 018 first, then migrates forward). Requires the same
// opt-in and guard as setup.cjs. Usage:  HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local node tests/db/upgrade.cjs
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');

// Base version of the installation being upgraded: default 018 (before onboarding); HMS_UPGRADE_BASE=202611240019 upgrades from 019.
const BASE_VERSION = process.env.HMS_UPGRADE_BASE || '202611240018';
if (!['202611240018', '202611240019'].includes(BASE_VERSION))
  throw new Error('HMS_UPGRADE_BASE must be 202611240018 or 202611240019');
const U = require('./upgrade-lib.cjs');
const wd = process.env.HMS_SUPABASE_WORKDIR ? ['--workdir', process.env.HMS_SUPABASE_WORKDIR] : [];
const SNAP = path.join(__dirname, '.state', 'upgrade-snapshot.json');
function sh(cmd, args, opts = {}) {
  console.log('$', cmd, args.join(' '));
  const r = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    cwd: L.ROOT,
    ...opts,
  });
  if (r.status !== 0) throw new Error(`${cmd} ${args[0]} failed (${r.status})`);
}
// Core node:http, not global fetch: after a spawnSync restart of the gateway, an awaited fetch was observed to stay
// pending with nothing keeping the event loop alive, so the process exited 0 in silence.
function probe(url, key) {
  return new Promise((resolve) => {
    const req = http.get(url, { headers: { apikey: key }, timeout: 3000 }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(0);
    });
    req.on('error', () => resolve(0));
  });
}
async function waitForApi() {
  const e = L.stackEnv();
  for (let i = 0; i < 60; i++) {
    if ((await probe(e.API_URL + '/auth/v1/health', e.ANON_KEY)) === 200) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('API did not come back after reset');
}

/** Evidence that the BASE really has the weaknesses Phase 1B closes (so the verification below is not vacuous). */
async function baselineEvidence(st, seeded) {
  const a = L.one(
    `select organization_id org, branch_id branch, patient_id patient from hms.appointments where id='${seeded.apptA}'`,
  );
  const doc = L.serviceClient();
  const r2 = await L.rpc(doc, 'hms_v3_document_add', {
    p_org: a.org,
    p_branch: a.branch,
    p_patient: a.patient,
    p_appointment: seeded.apptA,
    p_actor: st.users.doctorA.id,
    p_path: `${a.org}/${a.patient}/${randomUUID()}`,
    p_mime: 'application/pdf',
    p_bytes: 100,
    p_name: 'baseline.pdf',
    p_type: 'report',
    p_release: false,
  });
  let d2 = true;
  try {
    L.script(
      `begin; update hms.audit_logs set action='tampered' where id=(select min(id) from hms.audit_logs); rollback;`,
    );
  } catch {
    d2 = false;
  }
  const admin = await L.signInAal2(st.users.admin1);
  const d1 = await L.rpc(admin, 'hms_staff_patients', { p_org: a.org, p_branch: a.branch, p_search: null });
  const hist = L.scalar(
    `select count(*) from hms.care_assignments ca join hms.appointments x on x.patient_id=ca.patient_id and x.doctor_id=ca.doctor_id where x.id='${seeded.historical}' and ca.revoked_at is null`,
  );
  return {
    r2_service_accepts_unauthenticated_actor: r2.ok === true,
    d2_audit_row_updatable_by_owner: d2,
    d1_super_admin_lists_patients: d1.ok === true,
    historical_relationship_live_before: Number(hist) > 0,
  };
}

const st0 = () => L.loadState();
async function seed() {
  const st = L.loadState();
  const pr = await S.principals(st);
  const sc = await S.buildScenario(st, pr); // bookings A and B, check-in and consultation started
  const note = await L.rpc(pr.docA, 'hms_clinical_draft', {
    p_id: sc.apptA,
    p_note: 'upgrade-path synthetic note',
  });
  if (!note.ok) throw new Error('seed clinical note failed: ' + note.message);
  // A paid online booking (synthetic provider identifiers, fake amounts).
  const payer = await L.signIn(st.users[st.poolKeys[59]]);
  const slot = L.rows(
    `select s.id from hms.appointment_slots s where s.doctor_id='${st.doctors.doctorB}' and s.starts_at>now()
     and not exists(select 1 from hms.appointments a where a.slot_id=s.id) order by s.starts_at offset 3 limit 1`,
  )[0];
  const b = await S.book(payer, st, { slot: slot.id, name: 'QA Upgrade Payer', payment: 'online' });
  if (!b.ok) throw new Error('seed online booking failed: ' + b.message);
  const userId = L.scalar(`select booking_user_id from hms.appointments where id='${b.data.id}'`);
  const claim = await L.rpc(L.serviceClient(), 'hms_claim_order', {
    p_user: userId,
    p_appointment: b.data.id,
  });
  const orderId = 'order_QAUP' + randomUUID().replace(/-/g, '').slice(0, 12);
  await L.rpc(L.serviceClient(), 'hms_attach_order', {
    p_invoice: claim.data.invoiceId,
    p_claim: claim.data.claim,
    p_order: orderId,
    p_amount: claim.data.amount,
  });
  const paymentId = 'pay_QAUP' + randomUUID().replace(/-/g, '').slice(0, 12);
  const cap = await L.rpc(L.serviceClient(), 'hms_capture_payment', {
    p_order: orderId,
    p_payment: paymentId,
    p_amount: claim.data.amount,
    p_currency: 'INR',
    p_event: null,
    p_digest: null,
  });
  if (!cap.ok) throw new Error('seed capture failed: ' + cap.message);
  // A HISTORICAL visit: checked in, consulted and completed before the upgrade. It must NOT silently keep chart access.
  const histPatient = await require('./fixtures.cjs').newPatient('hist'); // a fresh account: never collides with the pool the later suites use
  const [hs] = S.freeSlots(st.doctors.doctorA, 1);
  const hist = await S.book(histPatient, st, { slot: hs.id, name: 'QA Upgrade Historical' });
  if (!hist.ok) throw new Error('seed historical booking failed: ' + hist.message);
  await L.rpc(pr.rec1, 'hms_change_status', { p_id: hist.data.id, p_status: 'checked_in' });
  await L.rpc(pr.docA, 'hms_change_status', { p_id: hist.data.id, p_status: 'in_consultation' });
  const done = await L.rpc(pr.docA, 'hms_change_status', { p_id: hist.data.id, p_status: 'completed' });
  if (!done.ok) throw new Error('seed completion failed: ' + done.message);
  return {
    historical: hist.data.id,
    apptA: sc.apptA,
    apptB: sc.apptB,
    paid: { appointment: b.data.id, orderId, paymentId, amount: claim.data.amount },
  };
}

(async () => {
  L.stackEnv(); // runs the guard: opt-in, ports, container and database identity
  sh('supabase', ['db', 'reset', '--local', '--version', BASE_VERSION, ...wd]);
  sh('docker', ['restart', 'supabase_kong_hms-phase0-local']);
  await waitForApi();
  const applied = L.scalar(`select max(version) from supabase_migrations.schema_migrations`);
  if (applied !== BASE_VERSION) throw new Error(`expected ${BASE_VERSION}, database is at ${applied}`);
  const has019 = L.scalar(`select to_regclass('hms.staff_onboarding') is not null`);
  if (BASE_VERSION === '202611240018' && has019) throw new Error('baseline must not contain migration 019');
  if (BASE_VERSION === '202611240019' && !has019) throw new Error('baseline must contain migration 019');
  if (L.scalar(`select to_regclass('hms.audit_chain_heads') is not null`))
    throw new Error('baseline must not contain migration 023');
  sh('node', ['tests/db/setup.cjs']);
  const seeded = await seed();
  const baseline = await baselineEvidence(st0(), seeded);
  console.log('Vulnerable-baseline evidence:', JSON.stringify(baseline));
  fs.mkdirSync(path.dirname(SNAP), { recursive: true });
  fs.writeFileSync(
    SNAP,
    JSON.stringify(
      {
        takenAt: new Date().toISOString(),
        baseVersion: BASE_VERSION,
        seeded,
        baseline,
        tables: U.snapshot(BASE_VERSION),
      },
      null,
      2,
    ),
  );
  console.log('Snapshot at migration', BASE_VERSION, 'written.');
  sh('supabase', ['migration', 'up', '--local', ...wd]);
  sh('node', ['--test', '--test-concurrency=1', 'tests/db/upgrade-verify.test.cjs']);
  console.log('Re-running the phase 1B suites on the upgraded database ...');
  // Role boundaries, booking concurrency and payment invariants on the UPGRADED database.
  sh('node', [
    '--test',
    '--test-concurrency=1',
    'tests/db/03-authz-matrix.test.cjs',
    'tests/db/04-concurrency.test.cjs',
    'tests/db/05-integrity.test.cjs',
    'tests/db/10-session-bound-and-admin-safety.test.cjs',
    'tests/db/11-least-privilege.test.cjs',
    'tests/db/12-immutability.test.cjs',
    'tests/db/13-audit-integrity.test.cjs',
    'tests/db/14-care-lifecycle.test.cjs',
  ]);
  console.log('UPGRADE PATH VERIFIED');
})().catch((e) => {
  console.error('UPGRADE TEST FAILED:', e.message);
  process.exit(1);
});
