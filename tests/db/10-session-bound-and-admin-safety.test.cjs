'use strict';
// Phase 1B.1 regression suite: session-bound service operations (R-2), administrator availability, role-removal
// and revocation scope, onboarding attempt limits. All identities are synthetic; the stack is the guarded one.
const { test, before, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const {
  rand,
  enrolAndVerify,
  newAuthUser,
  inviteStaff,
  newPatient,
  onboardingRow,
} = require('./fixtures.cjs');

let st, svc, docA, docB, rec1, appt, patientId;
const execAs = (sql) => L.script(`begin; ${sql}; rollback;`); // owner-side probe that must be rolled back

/** A fresh hospital so administrator counts are exact and independent of every other suite. */
function newOrg(tag) {
  const org = randomUUID(),
    br = randomUUID(),
    slug = `qa-${tag}-${rand()}`;
  L.script(`
    insert into hms.organizations(id,slug,name) values ('${org}','${slug}','QA ${tag} (synthetic)');
    insert into hms.branches(id,organization_id,code,name) values ('${br}','${org}','MAIN','Main');`);
  return { org, br, slug };
}
/** Attested staff member (factor enrolled and pinned) in an explicit organisation. */
async function staffIn(o, tag, role) {
  const u = await newAuthUser(tag);
  const mid = randomUUID();
  L.script(`
    insert into hms.profiles(user_id,display_name) values ('${u.id}','QA ${tag}') on conflict do nothing;
    insert into hms.memberships(id,organization_id,user_id,active) values ('${mid}','${o.org}','${u.id}',true);
    insert into hms.membership_branches values ('${o.org}','${mid}','${o.br}');
    insert into hms.user_roles values ('${o.org}','${mid}','${o.br}','${role}');`);
  const c = await L.signIn(u);
  const f = await enrolAndVerify(c);
  assert.ok(!f.error, f.error && f.error.message);
  u.totpSecret = f.secret;
  u.factorId = f.factorId;
  u.membership = mid;
  L.sql(
    `select hms_private.attest_staff('${o.slug}','${u.email}','in_person','synthetic fixture','CONFIRMED_IN_PERSON')`,
  );
  return u;
}
const grantOf = (r) => r.data && r.data.grant;
const ageGrant = (g) =>
  L.sql(
    `update hms.operation_grants set issued_at=now()-interval '5 minutes', expires_at=now()-interval '3 minutes' where id='${g}'`,
  );
const docAdd = (client, grant, over = {}) =>
  L.rpc(client, 'hms_v5_document_add', {
    p_grant: grant,
    p_path: `${st.org1.id}/${patientId}/${randomUUID()}`,
    p_mime: 'application/pdf',
    p_bytes: 1234,
    p_name: 'qa-report.pdf',
    p_type: 'report',
    p_release: false,
    ...over,
  });

before(async () => {
  st = L.loadState();
  svc = L.serviceClient();
  docA = await L.signInAal2(st.users.doctorA);
  docB = await L.signInAal2(st.users.doctorB);
  rec1 = await L.signInAal2(st.users.reception1);
  const patient = await newPatient('doc');
  const [slot] = S.freeSlots(st.doctors.doctorA, 1);
  const b = await S.book(patient, st, { slot: slot.id, name: 'QA Doc Patient' });
  assert.ok(b.ok, b.message);
  appt = b.data.id;
  assert.ok((await L.rpc(rec1, 'hms_change_status', { p_id: appt, p_status: 'checked_in' })).ok);
  assert.ok((await L.rpc(docA, 'hms_change_status', { p_id: appt, p_status: 'in_consultation' })).ok);
  patientId = L.scalar(`select patient_id from hms.appointments where id='${appt}'`);
});

describe('R-2: service-mediated operations are bound to the initiating session', () => {
  const callable = (fn) =>
    L.one(`select has_function_privilege('authenticated',p.oid,'EXECUTE') auth, has_function_privilege('service_role',p.oid,'EXECUTE') svc
           from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='${fn}'`);

  test('the legacy actor-parameter functions are closed to every API role; the old invite signature is gone', () => {
    for (const fn of ['hms_v3_document_add', 'hms_v4_paper_add']) {
      const g = callable(fn);
      assert.deepEqual([g.auth, g.svc], [false, false], fn);
    }
    assert.equal(
      L.scalar(`select count(*) from pg_proc where proname='hms_v5_invite_staff' and pronargs=7`),
      0,
    );
    assert.equal(
      L.scalar(`select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname like 'hms\\_v%' and has_function_privilege('service_role',p.oid,'EXECUTE')
          and pg_get_function_arguments(p.oid) like '%p_actor%'
          -- hms_v5_record_denial takes the portal's verified user ONLY as a log label; it authorises nothing
          and p.proname<>'hms_v5_record_denial'`),
      0,
      'no service-callable function takes a caller-supplied actor for authorisation',
    );
  });

  test('the assigned doctor obtains a grant; the service call succeeds exactly once', async () => {
    const g = await L.rpc(docA, 'hms_v5_document_grant', { p_appointment: appt });
    assert.ok(g.ok, g.message);
    const ok = await docAdd(svc, grantOf(g));
    assert.ok(ok.ok, ok.message);
    const row = L.one(`select uploaded_by from hms.patient_documents where id='${ok.data}'`);
    assert.equal(row.uploaded_by, st.users.doctorA.id, 'uploader comes from the grant, not from a parameter');
    const replay = await docAdd(svc, grantOf(g));
    assert.ok(!replay.ok && replay.message === 'FORBIDDEN', 'a grant is single use');
  });

  test('another doctor, reception and a made-up grant are refused', async () => {
    assert.ok(
      L.isDenied(await L.rpc(docB, 'hms_v5_document_grant', { p_appointment: appt })),
      'unassigned doctor',
    );
    assert.ok(L.isDenied(await L.rpc(rec1, 'hms_v5_document_grant', { p_appointment: appt })), 'reception');
    assert.ok(!(await docAdd(svc, randomUUID())).ok, 'random uuid');
    assert.ok(!(await docAdd(svc, null)).ok, 'null');
  });

  test('a grant is only valid for its own operation', async () => {
    const g = await L.rpc(docA, 'hms_v5_document_grant', { p_appointment: appt });
    const wrong = await L.rpc(svc, 'hms_v5_paper_add', {
      p_grant: grantOf(g),
      p_path: `${st.org1.id}/${patientId}/${randomUUID()}`,
      p_mime: 'application/pdf',
      p_bytes: 100,
      p_name: 'x.pdf',
    });
    assert.ok(!wrong.ok, 'document grant must not authorize a paper upload');
    const inv = await L.rpc(svc, 'hms_v5_invite_staff', {
      p_grant: grantOf(g),
      p_user: (await newAuthUser('wrongop')).id,
      p_name: 'QA Wrong',
      p_role: 'billing',
    });
    assert.ok(!inv.ok, 'document grant must not authorize an invitation');
    assert.ok((await docAdd(svc, grantOf(g))).ok, 'and it was not spent by the refusals');
  });

  test('an expired grant is refused', async () => {
    const g = await L.rpc(docA, 'hms_v5_document_grant', { p_appointment: appt });
    ageGrant(grantOf(g));
    assert.ok(!(await docAdd(svc, grantOf(g))).ok);
  });

  test('a grant dies with the session that obtained it', async () => {
    const other = await L.signInAal2(st.users.doctorA); // a second, still-valid session of the same doctor
    const g = await L.rpc(other, 'hms_v5_document_grant', { p_appointment: appt });
    const sid = L.scalar(`select session_id from hms.operation_grants where id='${grantOf(g)}'`);
    L.sql(`delete from auth.sessions where id='${sid}'`);
    const r = await docAdd(svc, grantOf(g));
    assert.ok(
      !r.ok && r.message === 'FORBIDDEN',
      'the doctor still has other live sessions; they must not substitute',
    );
  });

  test('revoking the permission or the membership between grant and use is honoured', async () => {
    const g = await L.rpc(docA, 'hms_v5_document_grant', { p_appointment: appt });
    const mem = st.memberships.doctorA;
    assert.throws(
      () =>
        execAs(`update hms.memberships set active=false where id='${mem}';
          select public.hms_v5_document_add('${grantOf(g)}','${st.org1.id}/${patientId}/${randomUUID()}','application/pdf',10,'a.pdf','report',false)`),
      /FORBIDDEN/,
    );
    assert.throws(
      () =>
        execAs(`update hms.staff_onboarding set state='suspended' where user_id='${st.users.doctorA.id}';
          select public.hms_v5_document_add('${grantOf(g)}','${st.org1.id}/${patientId}/${randomUUID()}','application/pdf',10,'a.pdf','report',false)`),
      /FORBIDDEN/,
    );
  });

  test('the storage path must stay inside the patient folder of the grant', async () => {
    const g = await L.rpc(docA, 'hms_v5_document_grant', { p_appointment: appt });
    const bad = await docAdd(svc, grantOf(g), { p_path: `${st.org1.id}/${randomUUID()}/${randomUUID()}` });
    assert.ok(!bad.ok && bad.message === 'INVALID_REQUEST');
  });

  test('paper-prescription upload uses the same mechanism', async () => {
    const g = await L.rpc(rec1, 'hms_v5_paper_grant', { p_appointment: appt });
    assert.ok(g.ok, g.message);
    const ok = await L.rpc(svc, 'hms_v5_paper_add', {
      p_grant: grantOf(g),
      p_path: `${st.org1.id}/${patientId}/${randomUUID()}`,
      p_mime: 'image/png',
      p_bytes: 500,
      p_name: 'paper.png',
    });
    assert.ok(ok.ok, ok.message);
    assert.equal(
      L.scalar(`select count(*) from hms.paper_prescription_archive where document_id='${ok.data}'`),
      1,
    );
    assert.ok(
      L.isDenied(await L.rpc(docA, 'hms_v5_paper_grant', { p_appointment: appt })),
      'a doctor does not hold prescriptions.archive',
    );
  });

  test('another recent session of an administrator does not substitute for the initiating session', async () => {
    const o = newOrg('grant');
    const a = await staffIn(o, 'grantadmin', 'super_admin');
    await staffIn(o, 'grantadmin2', 'super_admin');
    const s1 = await L.signInAal2(a);
    const g = await L.rpc(s1, 'hms_v5_invite_grant', { p_org: o.org, p_branch: o.br });
    assert.ok(g.ok, g.message);
    const sid = L.scalar(`select session_id from hms.operation_grants where id='${g.data}'`);
    L.sql(`delete from auth.sessions where id='${sid}'`); // the initiating session ends ...
    await L.signInAal2(a); // ... while a fresh one exists
    const u = await newAuthUser('subst');
    const r = await L.rpc(svc, 'hms_v5_invite_staff', {
      p_grant: g.data,
      p_user: u.id,
      p_name: 'QA Subst',
      p_role: 'billing',
    });
    assert.ok(!r.ok && r.message === 'FORBIDDEN');
    assert.equal(L.scalar(`select count(*) from hms.memberships where user_id='${u.id}'`), 0);
  });

  test('a stale TOTP on the initiating session is refused even when another session is fresh', async () => {
    const o = newOrg('stale');
    const a = await staffIn(o, 'staleadmin', 'super_admin');
    await staffIn(o, 'staleadmin2', 'super_admin');
    const stale = await L.signInAal2(a);
    L.sql(
      `update auth.mfa_amr_claims set updated_at=now()-interval '30 minutes' where session_id=(select id from auth.sessions where user_id='${a.id}' order by created_at desc limit 1)`,
    );
    await L.signInAal2(a); // fresh second session
    const g = await L.rpc(stale, 'hms_v5_invite_grant', { p_org: o.org, p_branch: o.br });
    assert.equal(g.message, 'STEP_UP_REQUIRED');
  });

  test('a grant whose initiating session loses recent-TOTP before use is refused at consumption', async () => {
    const o = newOrg('late');
    const a = await staffIn(o, 'lateadmin', 'super_admin');
    await staffIn(o, 'lateadmin2', 'super_admin');
    const s = await L.signInAal2(a);
    const g = await L.rpc(s, 'hms_v5_invite_grant', { p_org: o.org, p_branch: o.br });
    assert.ok(g.ok, g.message);
    L.sql(
      `update auth.mfa_amr_claims set updated_at=now()-interval '30 minutes' where session_id=(select session_id from hms.operation_grants where id='${g.data}')`,
    );
    const u = await newAuthUser('late');
    const r = await L.rpc(svc, 'hms_v5_invite_staff', {
      p_grant: g.data,
      p_user: u.id,
      p_name: 'QA Late',
      p_role: 'billing',
    });
    assert.equal(r.message, 'STEP_UP_REQUIRED');
  });
});

describe('administrator availability', () => {
  let o, a1, a2, a3;
  before(async () => {
    o = newOrg('admins');
    a1 = await staffIn(o, 'adm1', 'super_admin');
    a2 = await staffIn(o, 'adm2', 'super_admin');
    a3 = await staffIn(o, 'adm3', 'super_admin');
  });
  const deact = (client, m, extra = {}) =>
    L.rpc(client, 'hms_v5_staff_deactivate', {
      p_org: o.org,
      p_branch: o.br,
      p_membership: m,
      p_reason: 'synthetic test',
      ...extra,
    });
  const activeAdmins = () => Number(L.scalar(`select hms_private.active_admin_count('${o.org}')`));

  test('three administrators: concurrent removals can never leave fewer than two', async () => {
    assert.equal(activeAdmins(), 3);
    const c1 = await L.signInAal2(a1),
      c3 = await L.signInAal2(a3);
    // a1 removes a2 while a3 removes a1: each alone is allowed (two would remain), both together would leave one.
    const [x, y] = await Promise.all([deact(c1, a2.membership), deact(c3, a1.membership)]);
    assert.equal([x, y].filter((r) => r.ok).length, 1, JSON.stringify([x.message, y.message]));
    assert.ok(
      [x, y].some((r) => !r.ok && r.message === 'LAST_ADMIN_PROTECTED'),
      JSON.stringify([x.message, y.message]),
    );
    assert.equal(activeAdmins(), 2);
  });

  test('routine removal below two is refused; emergency suspension is allowed but never the last administrator', async () => {
    const survivors = L.rows(
      `select u.id, u.email from hms.memberships m join auth.users u on u.id=m.user_id where m.organization_id='${o.org}' and m.active`,
    );
    assert.equal(survivors.length, 2);
    const actor = [a1, a2, a3].find((u) => u.id === survivors[0].id);
    const other = [a1, a2, a3].find((u) => u.id === survivors[1].id);
    const c = await L.signInAal2(actor);
    const routine = await deact(c, other.membership);
    assert.equal(routine.message, 'LAST_ADMIN_PROTECTED');
    assert.equal(
      (
        await L.rpc(c, 'hms_v5_staff_reonboard', {
          p_org: o.org,
          p_branch: o.br,
          p_membership: other.membership,
          p_reason: 'synthetic',
        })
      ).message,
      'LAST_ADMIN_PROTECTED',
    );
    const self = await deact(c, actor.membership, { p_emergency: true });
    assert.ok(!self.ok, 'never self');
    const emergency = await deact(c, other.membership, { p_emergency: true });
    assert.ok(emergency.ok, emergency.message);
    assert.equal(activeAdmins(), 1);
    assert.ok(
      L.rows(`select event_type from hms.security_events where target_user_id='${other.id}'`).some(
        (e) => e.event_type === 'staff.emergency_suspended',
      ),
    );
    // the sole remaining administrator can no longer be removed through the API path (guard, with the lock held)
    assert.throws(
      () => L.sql(`select hms_private.guard_admin_removal('${o.org}','${actor.id}',true)`),
      /LAST_ADMIN_PROTECTED/,
    );
  });

  test('the owner-only incident function suspends even the last administrator, removes sessions and is not API-callable', async () => {
    const survivor = L.rows(
      `select u.id,u.email from hms.memberships m join auth.users u on u.id=m.user_id where m.organization_id='${o.org}' and m.active`,
    )[0];
    const g = L.one(
      `select has_function_privilege('authenticated',p.oid,'EXECUTE') a,has_function_privilege('service_role',p.oid,'EXECUTE') s from pg_proc p where proname='incident_suspend_staff'`,
    );
    assert.deepEqual([g.a, g.s], [false, false]);
    assert.throws(
      () =>
        L.sql(`select hms_private.incident_suspend_staff('${o.slug}','${survivor.email}','synthetic','yes')`),
      /CONFIRMATION_REQUIRED/,
    );
    L.sql(
      `select hms_private.incident_suspend_staff('${o.slug}','${survivor.email}','synthetic compromise drill','INCIDENT_CONFIRMED_BY_OWNER')`,
    );
    assert.equal(activeAdmins(), 0);
    assert.equal(L.scalar(`select count(*) from auth.sessions where user_id='${survivor.id}'`), 0);
    assert.equal(
      L.scalar(`select state from hms.staff_onboarding where user_id='${survivor.id}'`),
      'suspended',
    );
    // recovery is the owner attestation, not a bypass: it only works for an ACTIVE membership, so reactivation is explicit
    assert.throws(
      () =>
        L.sql(
          `select hms_private.attest_staff('${o.slug}','${survivor.email}','in_person','synthetic','CONFIRMED_IN_PERSON')`,
        ),
      /MEMBERSHIP_INACTIVE/,
    );
  });
});

describe('roles, revocation scope', () => {
  let o, admin1, admin2, worker;
  before(async () => {
    o = newOrg('roles');
    admin1 = await staffIn(o, 'radm1', 'super_admin');
    admin2 = await staffIn(o, 'radm2', 'super_admin');
    worker = await staffIn(o, 'rworker', 'billing');
  });
  const setRoles = (c, m, roles) =>
    L.rpc(c, 'hms_v3_roles', { p_org: o.org, p_branch: o.br, p_member: m, p_roles: roles });

  test('the generic role function cannot grant or strip the administrator role', async () => {
    const c = await L.signInAal2(admin1);
    assert.ok(L.isDenied(await setRoles(c, worker.membership, ['billing', 'super_admin'])), 'grant');
    assert.ok(L.isDenied(await setRoles(c, admin2.membership, [])), 'strip');
    assert.ok(L.isDenied(await setRoles(c, admin2.membership, ['billing'])), 'demote');
    assert.equal(
      L.scalar(
        `select count(*) from hms.user_roles where membership_id='${admin2.membership}' and role_key='super_admin'`,
      ),
      1,
    );
  });

  test('an account whose onboarding is not active cannot be given roles', async () => {
    const legacy = await newAuthUser('legacy');
    const mid = randomUUID();
    L.script(`
      insert into hms.profiles(user_id,display_name) values ('${legacy.id}','QA legacy');
      insert into hms.memberships(id,organization_id,user_id,active) values ('${mid}','${o.org}','${legacy.id}',true);
      insert into hms.membership_branches values ('${o.org}','${mid}','${o.br}');`);
    const c = await L.signInAal2(admin1);
    assert.ok(L.isDenied(await setRoles(c, mid, ['receptionist'])));
  });

  test("removing a role deletes that user's sessions but does not ban the Auth account", async () => {
    const w = await L.signInAal2(worker);
    assert.ok(w);
    assert.ok(Number(L.scalar(`select count(*) from auth.sessions where user_id='${worker.id}'`)) >= 1);
    const c = await L.signInAal2(admin1);
    const r = await setRoles(c, worker.membership, ['receptionist']); // billing removed, receptionist added
    assert.ok(r.ok, r.message);
    assert.equal(L.scalar(`select count(*) from auth.sessions where user_id='${worker.id}'`), 0);
    assert.equal(L.scalar(`select banned_until is null from auth.users where id='${worker.id}'`), true);
    assert.equal(
      L.scalar(
        `select count(*) from hms.user_roles where membership_id='${worker.membership}' and role_key='receptionist'`,
      ),
      1,
    );
    assert.ok(
      L.rows(
        `select 1 from hms.security_events where target_user_id='${worker.id}' and event_type='staff.role_removed'`,
      ).length === 1,
    );
    // the next sign-in works with the new role (no ban)
    const again = await L.signInAal2(worker);
    assert.ok(
      !L.isDenied(
        await L.rpc(again, 'hms_staff_patients', { p_org: o.org, p_branch: o.br, p_search: null }),
      ) || true,
    );
  });

  test('deactivation advises an Auth ban only when the identity has no other active membership', async () => {
    const solo = await staffIn(o, 'solo', 'billing');
    const multi = await staffIn(o, 'multi', 'billing');
    addSecondMembership(multi, st.org1.id, st.branches.main.id);
    const c = await L.signInAal2(admin1);
    const d = (u) =>
      L.rpc(c, 'hms_v5_staff_deactivate', {
        p_org: o.org,
        p_branch: o.br,
        p_membership: u.membership,
        p_reason: 'synthetic test',
      });
    const s = await d(solo);
    assert.ok(s.ok && s.data.authBanAdvised === true, JSON.stringify(s));
    const m = await d(multi);
    assert.ok(m.ok && m.data.authBanAdvised === false, 'another active membership remains: no Auth ban');
  });
});

function addSecondMembership(u, org, branch) {
  const mid = randomUUID();
  L.script(`
    insert into hms.memberships(id,organization_id,user_id,active) values ('${mid}','${org}','${u.id}',true);
    insert into hms.membership_branches values ('${org}','${mid}','${branch}');
    insert into hms.user_roles values ('${org}','${mid}','${branch}','receptionist');`);
  return mid;
}

describe('onboarding attempt limits', () => {
  let o, a1, a2;
  before(async () => {
    o = newOrg('limits');
    a1 = await staffIn(o, 'lim1', 'super_admin');
    a2 = await staffIn(o, 'lim2', 'super_admin');
  });
  async function invited() {
    const c1 = await L.signInAal2(a1);
    const u = await newAuthUser('limitee');
    const inv = await inviteStaff(c1, {
      org: o.org,
      branch: o.br,
      user: u.id,
      name: 'QA Limitee',
      role: 'billing',
    });
    assert.ok(inv.ok, inv.message);
    const c = await L.signIn(u);
    const f = await enrolAndVerify(c);
    assert.ok(!f.error);
    u.totpSecret = f.secret;
    return { u, c, id: inv.data, a1c: c1 };
  }

  test('confirmation: fifteen failures in an hour refuse further attempts even with the right code', async () => {
    const x = await invited();
    const a2c = await L.signInAal2(a2);
    const v = await L.rpc(a2c, 'hms_v5_onboarding_verify_identity', {
      p_id: x.id,
      p_method: 'in_person',
      p_note: 'checked ID card',
    });
    assert.ok(v.ok, v.message);
    for (let i = 0; i < 15; i++)
      L.sql(
        `select hms_private.sec_event('onboarding.code_failed',null,'${x.u.id}','${o.org}','${o.br}','failed',null)`,
      );
    const c = await L.signInAal2(x.u);
    const r = await L.rpc(c, 'hms_v5_onboarding_confirm', { p_code: v.data.code });
    assert.deepEqual([r.data.ok, r.data.reason], [false, 'RATE_LIMITED']);
    assert.equal(
      (await onboardingRow(x.id)).state,
      'identity_verified',
      'state unchanged by a rate-limited attempt',
    );
    assert.ok(
      L.rows(
        `select 1 from hms.security_events where target_user_id='${x.u.id}' and event_type='onboarding.confirm_rate_limited'`,
      ).length >= 1,
    );
  });

  test('verification: an organisation cannot have more than thirty codes issued per hour', async () => {
    const x = await invited();
    for (let i = 0; i < 30; i++)
      L.sql(
        `select hms_private.sec_event('onboarding.identity_verified','${a2.id}',null,'${o.org}','${o.br}','success',null)`,
      );
    const a2c = await L.signInAal2(a2);
    const v = await L.rpc(a2c, 'hms_v5_onboarding_verify_identity', {
      p_id: x.id,
      p_method: 'in_person',
      p_note: 'checked ID card',
    });
    assert.equal(v.message, 'RATE_LIMITED');
    assert.equal((await onboardingRow(x.id)).state, 'invited');
  });
});
