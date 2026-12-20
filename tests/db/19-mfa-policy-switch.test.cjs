'use strict';
// Authenticator (TOTP / AAL2) is a per-hospital security-policy setting (migration 046). Default: required.
// Off: existing onboarded staff may use a password-only session; every other check still applies.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const L = require('./lib.cjs');

let st, org, aal1Doctor, aal1Reception, aal1Admin, noRole;
const setPolicy = (value) =>
  L.script(`insert into hms.security_policy(organization_id,mfa_required) values ('${org}',${value})
   on conflict (organization_id) do update set mfa_required=excluded.mfa_required, updated_at=now();`);
const context = (c) => L.rpc(c, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' });

before(async () => {
  st = L.loadState();
  org = st.org1.id;
  aal1Doctor = await L.signIn(st.users.doctorA);
  aal1Reception = await L.signIn(st.users.reception1);
  aal1Admin = await L.signIn(st.users.admin1);
  noRole = await L.signIn(st.users.noroles1);
  setPolicy(true);
});
after(() => setPolicy(true));

test('default and explicit "required": a password-only session gets no staff context', async () => {
  assert.equal(L.scalar(`select hms_private.mfa_required('${org}')`), true);
  for (const c of [aal1Doctor, aal1Reception, aal1Admin]) {
    const r = await context(c);
    assert.ok(!r.ok || r.data === null, 'AAL1 must be refused while the authenticator is required');
  }
});

test('an organisation or policy row that does not exist fails closed (required)', () => {
  assert.equal(L.scalar(`select hms_private.mfa_required('00000000-0000-0000-0000-000000000001')`), true);
});

test('policy off: onboarded staff get their own context with a password-only session', async () => {
  setPolicy(false);
  const r = await context(aal1Doctor);
  assert.ok(r.ok && r.data, `doctor context expected, got ${r.message}`);
  assert.ok(r.data.roles.includes('doctor'));
  const a = await context(aal1Admin);
  assert.ok(a.data.roles.includes('super_admin'));
  const rc = await context(aal1Reception);
  assert.ok(rc.data.roles.includes('receptionist'));
});

test('policy off: a user without roles or onboarding still gets nothing', async () => {
  setPolicy(false);
  const r = await context(noRole);
  assert.ok(!r.ok || r.data === null);
});

test('policy off: role boundaries still apply (only the administrator can read the team list)', async () => {
  setPolicy(false);
  const args = { p_org: org, p_branch: st.branches.main.id };
  const denied = await L.rpc(aal1Reception, 'hms_staff_team', args);
  assert.ok(
    !denied.ok && L.isDenied(denied),
    `expected a refusal, got ${denied.ok ? 'success' : denied.message}`,
  );
  const allowed = await L.rpc(aal1Admin, 'hms_staff_team', args);
  assert.ok(allowed.ok, `administrator should be allowed, got ${allowed.message}`);
});

test('policy off: sensitive step-up (recent authenticator check) is not demanded', () => {
  setPolicy(false);
  assert.equal(L.scalar(`select hms_private.actor_recent_mfa('${st.users.admin1.id}','${org}')`), true);
});

test('switching back to required refuses password-only sessions again, and changes are audited', async () => {
  setPolicy(false);
  setPolicy(true);
  const r = await context(aal1Doctor);
  assert.ok(!r.ok || r.data === null);
  const n = L.scalar(
    `select count(*) from hms.security_events where event_type='policy.mfa_required_changed' and organization_id='${org}'`,
  );
  assert.ok(Number(n) >= 2, `expected audit rows, got ${n}`);
});

test('the setting is not reachable from browser roles', async () => {
  const r = await aal1Admin.from('security_policy').select('*');
  assert.ok(r.error || (r.data || []).length === 0);
  const f = await L.rpc(aal1Admin, 'mfa_required', { p_org: org });
  assert.ok(!f.ok);
});
