'use strict';
// New staff can be onboarded with NO authenticator while the hospital policy mfa_required is off (migration 048).
// While it is required, nothing changes: confirmation still needs an AAL2 session on exactly one verified factor.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const { newAuthUser, inviteStaff, attestedStaff, onboardingRow } = require('./fixtures.cjs');

let st, org, branch, inviter, verifier;
const setPolicy = (value) =>
  L.script(`insert into hms.security_policy(organization_id,mfa_required) values ('${org}',${value})
   on conflict (organization_id) do update set mfa_required=excluded.mfa_required, updated_at=now();`);
const context = (c) => L.rpc(c, 'hms_staff_context', { p_slug: st.org1.slug, p_branch: 'MAIN' });
const verifyIdentity = (c, id) =>
  L.rpc(c, 'hms_v5_onboarding_verify_identity', {
    p_id: id,
    p_method: 'in_person',
    p_note: 'checked staff ID card at reception',
    p_correlation: randomUUID(),
  });
const confirm = (c, code) =>
  L.rpc(c, 'hms_v5_onboarding_confirm', { p_code: code, p_correlation: randomUUID() });
const approve = (c, id) => L.rpc(c, 'hms_v5_onboarding_approve', { p_id: id, p_correlation: randomUUID() });

/** Invited by the first administrator. The invitee has signed in with a password only and has NO authenticator. */
async function invited() {
  const u = await newAuthUser('noauth');
  const inv = await inviteStaff(inviter, {
    org,
    branch,
    user: u.id,
    name: 'QA No Authenticator',
    role: 'receptionist',
  });
  assert.ok(inv.ok, 'invite failed: ' + inv.message);
  return { u, id: inv.data, c: await L.signIn(u) };
}

before(async () => {
  st = L.loadState();
  org = st.org1.id;
  branch = st.branches.main.id;
  setPolicy(true);
  inviter = await L.signInAal2(st.users.admin1);
  const second = await attestedStaff('adminc', 'super_admin');
  verifier = await L.signInAal2(second);
});
after(() => setPolicy(true));

test('policy off: the invitee is told no authenticator is needed, and where onboarding stands', async () => {
  setPolicy(false);
  const o = await invited();
  const r = await L.rpc(o.c, 'hms_v5_onboarding_status', {});
  assert.ok(r.ok, r.message);
  assert.equal(r.data.mfaRequired, false);
  assert.equal(r.data.state, 'invited');
});

test('policy on: the same call says an authenticator is required', async () => {
  setPolicy(true);
  const o = await invited();
  const r = await L.rpc(o.c, 'hms_v5_onboarding_status', {});
  assert.ok(r.ok, r.message);
  assert.equal(r.data.mfaRequired, true);
});

test('a user with no onboarding record learns nothing', async () => {
  const c = await L.signIn(st.users.noroles1);
  const r = await L.rpc(c, 'hms_v5_onboarding_status', {});
  assert.ok(!r.ok || r.data === null);
});

test('policy off: invite -> identity -> confirm -> approve works with a password-only session', async () => {
  setPolicy(false);
  const o = await invited();
  const v = await verifyIdentity(verifier, o.id);
  assert.ok(v.ok && v.data.ok, 'verify failed: ' + v.message);
  const c1 = await confirm(o.c, v.data.code);
  assert.ok(
    c1.ok && c1.data.ok,
    'confirm without authenticator failed: ' + JSON.stringify(c1.data || c1.message),
  );
  const a = await approve(verifier, o.id);
  assert.ok(a.ok && a.data.ok, 'approve failed: ' + (a.message || JSON.stringify(a.data)));
  assert.equal((await onboardingRow(o.id)).state, 'active');
  const ctx = await context(await L.signIn(o.u));
  assert.ok(
    ctx.ok && ctx.data && ctx.data.roles.includes('receptionist'),
    'new staff member must get access',
  );

  // Fails closed: once the authenticator is required again, an account approved without one has no access until
  // it is onboarded again with an authenticator.
  setPolicy(true);
  assert.equal(L.scalar(`select hms_private.user_onboarding_active('${o.u.id}','${org}')`), false);
  const after = await context(await L.signIn(o.u));
  assert.ok(!after.ok || after.data === null);
});

test('policy off: a wrong code is still refused and counted', async () => {
  setPolicy(false);
  const o = await invited();
  const v = await verifyIdentity(verifier, o.id);
  assert.ok(v.ok && v.data.ok);
  const wrong = v.data.code === '00000000' ? '11111111' : '00000000';
  const c1 = await confirm(o.c, wrong);
  assert.ok(c1.ok && c1.data.ok === false && c1.data.reason === 'CODE_INVALID', JSON.stringify(c1.data));
  assert.equal((await onboardingRow(o.id)).state, 'identity_verified');
});

test('policy on: confirmation still needs an AAL2 session on a verified factor', async () => {
  setPolicy(true);
  const o = await invited();
  const v = await verifyIdentity(verifier, o.id);
  assert.ok(v.ok && v.data.ok);
  const c1 = await confirm(o.c, v.data.code);
  assert.ok(c1.ok && c1.data.ok === false && c1.data.reason === 'AAL2_REQUIRED', JSON.stringify(c1.data));
  assert.equal((await onboardingRow(o.id)).state, 'identity_verified');
});
