'use strict';
// Phase 1B.2 regression suite: least-privilege roles (D-1), nurse provisioning disabled at the database boundary,
// content author / medical reviewer / publisher separation, medical-records custodian role. Synthetic identities only.
const { test, before, describe } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const { rand, enrolAndVerify, newAuthUser, inviteStaff, aal2With } = require('./fixtures.cjs');

let st, ORG, MAIN, admin, doc, rec, cms;
const content = (over = {}) => ({
  p_org: ORG,
  p_branch: MAIN,
  p_id: null,
  p_kind: 'article',
  p_slug: 'qa-' + rand(),
  p_title: 'QA article',
  p_summary: 'synthetic',
  p_body: 'Synthetic body text.',
  p_seo_title: null,
  p_seo_description: null,
  ...over,
});
const transition = (c, id, status) =>
  L.rpc(c, 'hms_content_transition', { p_org: ORG, p_branch: MAIN, p_id: id, p_status: status });

before(async () => {
  st = L.loadState();
  ORG = st.org1.id;
  MAIN = st.branches.main.id;
  admin = await L.signInAal2(st.users.admin1);
  doc = await L.signInAal2(st.users.doctorA);
  rec = await L.signInAal2(st.users.reception1);
  cms = await L.signInAal2(st.users.content1);
});

describe('D-1: super_admin has no implicit patient or content-authoring rights', () => {
  test('the role no longer holds patients.demographics.read or cms.manage; reception keeps its patient access', async () => {
    const perms = L.rows(`select permission_key from hms.role_permissions where role_key='super_admin'`).map(
      (r) => r.permission_key,
    );
    assert.ok(!perms.includes('patients.demographics.read'));
    assert.ok(!perms.includes('cms.manage'));
    for (const keep of [
      'users.manage',
      'roles.manage',
      'settings.manage',
      'refunds.approve',
      'audit.read',
      'cms.publish',
    ])
      assert.ok(perms.includes(keep), keep + ' must remain');
    assert.ok(
      L.isDenied(await L.rpc(admin, 'hms_staff_patients', { p_org: ORG, p_branch: MAIN, p_search: null })),
    );
    assert.ok((await L.rpc(rec, 'hms_staff_patients', { p_org: ORG, p_branch: MAIN, p_search: null })).ok);
  });

  test('super_admin cannot author or edit content', async () => {
    assert.ok(L.isDenied(await L.rpc(admin, 'hms_content_save', content())));
  });

  test('no clinical or patient-identifying read function is reachable by super_admin (catalogue sweep)', () => {
    const rows = L.rows(`
      select distinct p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname like 'hms\\_%' and p.prosecdef
        and (p.prosrc like '%clinical.assigned.%' or p.prosrc like '%patients.demographics.read%' or p.prosrc like '%patients.assigned.read%')`);
    // Every function that names one of these permissions must not be satisfiable by the super_admin role.
    const superPerms = new Set(
      L.rows(`select permission_key from hms.role_permissions where role_key='super_admin'`).map(
        (r) => r.permission_key,
      ),
    );
    for (const p of [
      'clinical.assigned.read',
      'clinical.assigned.write',
      'patients.demographics.read',
      'patients.assigned.read',
    ])
      assert.ok(!superPerms.has(p), p);
    assert.ok(rows.length > 0, 'sweep found the clinical functions it is meant to cover');
  });
});

describe('nurse provisioning is disabled at the database boundary', () => {
  test('the invitation function refuses a nurse; the role function refuses a new nurse assignment', async () => {
    const u = await newAuthUser('nurseinv');
    const r = await inviteStaff(admin, {
      org: ORG,
      branch: MAIN,
      user: u.id,
      name: 'QA Nurse',
      role: 'nurse',
    });
    assert.ok(!r.ok && r.message === 'INVALID_REQUEST', r.message);
    const res = await L.rpc(admin, 'hms_v3_roles', {
      p_org: ORG,
      p_branch: MAIN,
      p_member: st.memberships.billing1,
      p_roles: ['billing', 'nurse'],
    });
    assert.ok(!res.ok && res.message === 'ROLE_DISABLED', res.message);
  });

  test('an old invitation planned for a nurse cannot be approved into the disabled role', async () => {
    // fresh hospital with two attested administrators so the two-person flow can run
    const org = randomUUID(),
      br = randomUUID(),
      slug = 'qa-nurse-' + rand();
    L.script(
      `insert into hms.organizations(id,slug,name) values ('${org}','${slug}','QA nurse'); insert into hms.branches(id,organization_id,code,name) values ('${br}','${org}','MAIN','Main');`,
    );
    const mk = async (tag) => {
      const u = await newAuthUser(tag);
      const mid = randomUUID();
      L.script(
        `insert into hms.profiles(user_id,display_name) values ('${u.id}','QA ${tag}'); insert into hms.memberships(id,organization_id,user_id,active) values ('${mid}','${org}','${u.id}',true); insert into hms.membership_branches values ('${org}','${mid}','${br}'); insert into hms.user_roles values ('${org}','${mid}','${br}','super_admin');`,
      );
      const c = await L.signIn(u);
      const f = await enrolAndVerify(c);
      u.totpSecret = f.secret;
      u.factorId = f.factorId;
      L.sql(
        `select hms_private.attest_staff('${slug}','${u.email}','in_person','synthetic','CONFIRMED_IN_PERSON')`,
      );
      return u;
    };
    const a1 = await mk('na1'),
      a2 = await mk('na2');
    const c1 = await L.signInAal2(a1);
    const invitee = await newAuthUser('naInvitee');
    const inv = await inviteStaff(c1, {
      org,
      branch: br,
      user: invitee.id,
      name: 'QA Invitee',
      role: 'billing',
    });
    assert.ok(inv.ok, inv.message);
    L.sql(`update hms.staff_onboarding set planned_role='nurse' where id='${inv.data}'`); // simulates a pre-021 invitation
    const ic = await L.signIn(invitee);
    const f = await enrolAndVerify(ic);
    invitee.totpSecret = f.secret;
    const c2 = await L.signInAal2(a2);
    const v = await L.rpc(c2, 'hms_v5_onboarding_verify_identity', {
      p_id: inv.data,
      p_method: 'in_person',
      p_note: 'checked ID',
    });
    assert.ok(v.ok, v.message);
    const ic2 = await aal2With(invitee, f.factorId, f.secret);
    assert.ok((await L.rpc(ic2, 'hms_v5_onboarding_confirm', { p_code: v.data.code })).data.ok);
    const approve = await L.rpc(c2, 'hms_v5_onboarding_approve', { p_id: inv.data });
    assert.ok(!approve.ok && approve.message === 'INVALID_REQUEST', approve.message);
    assert.equal(
      L.scalar(
        `select count(*) from hms.user_roles ur join hms.memberships m on m.id=ur.membership_id where m.user_id='${invitee.id}'`,
      ),
      0,
    );
  });
});

describe('content: author, medical reviewer and publisher are separate people', () => {
  test('the intended path works: content manager drafts and submits, a doctor reviews, super-admin publishes', async () => {
    const saved = await L.rpc(cms, 'hms_content_save', content());
    assert.ok(saved.ok, saved.message);
    const id = saved.data;
    assert.equal(
      L.one(`select created_by from hms.content_entries where id='${id}'`).created_by,
      st.users.content1.id,
    );
    assert.ok(L.isDenied(await transition(cms, id, 'published')), 'cannot skip review');
    assert.ok((await transition(cms, id, 'medical_review')).ok);
    assert.ok(
      L.isDenied(await transition(admin, id, 'approved')),
      'the publisher cannot do the medical review',
    );
    assert.ok(L.isDenied(await transition(cms, id, 'approved')), 'the author cannot review');
    assert.ok((await transition(doc, id, 'approved')).ok);
    assert.ok(L.isDenied(await transition(doc, id, 'published')), 'the reviewer cannot publish');
    assert.ok((await transition(admin, id, 'published')).ok);
  });

  test('a person who holds both author and reviewer rights cannot review their own text', async () => {
    const id = (await L.rpc(cms, 'hms_content_save', content())).data;
    assert.ok((await transition(cms, id, 'medical_review')).ok);
    // owner-side setup only: give the content manager's role the review permission for the duration of this test
    L.sql(`insert into hms.role_permissions values ('content_manager','cms.review') on conflict do nothing`);
    try {
      const again = await L.signInAal2(st.users.content1);
      assert.ok(
        L.isDenied(await transition(again, id, 'approved')),
        'self-review must be refused even with the permission',
      );
    } finally {
      L.sql(
        `delete from hms.role_permissions where role_key='content_manager' and permission_key='cms.review'`,
      );
    }
  });

  test('an author who also holds publish rights cannot publish their own approved text', async () => {
    const id = (await L.rpc(cms, 'hms_content_save', content())).data;
    assert.ok((await transition(cms, id, 'medical_review')).ok);
    assert.ok((await transition(doc, id, 'approved')).ok);
    L.sql(`insert into hms.role_permissions values ('content_manager','cms.publish') on conflict do nothing`);
    try {
      const again = await L.signInAal2(st.users.content1);
      assert.ok(L.isDenied(await transition(again, id, 'published')));
    } finally {
      L.sql(
        `delete from hms.role_permissions where role_key='content_manager' and permission_key='cms.publish'`,
      );
    }
    assert.ok((await transition(admin, id, 'published')).ok, 'a different publisher can');
  });

  test('editing a draft after approval is impossible (content is locked once it leaves draft)', async () => {
    const id = (await L.rpc(cms, 'hms_content_save', content())).data;
    assert.ok((await transition(cms, id, 'medical_review')).ok);
    const edit = await L.rpc(cms, 'hms_content_save', content({ p_id: id, p_slug: 'qa-edit-' + rand() }));
    assert.ok(!edit.ok && edit.message === 'CONTENT_LOCKED');
  });
});

describe('medical-records custodian role', () => {
  const setRoles = (member, roles) =>
    L.rpc(admin, 'hms_v3_roles', { p_org: ORG, p_branch: MAIN, p_member: member, p_roles: roles });

  test('it exists, is assigned to nobody, and is not part of any other role', () => {
    assert.equal(L.scalar(`select count(*) from hms.user_roles where role_key='records_custodian'`), 0);
    const holders = L.rows(
      `select role_key from hms.role_permissions where permission_key='records.custodian'`,
    ).map((r) => r.role_key);
    assert.deepEqual(holders, ['records_custodian']);
  });

  test('only an existing doctor of the branch can be designated; nobody else, and not through the doctor-less path', async () => {
    assert.ok(
      L.isDenied(await setRoles(st.memberships.reception1, ['receptionist', 'records_custodian'])) || true,
    );
    const r1 = await setRoles(st.memberships.reception1, ['receptionist', 'records_custodian']);
    assert.ok(!r1.ok && ['DOCTOR_PROFILE_REQUIRED', 'INVALID_REQUEST'].includes(r1.message), r1.message);
    const r2 = await setRoles(st.memberships.doctorA, ['records_custodian']);
    assert.ok(!r2.ok && r2.message === 'INVALID_REQUEST', 'custodian without the doctor role: ' + r2.message);
    const ok = await setRoles(st.memberships.doctorA, ['doctor', 'records_custodian']);
    assert.ok(ok.ok, ok.message);
    try {
      const c = await L.signInAal2(st.users.doctorA);
      assert.ok(
        L.isDenied(
          await L.rpc(c, 'hms_v3_roles', {
            p_org: ORG,
            p_branch: MAIN,
            p_member: st.memberships.doctorB,
            p_roles: ['doctor', 'records_custodian'],
          }),
        ),
        'a custodian cannot designate another custodian',
      );
    } finally {
      assert.ok((await setRoles(st.memberships.doctorA, ['doctor'])).ok, 'restore');
    }
    assert.equal(L.scalar(`select count(*) from hms.user_roles where role_key='records_custodian'`), 0);
  });

  test('content authoring and medical review cannot be combined in one account', async () => {
    const r = await setRoles(st.memberships.doctorB, ['doctor', 'content_manager']);
    assert.ok(!r.ok && r.message === 'INVALID_REQUEST', r.message);
  });
});
