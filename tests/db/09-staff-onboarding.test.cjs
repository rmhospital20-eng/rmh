'use strict';
// Phase 1A regression suite: staff onboarding (D-11), recent-authentication, revocation, security events.
// Written test-first against docs/audits/2026-11-28-phase-1a/04-staff-onboarding-architecture-and-threat-model.md.
// All identities are synthetic (@qa.example.test); the stack is the guarded disposable one.
const { test, before, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');

let S, ORG, MAIN, SLUG, svc, adminA, adminB;
const {
  claimsOf,
  tokenOf,
  sessionIdOf,
  verifyFactor,
  enrolAndVerify,
  aal2With,
  newAuthUser,
  addMembership,
  attestedStaff,
  inviteStaff,
  onboardingRow,
  events,
} = require('./fixtures.cjs');
const staffDenied = async (c) =>
  L.isDenied(await L.rpc(c, 'hms_staff_patients', { p_org: ORG, p_branch: MAIN, p_search: null }));

/** invite -> invitee signs in, enrols TOTP -> returns what later steps need. */
async function startOnboarding({ role = 'receptionist', actor = adminA, enrol = true } = {}) {
  const u = await newAuthUser('invitee');
  const a = await L.signInAal2(actor);
  const guardRes = await L.rpc(a, 'hms_v5_onboarding_list', { p_org: ORG, p_branch: MAIN });
  assert.ok(guardRes.ok, 'actor must be a valid admin: ' + guardRes.message);
  const inv = await inviteStaff(a, { org: ORG, branch: MAIN, user: u.id, name: 'QA Invitee', role });
  assert.ok(inv.ok, 'invite failed: ' + inv.message);
  const c = await L.signIn(u);
  let factor = {};
  if (enrol) {
    factor = await enrolAndVerify(c, 'invitee-phone');
    assert.ok(!factor.error, factor.error && factor.error.message);
    u.totpSecret = factor.secret;
  }
  return { u, c, id: inv.data, factor };
}
const verifyIdentity = (client, id, extra = {}) =>
  L.rpc(client, 'hms_v5_onboarding_verify_identity', {
    p_id: id,
    p_method: 'in_person',
    p_note: 'checked staff ID card at reception',
    p_correlation: randomUUID(),
    ...extra,
  });
const confirmCode = (client, code) =>
  L.rpc(client, 'hms_v5_onboarding_confirm', { p_code: code, p_correlation: randomUUID() });
const approve = (client, id) =>
  L.rpc(client, 'hms_v5_onboarding_approve', { p_id: id, p_correlation: randomUUID() });

before(async () => {
  S = L.loadState();
  ORG = S.org1.id;
  MAIN = S.branches.main.id;
  SLUG = S.org1.slug;
  svc = L.serviceClient();
  adminA = S.users.admin1;
  try {
    adminB = await attestedStaff('adminb', 'super_admin');
  } catch (e) {
    // Without the attestation function (pre-019 schema) the tests that need a second administrator fail
    // individually; the D-11 tests below must still run and fail or pass on their own merits.
    console.log('# second administrator fixture unavailable: ' + String(e.message).split('\n')[0]);
  }
});

describe('D-11: the takeover is closed at the database boundary', () => {
  test('a password-only attacker who self-enrols a factor on a staff account gets no staff access', async () => {
    const victim = await newAuthUser('victim');
    addMembership(victim, 'receptionist'); // role present, owner has not enrolled a factor yet
    const attacker = await L.signIn(victim); // knows only the password
    const f = await enrolAndVerify(attacker, 'attacker-device');
    assert.ok(!f.error, 'precondition: GoTrue lets the first factor be enrolled at AAL1');
    assert.equal(claimsOf(await tokenOf(attacker)).aal, 'aal2', 'precondition: attacker reached AAL2');
    const ctx = await L.rpc(attacker, 'hms_staff_context', { p_slug: SLUG, p_branch: 'MAIN' });
    assert.equal(ctx.data, null, 'must not return a staff context');
    assert.ok(await staffDenied(attacker), 'direct RPC must be refused');
    const appts = await L.rpc(attacker, 'hms_staff_appointments', {
      p_org: ORG,
      p_branch: MAIN,
      p_date: null,
    });
    assert.ok(L.isDenied(appts));
  });

  test('an AAL1 session of a fully onboarded staff member is refused', async () => {
    const u = await attestedStaff('aal1only', 'receptionist');
    assert.ok(await staffDenied(await L.signIn(u)));
    assert.ok(!(await staffDenied(await L.signInAal2(u))), 'control: the AAL2 session works');
  });

  test('GoTrue itself refuses a second factor at AAL1 (documented platform behaviour)', async () => {
    const u = await attestedStaff('second', 'receptionist');
    const c = await L.signIn(u);
    const enr = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'attacker' });
    assert.ok(
      enr.error && /AAL2/i.test(enr.error.message),
      'expected AAL2 refusal, got ' + JSON.stringify(enr.error),
    );
  });

  test('a verified factor that was not approved fails the account closed, and removing it restores access', async () => {
    const u = await attestedStaff('injected', 'receptionist');
    const before = await L.signInAal2(u);
    assert.ok(!(await staffDenied(before)));
    L.sql(`insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,created_at,updated_at,secret)
           values ('${randomUUID()}','${u.id}','injected','totp','verified',now(),now(),'INJECTEDSECRET')`);
    assert.ok(await staffDenied(await aal2With(u, u.factorId, u.totpSecret)), 'new session must be refused');
    assert.ok(await staffDenied(before), 'even the previously valid session is refused (checked per call)');
    L.sql(`delete from auth.mfa_factors where user_id='${u.id}' and friendly_name='injected'`);
    assert.ok(
      !(await staffDenied(await aal2With(u, u.factorId, u.totpSecret))),
      'access returns once the unapproved factor is gone',
    );
  });

  test('a factor replaced outside the approved process does not restore access', async () => {
    const u = await attestedStaff('replaced', 'receptionist');
    const c = await L.signInAal2(u);
    const un = await c.auth.mfa.unenroll({ factorId: u.factorId });
    assert.ok(!un.error, un.error && un.error.message);
    const f = await enrolAndVerify(c, 'replacement');
    assert.ok(!f.error, 'precondition: re-enrolment is possible once no factor remains');
    const c2 = await L.signIn(u);
    const list = await c2.auth.mfa.listFactors();
    const nf = list.data.totp.find((x) => x.status === 'verified');
    const v = await verifyFactor(c2, nf.id, f.secret);
    assert.ok(!v.error, 'precondition: replacement reaches AAL2');
    assert.ok(await staffDenied(c2), 'new, unapproved factor must not carry staff access');
    assert.ok(await staffDenied(c), 'the old session carries nothing either');
  });

  test('a deleted session row stops an unexpired JWT immediately', async () => {
    const u = await attestedStaff('sessgone', 'receptionist');
    const c = await L.signInAal2(u);
    assert.ok(!(await staffDenied(c)));
    L.sql(`delete from auth.sessions where id='${await sessionIdOf(c)}'`);
    assert.ok(await staffDenied(c), 'JWT is still cryptographically valid but the session is gone');
  });

  test('patient phone-OTP accounts are unchanged', async () => {
    const pA = await L.signIn(S.users.pA);
    const r = await L.rpc(pA, 'hms_my_bookings', { p_slug: SLUG });
    assert.ok(r.ok, r.message);
  });
});

describe('onboarding: the approved path works end to end and only that path', () => {
  test('invite -> identity -> confirm -> approve activates access with the planned role', async () => {
    const o = await startOnboarding({ role: 'receptionist' });
    const row0 = onboardingRow(o.id);
    assert.equal(row0.state, 'invited');
    assert.equal(
      L.scalar(`select count(*) from hms.user_roles where membership_id='${row0.membership_id}'`),
      0,
      'no role before approval',
    );
    assert.equal(L.scalar(`select active from hms.memberships where id='${row0.membership_id}'`), false);
    assert.equal((await L.rpc(o.c, 'hms_staff_context', { p_slug: SLUG, p_branch: 'MAIN' })).data, null);
    assert.ok(await staffDenied(o.c), 'invitee with a verified factor still has no staff access');

    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    assert.ok(v.ok && v.data.ok, v.message);
    assert.match(v.data.code, /^\d{8}$/);
    assert.equal(onboardingRow(o.id).state, 'identity_verified');
    assert.ok(!JSON.stringify(onboardingRow(o.id)).includes(v.data.code), 'the code itself is never stored');

    const cf = await confirmCode(o.c, v.data.code);
    assert.ok(cf.ok && cf.data.ok, cf.message + JSON.stringify(cf.data));
    assert.equal(onboardingRow(o.id).state, 'confirmed');
    assert.ok(await staffDenied(o.c), 'confirmed is not yet approved');

    const ap = await approve(b, o.id);
    assert.ok(ap.ok && ap.data.ok, ap.message);
    const row = onboardingRow(o.id);
    assert.equal(row.state, 'active');
    assert.equal(L.scalar(`select active from hms.memberships where id='${row.membership_id}'`), true);
    assert.deepEqual(
      L.rows(`select role_key from hms.user_roles where membership_id='${row.membership_id}'`),
      [{ role_key: 'receptionist' }],
    );
    assert.ok(await staffDenied(o.c), 'approval deletes the invitee sessions: a clean sign-in is required');

    const fresh = await L.signInAal2(o.u);
    const ctx = await L.rpc(fresh, 'hms_staff_context', { p_slug: SLUG, p_branch: 'MAIN' });
    assert.deepEqual(ctx.data.roles, ['receptionist']);
    assert.ok(!(await staffDenied(fresh)));
  });

  test('the inviter cannot verify or approve their own invitation; the invitee cannot either', async () => {
    const o = await startOnboarding();
    const a = await L.signInAal2(adminA);
    assert.ok(L.isDenied(await verifyIdentity(a, o.id)), 'inviter must not verify');
    assert.ok(L.isDenied(await verifyIdentity(o.c, o.id)), 'invitee must not verify');
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    assert.ok(v.ok);
    assert.ok((await confirmCode(o.c, v.data.code)).data.ok);
    assert.ok(L.isDenied(await approve(a, o.id)), 'inviter must not approve');
    assert.ok(L.isDenied(await approve(o.c, o.id)), 'invitee must not approve');
    assert.ok((await approve(b, o.id)).ok, 'a different administrator can');
  });

  test('replayed steps fail: second verify, second confirm, second approve', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    assert.ok(v.ok);
    assert.equal((await verifyIdentity(b, o.id)).message, 'INVALID_STATE', 'verify twice');
    assert.ok((await confirmCode(o.c, v.data.code)).data.ok);
    const again = await confirmCode(o.c, v.data.code);
    assert.equal(again.data.ok, false, 'confirm twice');
    assert.ok((await approve(b, o.id)).ok);
    assert.equal((await approve(b, o.id)).message, 'INVALID_STATE', 'approve twice');
  });

  test('an expired invitation cannot be verified or approved', async () => {
    const o = await startOnboarding();
    L.sql(`update hms.staff_onboarding set invite_expires_at=now()-interval '1 minute' where id='${o.id}'`);
    const b = await L.signInAal2(adminB);
    assert.equal((await verifyIdentity(b, o.id)).message, 'INVITATION_EXPIRED');
    const o2 = await startOnboarding();
    const v = await verifyIdentity(b, o2.id);
    assert.ok((await confirmCode(o2.c, v.data.code)).data.ok);
    L.sql(`update hms.staff_onboarding set invite_expires_at=now()-interval '1 minute' where id='${o2.id}'`);
    assert.equal((await approve(b, o2.id)).message, 'INVITATION_EXPIRED');
    assert.ok(await staffDenied(await L.signInAal2(o2.u)));
  });

  test('an expired confirmation code is rejected', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    L.sql(`update hms.staff_onboarding set code_expires_at=now()-interval '1 minute' where id='${o.id}'`);
    const r = await confirmCode(o.c, v.data.code);
    assert.equal(r.data.ok, false);
    assert.equal(r.data.reason, 'CODE_EXPIRED');
  });

  test('five wrong codes lock the code; the old code then fails; re-verification issues a new one', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    let last;
    for (let i = 0; i < 5; i++) {
      last = await confirmCode(o.c, i === 0 ? '00000000' : String(10000000 + i));
      assert.equal(
        last.ok,
        true,
        'a wrong code returns a result (so the counter commits), it does not raise',
      );
      assert.equal(last.data.ok, false);
    }
    assert.equal(last.data.reason, 'CODE_LOCKED');
    assert.equal(onboardingRow(o.id).state, 'invited', 'must be re-verified by an administrator');
    const stale = await confirmCode(o.c, v.data.code);
    assert.equal(stale.data.ok, false, 'the original code no longer works');
    const v2 = await verifyIdentity(b, o.id);
    assert.ok(v2.ok && v2.data.code !== v.data.code);
    assert.ok((await confirmCode(o.c, v2.data.code)).data.ok);
  });

  test('confirm needs the invitee own AAL2 session and exactly one verified factor', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    const aal1 = await L.signIn(o.u);
    const r1 = await confirmCode(aal1, v.data.code);
    assert.ok(!r1.ok || r1.data.ok === false, 'AAL1 session must not confirm');
    assert.equal(onboardingRow(o.id).state, 'identity_verified');
    const c2 = await aal2With(o.u, o.factor.factorId, o.u.totpSecret);
    L.sql(`insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,created_at,updated_at,secret)
           values ('${randomUUID()}','${o.u.id}','extra','totp','verified',now(),now(),'EXTRA')`);
    const r2 = await confirmCode(c2, v.data.code);
    assert.equal(r2.data.ok, false);
    assert.equal(r2.data.reason, 'FACTOR_COUNT');
  });

  test('approval refuses when the factor set changed after confirmation', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    assert.ok((await confirmCode(o.c, v.data.code)).data.ok);
    L.sql(`insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,created_at,updated_at,secret)
           values ('${randomUUID()}','${o.u.id}','late','totp','verified',now(),now(),'LATE')`);
    assert.equal((await approve(b, o.id)).message, 'FACTOR_CHANGED');
    assert.notEqual(onboardingRow(o.id).state, 'active');
  });

  test('invitation theft: an attacker holding the password but not the code cannot activate access', async () => {
    const o = await startOnboarding(); // attacker plays the invitee: knows password, enrolled own factor
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id); // verifier hands the code to the real person, not the attacker
    const guess = await confirmCode(o.c, String(Number(v.data.code) === 12345678 ? 87654321 : 12345678));
    assert.equal(guess.data.ok, false);
    assert.ok(await staffDenied(o.c));
    assert.notEqual(onboardingRow(o.id).state, 'active');
  });

  test('reonboarding wipes the attacker: factors and sessions deleted, access denied until re-approved', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    assert.ok((await confirmCode(o.c, v.data.code)).data.ok);
    assert.ok((await approve(b, o.id)).ok);
    const live = await L.signInAal2(o.u);
    assert.ok(!(await staffDenied(live)));
    const re = await L.rpc(await L.signInAal2(adminA), 'hms_v5_staff_reonboard', {
      p_org: ORG,
      p_branch: MAIN,
      p_membership: onboardingRow(o.id).membership_id,
      p_reason: 'lost device',
      p_correlation: randomUUID(),
    });
    assert.ok(re.ok && re.data.ok, re.message);
    assert.equal(re.data.userId, o.u.id);
    assert.equal(L.scalar(`select count(*) from auth.mfa_factors where user_id='${o.u.id}'`), 0);
    assert.equal(L.scalar(`select count(*) from auth.sessions where user_id='${o.u.id}'`), 0);
    assert.ok(await staffDenied(live), 'the live session is gone');
    assert.equal(onboardingRow(o.id).state, 'invited');
    assert.equal(
      L.scalar(`select active from hms.memberships where id='${onboardingRow(o.id).membership_id}'`),
      false,
    );
  });

  test('roles are attached only at approval, from the planned role', async () => {
    const o = await startOnboarding({ role: 'billing' });
    const mid = onboardingRow(o.id).membership_id;
    assert.equal(L.scalar(`select count(*) from hms.user_roles where membership_id='${mid}'`), 0);
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    assert.ok((await confirmCode(o.c, v.data.code)).data.ok);
    assert.equal(
      L.scalar(`select count(*) from hms.user_roles where membership_id='${mid}'`),
      0,
      'still none when confirmed',
    );
    assert.ok((await approve(b, o.id)).ok);
    assert.deepEqual(L.rows(`select role_key from hms.user_roles where membership_id='${mid}'`), [
      { role_key: 'billing' },
    ]);
  });

  test('the invite function refuses a super_admin or unknown role, an existing member, and self', async () => {
    const a = await L.signInAal2(adminA);
    assert.ok(a);
    const u = await newAuthUser('badinvite');
    const base = { org: ORG, branch: MAIN, user: u.id, name: 'QA Bad' };
    assert.ok(!(await inviteStaff(a, { ...base, role: 'super_admin' })).ok);
    assert.ok(!(await inviteStaff(a, { ...base, role: 'nonsense' })).ok);
    assert.ok(!(await inviteStaff(a, { ...base, user: adminA.id, role: 'billing' })).ok, 'self');
    const existing = await attestedStaff('existing', 'billing');
    assert.ok(!(await inviteStaff(a, { ...base, user: existing.id, role: 'billing' })).ok);
  });

  test('a non-admin actor cannot invite through the service path', async () => {
    const rec = S.users.reception1;
    const recClient = await L.signInAal2(rec);
    const u = await newAuthUser('byreception');
    const r = await inviteStaff(recClient, {
      org: ORG,
      branch: MAIN,
      user: u.id,
      name: 'QA X',
      role: 'billing',
    });
    assert.ok(!r.ok, 'the grant itself is refused to a non-administrator');
  });
});

describe('recent authentication for sensitive operations', () => {
  const sensitive = (c) => L.rpc(c, 'hms_v3_team', { p_org: ORG, p_branch: MAIN });
  const ordinary = (c) => L.rpc(c, 'hms_staff_appointments', { p_org: ORG, p_branch: MAIN, p_date: null });
  const age = async (c, minutes) =>
    L.sql(`update auth.mfa_amr_claims set updated_at=now()-interval '${minutes} minutes'
           where session_id='${await sessionIdOf(c)}' and authentication_method='totp'`);

  test('a fresh TOTP verification allows a sensitive action; a stale one needs step-up; ordinary actions are unaffected', async () => {
    const c = await L.signInAal2(adminA);
    assert.ok((await sensitive(c)).ok, 'fresh');
    await age(c, 11);
    const stale = await sensitive(c);
    assert.equal(stale.message, 'STEP_UP_REQUIRED');
    assert.ok((await ordinary(c)).ok, 'non-sensitive permission still works with stale MFA');
  });

  test('refreshing the token does not renew the evidence; a new TOTP verification does', async () => {
    const c = await L.signInAal2(adminA);
    await age(c, 11);
    const rf = await c.auth.refreshSession();
    assert.ok(!rf.error, rf.error && rf.error.message);
    assert.equal((await sensitive(c)).message, 'STEP_UP_REQUIRED', 'new token, same stale evidence');
    const list = await c.auth.mfa.listFactors();
    const factor = list.data.totp.find((f) => f.status === 'verified');
    const v = await verifyFactor(c, factor.id, adminA.totpSecret);
    assert.ok(!v.error, v.error && v.error.message);
    assert.ok((await sensitive(c)).ok, 'step-up restores the action');
  });

  test('the window comes from the organization policy row', async () => {
    const c = await L.signInAal2(adminA);
    await age(c, 4);
    assert.ok((await sensitive(c)).ok, '4 minutes is inside the default 10');
    L.sql(`insert into hms.security_policy(organization_id,recent_mfa_seconds) values ('${ORG}',180)
           on conflict (organization_id) do update set recent_mfa_seconds=180`);
    try {
      assert.equal(
        (await sensitive(c)).message,
        'STEP_UP_REQUIRED',
        '4 minutes is outside a 3 minute policy',
      );
    } finally {
      L.sql(`delete from hms.security_policy where organization_id='${ORG}'`);
    }
  });

  test('a caller without the permission learns nothing: plain FORBIDDEN, never STEP_UP_REQUIRED', async () => {
    const c = await L.signInAal2(S.users.reception1);
    await age(c, 30);
    assert.equal((await sensitive(c)).message, 'FORBIDDEN');
  });

  test('refund approval and role changes are covered by the same gate', async () => {
    const c = await L.signInAal2(adminA);
    await age(c, 11);
    const roles = await L.rpc(c, 'hms_v3_roles', {
      p_org: ORG,
      p_branch: MAIN,
      p_member: S.memberships.nurse1,
      p_roles: ['nurse'],
    });
    assert.equal(roles.message, 'STEP_UP_REQUIRED');
    const refunds = await L.rpc(c, 'hms_refund_candidates', { p_org: ORG, p_branch: MAIN });
    assert.equal(refunds.message, 'STEP_UP_REQUIRED', 'refund review is behind refunds.approve');
    const settings = await L.rpc(c, 'hms_admin_config', { p_org: ORG, p_branch: MAIN });
    assert.equal(settings.message, 'STEP_UP_REQUIRED', 'branch settings are behind settings.manage');
    const catalog = L.rows(
      `select permission_key from hms.role_permissions where role_key='super_admin' and permission_key in ('refunds.approve','roles.manage','users.manage','settings.manage')`,
    );
    assert.equal(catalog.length, 4, 'the four sensitive permissions exist on super_admin');
  });

  test('service-mediated invitation also requires recent TOTP evidence for the acting administrator', async () => {
    const a = await newAuthUser('stalead');
    a.membership = addMembership(a, 'super_admin');
    const c = await L.signIn(a);
    const f = await enrolAndVerify(c);
    a.totpSecret = f.secret;
    L.sql(
      `select hms_private.attest_staff('${SLUG}','${a.email}','in_person','synthetic','CONFIRMED_IN_PERSON')`,
    );
    const sess = await L.signInAal2(a);
    L.sql(
      `update auth.mfa_amr_claims set updated_at=now()-interval '30 minutes' where session_id in (select id from auth.sessions where user_id='${a.id}')`,
    );
    const u = await newAuthUser('stalecase');
    const args = { org: ORG, branch: MAIN, user: u.id, name: 'QA Stale', role: 'billing' };
    assert.equal((await inviteStaff(sess, args)).message, 'STEP_UP_REQUIRED');
    assert.ok((await inviteStaff(await L.signInAal2(a), args)).ok);
  });
});

describe('deactivation and revocation', () => {
  test('deactivation denies the next call, deletes sessions and lets the portal ban the Auth user', async () => {
    const u = await attestedStaff('deact', 'receptionist');
    const c = await L.signInAal2(u);
    assert.ok(!(await staffDenied(c)));
    const a = await L.signInAal2(adminA);
    const r = await L.rpc(a, 'hms_v5_staff_deactivate', {
      p_org: ORG,
      p_branch: MAIN,
      p_membership: u.membership,
      p_reason: 'left the hospital',
      p_correlation: randomUUID(),
    });
    assert.ok(r.ok && r.data.ok, r.message);
    assert.equal(r.data.userId, u.id);
    assert.ok(await staffDenied(c), 'the very next call is refused');
    assert.equal(L.scalar(`select count(*) from auth.sessions where user_id='${u.id}'`), 0);
    const ban = await svc.auth.admin.updateUserById(u.id, { ban_duration: '876000h' });
    assert.ok(!ban.error, ban.error && ban.error.message);
    const refresh = await c.auth.refreshSession();
    assert.ok(refresh.error, 'refresh tokens stop working');
    const login = await L.newClient().auth.signInWithPassword({ email: u.email, password: u.password });
    assert.ok(login.error, 'banned user cannot sign in');
  });

  test('self-deactivation and non-admin deactivation are refused', async () => {
    const a = await L.signInAal2(adminA);
    const self = await L.rpc(a, 'hms_v5_staff_deactivate', {
      p_org: ORG,
      p_branch: MAIN,
      p_membership: S.memberships.admin1,
      p_reason: 'oops',
    });
    assert.ok(!self.ok);
    const rec = await L.signInAal2(S.users.reception1);
    const other = await L.rpc(rec, 'hms_v5_staff_deactivate', {
      p_org: ORG,
      p_branch: MAIN,
      p_membership: S.memberships.billing1,
      p_reason: 'no',
    });
    assert.ok(L.isDenied(other));
  });

  test('role revocation takes effect on the next call', async () => {
    const u = await attestedStaff('rolegone', 'receptionist');
    const c = await L.signInAal2(u);
    assert.ok(!(await staffDenied(c)));
    const a = await L.signInAal2(adminA);
    const r = await L.rpc(a, 'hms_v3_roles', {
      p_org: ORG,
      p_branch: MAIN,
      p_member: u.membership,
      p_roles: [],
    });
    assert.ok(r.ok, r.message);
    assert.ok(await staffDenied(c));
  });

  test('the onboarding list shows pending items without secrets', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id);
    const list = await L.rpc(b, 'hms_v5_onboarding_list', { p_org: ORG, p_branch: MAIN });
    assert.ok(list.ok);
    const item = list.data.find((x) => x.id === o.id);
    assert.ok(item && item.state === 'identity_verified');
    const text = JSON.stringify(list.data);
    assert.ok(!text.includes(v.data.code) && !/code_hash|secret/i.test(text));
    const rec = await L.signInAal2(S.users.reception1);
    assert.ok(L.isDenied(await L.rpc(rec, 'hms_v5_onboarding_list', { p_org: ORG, p_branch: MAIN })));
  });
});

describe('minimal security-event recording', () => {
  test('each onboarding step records one event with actor, target, result and correlation id; no secrets', async () => {
    const o = await startOnboarding();
    const corr = randomUUID();
    const b = await L.signInAal2(adminB);
    const v = await verifyIdentity(b, o.id, { p_correlation: corr });
    const cf = await confirmCode(o.c, v.data.code);
    assert.ok(cf.data.ok);
    const ap = await approve(b, o.id);
    assert.ok(ap.ok);
    const ev = events(o.u.id);
    const types = ev.map((e) => e.event_type);
    for (const t of [
      'onboarding.invited',
      'onboarding.identity_verified',
      'onboarding.confirmed',
      'onboarding.approved',
    ])
      assert.ok(types.includes(t), `missing ${t}; have ${types.join(',')}`);
    const verified = ev.find((e) => e.event_type === 'onboarding.identity_verified');
    assert.equal(verified.actor_user_id, adminB.id);
    assert.equal(verified.target_user_id, o.u.id);
    assert.equal(verified.result, 'success');
    assert.equal(verified.correlation_id, corr);
    const blob = JSON.stringify(ev);
    for (const secret of [v.data.code, o.u.password, o.u.totpSecret, adminB.password, adminB.totpSecret])
      assert.ok(!blob.includes(secret), 'event log must not contain credentials, codes or TOTP secrets');
    assert.ok(!/eyJ[A-Za-z0-9_-]{20,}/.test(blob), 'no tokens');
  });

  test('wrong-code attempts and deactivation are recorded', async () => {
    const o = await startOnboarding();
    const b = await L.signInAal2(adminB);
    await verifyIdentity(b, o.id);
    await confirmCode(o.c, '00000000');
    const types = events(o.u.id).map((e) => `${e.event_type}:${e.result}`);
    assert.ok(types.includes('onboarding.code_failed:failed'), types.join(','));
    const u = await attestedStaff('evdeact', 'billing');
    const a = await L.signInAal2(adminA);
    assert.ok(
      (
        await L.rpc(a, 'hms_v5_staff_deactivate', {
          p_org: ORG,
          p_branch: MAIN,
          p_membership: u.membership,
          p_reason: 'test',
          p_correlation: randomUUID(),
        })
      ).ok,
    );
    assert.ok(
      events(u.id).some((e) => e.event_type === 'staff.deactivated' && e.actor_user_id === adminA.id),
    );
  });

  test('the security event table is append-only even for direct SQL updates and deletes', async () => {
    assert.throws(
      () =>
        L.sql(
          `update hms.security_events set result='success' where id=(select min(id) from hms.security_events)`,
        ),
      /append-only|immutable/i,
    );
    assert.throws(
      () => L.sql(`delete from hms.security_events where id=(select min(id) from hms.security_events)`),
      /append-only|immutable/i,
    );
  });
});

describe('grants and owner-only attestation', () => {
  const grants = (name, schema = 'public') =>
    L.one(`select has_function_privilege('anon',p.oid,'EXECUTE') anon, has_function_privilege('authenticated',p.oid,'EXECUTE') auth,
           has_function_privilege('service_role',p.oid,'EXECUTE') svc
           from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='${schema}' and p.proname='${name}'`);

  test('v5 functions: browser roles only where intended, invite is service-only, attest has no grants', () => {
    for (const fn of [
      'hms_v5_onboarding_list',
      'hms_v5_onboarding_verify_identity',
      'hms_v5_onboarding_confirm',
      'hms_v5_onboarding_approve',
      'hms_v5_staff_deactivate',
      'hms_v5_staff_reonboard',
    ]) {
      const g = grants(fn);
      assert.deepEqual([g.anon, g.auth, g.svc], [false, true, false], fn);
    }
    for (const fn of ['hms_v5_invite_staff', 'hms_v5_document_add', 'hms_v5_paper_add']) {
      const g = grants(fn);
      assert.deepEqual([g.anon, g.auth, g.svc], [false, false, true], fn);
    }
    const att = grants('attest_staff', 'hms_private');
    assert.deepEqual([att.anon, att.auth, att.svc], [false, false, false]);
  });

  test('the old invitation function (role attached immediately) is retired', () => {
    const g = grants('hms_v3_link_invite');
    assert.deepEqual([g.anon, g.auth, g.svc], [false, false, false]);
  });

  test('new tables are closed to the Data API', async () => {
    const c = await L.signInAal2(adminA);
    const token = (await c.auth.getSession()).data.session.access_token;
    for (const t of ['staff_onboarding', 'security_events', 'security_policy']) {
      const r = await L.restTable(token, 'hms', t);
      // 406 = PostgREST PGRST106 (schema not exposed); the point is that no row is ever returned.
      const rowsReturned = r.status === 200 && Array.isArray(r.body) && r.body.length > 0;
      assert.ok(!rowsReturned && [401, 403, 404, 406].includes(r.status), `${t} -> ${r.status}`);
    }
  });

  test('owner attestation refuses without the typed confirmation, for unknown users and for users without a factor', async () => {
    const u = await newAuthUser('att');
    addMembership(u, 'billing');
    const call = (email, confirm) =>
      L.sql(`select hms_private.attest_staff('${SLUG}','${email}','in_person','synthetic','${confirm}')`);
    assert.throws(() => call(u.email, 'yes'), /CONFIRMATION/i);
    assert.throws(() => call('nobody@qa.example.test', 'CONFIRMED_IN_PERSON'), /not found|NO_/i);
    assert.throws(() => call(u.email, 'CONFIRMED_IN_PERSON'), /FACTOR/i, 'no verified factor to pin');
  });

  test('attestation pins exactly the factors held at that moment and records its source', async () => {
    const u = await attestedStaff('pin', 'billing');
    const row = L.one(`select * from hms.staff_onboarding where user_id='${u.id}'`);
    assert.equal(row.source, 'owner_attestation');
    assert.equal(row.state, 'active');
    assert.deepEqual(row.approved_factor_ids, [u.factorId]);
    assert.ok(events(u.id).some((e) => e.event_type === 'onboarding.attested'));
  });
});

describe('no authorization path may bypass the central staff gate', () => {
  // SECURITY DEFINER hms_* functions callable by API roles that decide access from membership/role/care tables.
  // Everything else must go through hms_private.staff_permission / staff_session_ok, which enforce onboarding,
  // the approved factor and recent-MFA. The three below are service-role-only (never reachable with a user token)
  // and take the acting user as a parameter after the portal's own gated user-session RPC. Two of them are legacy
  // upload paths whose actor check predates onboarding: tracked as residual risk R-2 for Phase 1B.
  // Phase 1B.1 closed R-2: the legacy upload functions are revoked and the invite function now consumes a
  // session-bound grant, so the allow-list is empty. Anything new that authorizes outside the gate must either use
  // staff_permission / staff_session_ok or consume_grant, or this test fails.
  const KNOWN_SERVICE_ONLY = {
    hms_v5_record_denial:
      'service-only denial recorder: reads memberships ONLY to derive the organisation for a log row; it grants and authorises nothing',
  };
  test('no function authorizes outside the central gate or a session-bound grant, and none is open to authenticated users', () => {
    const rows = L.rows(`
      select p.proname,
        has_function_privilege('authenticated',p.oid,'EXECUTE') as auth
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname like 'hms_%' and p.prosecdef
        and (has_function_privilege('authenticated',p.oid,'EXECUTE') or has_function_privilege('service_role',p.oid,'EXECUTE'))
        and not (p.prosrc like '%staff_permission%' or p.prosrc like '%staff_session_ok%' or p.prosrc like '%consume_grant%')
        and (p.prosrc like '%hms.memberships%' or p.prosrc like '%hms.user_roles%' or p.prosrc like '%has_permission(%'
             or p.prosrc like '%is_assigned_doctor%' or p.prosrc like '%has_care_assignment%')`);
    assert.deepEqual(
      rows.map((r) => r.proname).sort(),
      Object.keys(KNOWN_SERVICE_ONLY).sort(),
      'a new ungated authorization path appeared',
    );
    assert.ok(
      rows.every((r) => r.auth === false),
      'an ungated authorization function is executable by authenticated users',
    );
  });
});
