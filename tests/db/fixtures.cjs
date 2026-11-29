'use strict';
// Shared synthetic-account helpers for the onboarding and portal-route suites. Every identity is fictional
// (@qa.example.test). Account creation uses the Auth admin API of the guarded disposable stack only.
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const L = require('./lib.cjs');

const rand = () => randomBytes(4).toString('hex');
const claimsOf = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
const tokenOf = async (c) => (await c.auth.getSession()).data.session.access_token;
const sessionIdOf = async (c) => claimsOf(await tokenOf(c)).session_id;

function scope() {
  const S = L.loadState();
  return { S, ORG: S.org1.id, MAIN: S.branches.main.id, SLUG: S.org1.slug };
}

/** Verify a TOTP factor, tolerating one step of clock skew either way. */
async function verifyFactor(c, factorId, secret) {
  let last;
  for (const off of [0, -1, 1]) {
    const ch = await c.auth.mfa.challenge({ factorId });
    last = await c.auth.mfa.verify({ factorId, challengeId: ch.data.id, code: L.totp(secret, off) });
    if (!last.error) return last;
  }
  return last;
}
async function enrolAndVerify(c, name = 'device') {
  const enr = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: name });
  if (enr.error) return { error: enr.error };
  const v = await verifyFactor(c, enr.data.id, enr.data.totp.secret);
  return { factorId: enr.data.id, secret: enr.data.totp.secret, error: v.error };
}
/** AAL2 session via a specific factor (L.signInAal2 picks the first verified one, ambiguous with injected factors). */
async function aal2With(u, factorId, secret) {
  const c = await L.signIn(u);
  const v = await verifyFactor(c, factorId, secret);
  assert.ok(!v.error, v.error && v.error.message);
  return c;
}
async function newAuthUser(tag) {
  const email = `${tag}-${rand()}@qa.example.test`;
  const password = L.strongPassword();
  const r = await L.serviceClient().auth.admin.createUser({ email, password, email_confirm: true });
  assert.ok(!r.error, r.error && r.error.message);
  return { key: tag, id: r.data.user.id, email, password };
}
function addMembership(u, role, { active = true } = {}) {
  const { ORG, MAIN } = scope();
  const mid = randomUUID();
  L.script(`
    insert into hms.profiles(user_id,display_name) values ('${u.id}','QA ${u.key}');
    insert into hms.memberships(id,organization_id,user_id,active) values ('${mid}','${ORG}','${u.id}',${active});
    insert into hms.membership_branches values ('${ORG}','${mid}','${MAIN}');
    ${role ? `insert into hms.user_roles values ('${ORG}','${mid}','${MAIN}','${role}');` : ''}`);
  return mid;
}
/** An account that completed the approved process (owner attestation fixture): factor enrolled and pinned. */
async function attestedStaff(tag, role) {
  const { SLUG } = scope();
  const u = await newAuthUser(tag);
  u.membership = addMembership(u, role);
  const c = await L.signIn(u);
  const f = await enrolAndVerify(c);
  assert.ok(!f.error, f.error && f.error.message);
  u.totpSecret = f.secret;
  u.factorId = f.factorId;
  L.sql(
    `select hms_private.attest_staff('${SLUG}','${u.email}','in_person','synthetic fixture','CONFIRMED_IN_PERSON')`,
  );
  return u;
}
/** Staff invitation exactly as the portal does it: a grant from the admin's OWN session, then the service-only call. */
async function inviteStaff(adminClient, { org, branch, user, name, role, correlation }) {
  const g = await L.rpc(adminClient, 'hms_v5_invite_grant', { p_org: org, p_branch: branch });
  if (!g.ok) return g;
  return L.rpc(L.serviceClient(), 'hms_v5_invite_staff', {
    p_grant: g.data,
    p_user: user,
    p_name: name,
    p_role: role,
    p_correlation: correlation || randomUUID(),
  });
}
/** A brand-new synthetic patient account (phone identity) and its signed-in client. Never shares the fixture pool. */
let phoneSeq = 50000 + Math.floor(Math.random() * 40000);
async function newPatient(tag = 'pt') {
  const phone = `+919000${phoneSeq++}`;
  const password = L.strongPassword();
  const r = await L.serviceClient().auth.admin.createUser({ phone, phone_confirm: true, password });
  assert.ok(!r.error, r.error && r.error.message);
  return L.signIn({ key: tag + rand(), phone, password });
}
const onboardingRow = (id) => L.one(`select * from hms.staff_onboarding where id='${id}'`);
const events = (userId) =>
  L.rows(`select * from hms.security_events where target_user_id='${userId}' order by id`);

module.exports = {
  rand,
  claimsOf,
  tokenOf,
  sessionIdOf,
  scope,
  verifyFactor,
  enrolAndVerify,
  aal2With,
  newAuthUser,
  addMembership,
  attestedStaff,
  inviteStaff,
  newPatient,
  onboardingRow,
  events,
};
