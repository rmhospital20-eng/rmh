// Synthetic identities for the uniquely owned Phase 8 Supabase. Secrets/sessions never leave process memory.
const { randomUUID, randomBytes, createHmac } = require('node:crypto');
const { createRequire } = require('node:module');
const path = require('node:path');
const S = require('./website-phase8-stack.cjs');
const portalRequire = createRequire(path.join(S.root, 'apps/portal/package.json'));
const { createClient } = portalRequire('@supabase/supabase-js');
const quote = (x) => "'" + String(x).replaceAll("'", "''") + "'";
function totp(secret) {
  let n = 0,
    v = 0,
    bytes = [];
  for (const c of secret.toUpperCase().replace(/=+$/, '')) {
    v = (v << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    n += 5;
    if (n >= 8) {
      bytes.push((v >>> (n - 8)) & 255);
      n -= 8;
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac('sha1', Buffer.from(bytes)).update(counter).digest(),
    offset = hash[hash.length - 1] & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
const ok = (r) => {
  if (r.error) throw Error(r.error.message);
  return r.data;
};
async function createFixtures() {
  const env = S.local(),
    org = randomUUID(),
    branch = randomUUID(),
    otherOrg = randomUUID(),
    otherBranch = randomUUID(),
    doctor = randomUUID(),
    department = randomUUID(),
    suffix = Date.now(),
    slug = 'phase8-synthetic-' + suffix;
  const client = (key) =>
    createClient(env.API_URL, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  const service = client(env.SERVICE_ROLE_KEY),
    anon = client(env.ANON_KEY),
    users = {};
  S.sql(
    `INSERT INTO hms.organizations(id,slug,name) VALUES('${org}',${quote(slug)},'Synthetic Phase 8 Hospital'),('${otherOrg}',${quote(slug + '-other')},'Other synthetic organization');INSERT INTO hms.branches(id,organization_id,code,name) VALUES('${branch}','${org}','MAIN','Synthetic main'),('${otherBranch}','${otherOrg}','MAIN','Other synthetic main');`,
  );
  for (const [key, role] of [
    ['editor', 'content_manager'],
    ['reviewer', 'doctor'],
    ['publisher', 'super_admin'],
    ['billing', 'billing'],
    ['receptionist', 'receptionist'],
    ['outsider', 'content_manager'],
  ]) {
    const email = `phase8-${suffix}-${key}@fixture.example.test`,
      password = randomBytes(28).toString('base64url') + '-aA9!';
    const user = ok(await service.auth.admin.createUser({ email, password, email_confirm: true })).user,
      c = client(env.ANON_KEY);
    ok(await c.auth.signInWithPassword({ email, password }));
    const factor = ok(
      await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Isolated Phase 8 fixture' }),
    );
    const challenge = ok(await c.auth.mfa.challenge({ factorId: factor.id }));
    ok(
      await c.auth.mfa.verify({
        factorId: factor.id,
        challengeId: challenge.id,
        code: totp(factor.totp.secret),
      }),
    );
    const member = randomUUID(),
      o = key === 'outsider' ? otherOrg : org,
      b = key === 'outsider' ? otherBranch : branch;
    S.sql(
      `INSERT INTO hms.profiles(user_id,display_name) VALUES('${user.id}',${quote('Synthetic ' + key)});INSERT INTO hms.memberships(id,organization_id,user_id,active) VALUES('${member}','${o}','${user.id}',true);INSERT INTO hms.membership_branches VALUES('${o}','${member}','${b}');INSERT INTO hms.user_roles VALUES('${o}','${member}','${b}',${quote(role)});SELECT hms_private.attest_staff(${quote(key === 'outsider' ? slug + '-other' : slug)},${quote(email)},'in_person','Synthetic local fixture only','CONFIRMED_IN_PERSON');`,
    );
    users[key] = {
      id: user.id,
      member,
      client: c,
      session: ok(await c.auth.getSession()).session,
      email,
      password,
      factorId: factor.id,
      totpSecret: factor.totp.secret,
    };
  }
  S.sql(
    `INSERT INTO hms.hospital_settings(organization_id,branch_id,booking_enabled,online_payment_enabled) VALUES('${org}','${branch}',true,true);INSERT INTO hms.departments(id,organization_id,name) VALUES('${department}','${org}','Synthetic general care');INSERT INTO hms.doctors(id,organization_id,membership_id,department_id,public_slug,display_name,registration_number,specialty,active,published,profile_verified,fee_paise) VALUES('${doctor}','${org}','${users.reviewer.member}','${department}','synthetic-physician','Dr. Synthetic Fixture','SYNTHETIC-ONLY','Synthetic test specialty',true,true,true,47000);INSERT INTO hms.doctor_branches(organization_id,doctor_id,branch_id) VALUES('${org}','${doctor}','${branch}');INSERT INTO hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes) SELECT '${org}','${doctor}','${branch}',d,'10:00','12:00',30 FROM generate_series(0,6)d;SELECT hms_private.generate_slots('${org}','${branch}',(now() AT TIME ZONE 'Asia/Kolkata')::date+1,4);INSERT INTO hms.website_settings(organization_id,branch_id,draft,published,status,edited_by) VALUES('${org}','${branch}','{}','{"name":"Synthetic Phase 8 Hospital"}','published','${users.publisher.id}');`,
  );
  const rpc = async (actor, name, args = {}, scoped = true) =>
    ok(
      await (actor === 'anon' ? anon : actor === 'service' ? service : users[actor].client).rpc(name, {
        ...(scoped ? { p_org: org, p_branch: branch } : {}),
        ...args,
      }),
    );
  const policies = {};
  for (const kind of ['privacy', 'terms', 'refund']) {
    const document = {
      kind,
      version: 'synthetic-' + suffix,
      title: 'Synthetic policy fixture',
      titleHi: 'केवल स्थानीय परीक्षण नीति',
      sections: Array.from({ length: 5 }, (_, i) => ({
        id: 'section-' + i,
        title: 'Synthetic test section',
        titleHi: 'परीक्षण अनुभाग',
        text: 'Synthetic fixture only. This is not an approved hospital policy.',
        textHi: 'यह केवल स्थानीय परीक्षण की सामग्री है, अस्पताल की स्वीकृत नीति नहीं है।',
      })),
    };
    const id = await rpc('editor', 'hms_website_policy_save', {
        p_id: null,
        p_expected: null,
        p_document: document,
      }),
      stamp = () => S.sql(`SELECT updated_at FROM hms.policy_versions WHERE id='${id}';`);
    await rpc('editor', 'hms_website_policy_transition', {
      p_id: id,
      p_expected: stamp(),
      p_action: 'submit',
    });
    await rpc('reviewer', 'hms_website_policy_transition', {
      p_id: id,
      p_expected: stamp(),
      p_action: 'approve',
      p_effective: new Date(Date.now() - 60000).toISOString(),
      p_reference: 'Synthetic acceptance fixture only',
    });
    await rpc('publisher', 'hms_website_policy_transition', {
      p_id: id,
      p_expected: stamp(),
      p_action: 'publish',
    });
    policies[kind] = id;
  }
  for (const [index, key] of ['patient', 'otherPatient'].entries()) {
    const phone = '+91900000000' + (index + 1),
      c = client(env.ANON_KEY);
    // Only these two predefined synthetic numbers exist in the owned local config. No SMS provider is contacted.
    ok(await c.auth.signInWithOtp({ phone }));
    const verified = ok(await c.auth.verifyOtp({ phone, token: '123456', type: 'sms' }));
    users[key] = { id: verified.user.id, client: c, session: ok(await c.auth.getSession()).session };
  }
  const slots = JSON.parse(
    S.sql(
      `SELECT json_agg(s ORDER BY s.starts_at) FROM (SELECT id,starts_at FROM hms.appointment_slots WHERE doctor_id='${doctor}' ORDER BY starts_at) s;`,
    ),
  );
  return {
    env,
    org,
    branch,
    otherOrg,
    otherBranch,
    doctor,
    department,
    slug,
    users,
    policies,
    slots,
    rpc,
    renew: async (key) => {
      const u = users[key],
        challenge = ok(await u.client.auth.mfa.challenge({ factorId: u.factorId }));
      ok(
        await u.client.auth.mfa.verify({
          factorId: u.factorId,
          challengeId: challenge.id,
          code: totp(u.totpSecret),
        }),
      );
      u.session = ok(await u.client.auth.getSession()).session;
    },
    service,
    anon,
    ok,
    quote,
  };
}
module.exports = { createFixtures, quote, ok, portalRequire };
