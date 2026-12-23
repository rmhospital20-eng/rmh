'use strict';
// Builds the SYNTHETIC fixture set on the local disposable stack and writes tests/db/.state/fixtures.json.
// Everything here is fictional (example.test e-mail domain, 9190001xxxxx phone numbers). It truncates the
// hms schema first, so it only runs against the positively identified disposable stack (see guard.cjs).
const { randomUUID } = require('node:crypto');
const L = require('./lib.cjs');
const { NOTICE } = require('./scenario.cjs');

const ORG_SLUG = 'qa-hospital';
const OTHER_SLUG = 'qa-other';
const staffDefs = [
  // key, role, branch ('MAIN'|'BR2'|'OTHER'), active
  ['reception1', 'receptionist', 'MAIN', true],
  ['reception2', 'receptionist', 'MAIN', true],
  ['billing1', 'billing', 'MAIN', true],
  ['doctorA', 'doctor', 'MAIN', true],
  ['doctorB', 'doctor', 'MAIN', true],
  ['nurse1', 'nurse', 'MAIN', true],
  ['content1', 'content_manager', 'MAIN', true],
  ['admin1', 'super_admin', 'MAIN', true],
  ['deactivated1', 'receptionist', 'MAIN', false],
  ['crossbranch1', 'receptionist', 'BR2', true],
  ['crossorg1', 'receptionist', 'OTHER', true],
  ['noroles1', null, null, true],
];
const POOL = 68;

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const idx = i++;
        out[idx] = await fn(items[idx], idx);
      }
    }),
  );
  return out;
}

async function main() {
  const e = L.stackEnv();
  console.log('Target (identified disposable stack):', e.API_URL);

  // 1. Reset synthetic data. Only after every identity check in guard.cjs passed (opt-in, ports, container,
  //    database identity) and the disposable-test marker is present; any mismatch aborts before changes.
  L.guard.initMarker(e);
  L.guard.destroySyntheticData(e);

  // 2. Auth users.
  const admin = L.serviceClient();
  const users = {};
  const mk = async (key, spec) => {
    const password = L.strongPassword();
    let data, error;
    for (let attempt = 1; attempt <= 6; attempt++) {
      ({ data, error } = await admin.auth.admin.createUser({ ...spec, password, ...spec.confirm }));
      if (!error) break;
      await new Promise((r) => setTimeout(r, 700 * attempt)); // transient gateway errors after a restart
    }
    if (error) throw new Error(`createUser ${key}: ${error.message}`);
    users[key] = { key, id: data.user.id, password, email: spec.email, phone: spec.phone };
  };
  await pool(staffDefs, 2, ([key]) =>
    mk(key, { email: `${key}@qa.example.test`, confirm: { email_confirm: true } }),
  );
  const patientKeys = ['pA', 'pB', 'pC', 'pD'];
  await pool(patientKeys, 4, (key, i) =>
    mk(key, { phone: `+91900001${String(1001 + i)}`, confirm: { phone_confirm: true } }),
  );
  const poolKeys = Array.from({ length: POOL }, (_, i) => `pp${String(i + 1).padStart(3, '0')}`);
  await pool(poolKeys, 3, (key, i) =>
    mk(key, { phone: `+91900001${String(2001 + i)}`, confirm: { phone_confirm: true } }),
  );

  // 3. Hospital structure, memberships, roles, doctors, schedules.
  const org1 = randomUUID(),
    org2 = randomUUID(),
    main = randomUUID(),
    br2 = randomUUID(),
    other = randomUUID(),
    dept = randomUUID();
  const mem = {};
  const doc = { doctorA: randomUUID(), doctorB: randomUUID() };
  let s = `
    insert into hms.organizations(id,slug,name) values ('${org1}','${ORG_SLUG}','QA Hospital (synthetic)'),('${org2}','${OTHER_SLUG}','QA Other Hospital (synthetic)');
    insert into hms.branches(id,organization_id,code,name) values ('${main}','${org1}','MAIN','Main'),('${br2}','${org1}','BR2','Second branch'),('${other}','${org2}','MAIN','Other main');
    insert into hms.hospital_settings(organization_id,branch_id,booking_enabled,online_payment_enabled) values
      ('${org1}','${main}',true,true),('${org1}','${br2}',true,false),('${org2}','${other}',true,false);
    insert into hms.departments(id,organization_id,name) values ('${dept}','${org1}','General medicine');
  `;
  for (const [key, role, branch, active] of staffDefs) {
    if (!role) continue;
    const org = branch === 'OTHER' ? org2 : org1;
    const br = branch === 'OTHER' ? other : branch === 'BR2' ? br2 : main;
    const m = randomUUID();
    mem[key] = m;
    s += `
      insert into hms.profiles(user_id,display_name) values ('${users[key].id}','QA ${key}');
      insert into hms.memberships(id,organization_id,user_id,active) values ('${m}','${org}','${users[key].id}',${active});
      insert into hms.membership_branches values ('${org}','${m}','${br}');
      insert into hms.user_roles values ('${org}','${m}','${br}','${role}');`;
  }
  for (const key of ['doctorA', 'doctorB']) {
    s += `
      insert into hms.doctors(id,organization_id,membership_id,department_id,public_slug,display_name,registration_number,specialty,active,published,fee_paise)
        values ('${doc[key]}','${org1}','${mem[key]}','${dept}','qa-${key.toLowerCase()}','Dr QA ${key.slice(-1)}','QA-REG-${key.slice(-1)}','General medicine',true,true,50000);
      insert into hms.doctor_branches(organization_id,doctor_id,branch_id) values ('${org1}','${doc[key]}','${main}');
      insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
        select '${org1}','${doc[key]}','${main}',d,'09:00','17:00',30 from generate_series(0,6) d;`;
  }
  // Reception stamps the published privacy policy version on the consents it records (staff routes read it from here).
  const adminId = users.admin1.id;
  s += `
    insert into hms.policy_versions(organization_id,kind,version,document,status,effective_from,created_by,edited_by,approved_by,approved_at,approval_reference,published_by,published_at)
      values ('${org1}','privacy','${NOTICE}','{"title":"QA privacy notice (synthetic)"}','published',now()-interval '1 minute','${adminId}','${adminId}','${adminId}',now(),'QA synthetic fixture','${adminId}',now());`;
  L.script(s);
  // Slots for 6 local days (uses the application's own generator).
  L.sql(`select hms_private.generate_slots('${org1}','${main}',(now() at time zone 'Asia/Kolkata')::date,6)`);

  // 4. TOTP enrolment for every staff account (so AAL2 and AAL1 sessions can both be produced).
  for (const [key, role] of staffDefs) {
    const c = await L.signIn(users[key]);
    const enr = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'phase0' });
    if (enr.error) throw new Error(`mfa enroll ${key}: ${enr.error.message}`);
    const ch = await c.auth.mfa.challenge({ factorId: enr.data.id });
    const v = await c.auth.mfa.verify({
      factorId: enr.data.id,
      challengeId: ch.data.id,
      code: L.totp(enr.data.totp.secret),
    });
    if (v.error) throw new Error(`mfa verify ${key}: ${v.error.message}`);
    users[key].totpSecret = enr.data.totp.secret;
    users[key].role = role;
  }

  // 5. Onboarding attestation (migration 019+): the synthetic stand-in for the owner-run
  //    supabase/setup/02_attest_staff.sql. Skipped on a pre-019 schema so the vulnerable baseline stays reproducible.
  if (L.scalar(`select to_regprocedure('hms_private.attest_staff(text,text,text,text,text)') is not null`)) {
    for (const [key, role, branch, active] of staffDefs) {
      if (!role || !active) continue; // deactivated1 stays inactive and unattested; noroles1 has no membership
      const slug = branch === 'OTHER' ? OTHER_SLUG : ORG_SLUG;
      L.sql(
        `select hms_private.attest_staff('${slug}','${users[key].email}','in_person','synthetic test fixture','CONFIRMED_IN_PERSON')`,
      );
    }
    console.log('Onboarding attestation applied to active synthetic staff.');
  }

  const slots = L.rows(`
    select s.id, s.doctor_id, s.starts_at from hms.appointment_slots s
    where s.organization_id='${org1}' order by s.doctor_id, s.starts_at`);
  L.saveState({
    createdAt: new Date().toISOString(),
    org1: { id: org1, slug: ORG_SLUG },
    org2: { id: org2, slug: OTHER_SLUG },
    branches: {
      main: { id: main, code: 'MAIN' },
      br2: { id: br2, code: 'BR2' },
      other: { id: other, code: 'MAIN' },
    },
    doctors: { doctorA: doc.doctorA, doctorB: doc.doctorB },
    memberships: mem,
    users,
    patientKeys,
    poolKeys,
    slots,
  });
  console.log(
    `Fixtures ready: ${staffDefs.length} staff, ${patientKeys.length + POOL} patient accounts, ${slots.length} slots.`,
  );
}

main().catch((err) => {
  console.error('SETUP FAILED:', err.message);
  process.exit(1);
});
