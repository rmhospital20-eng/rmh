'use strict';
// Synthetic STAFF logins for the isolated Phase 3B development stack, so the staff screens can be tried locally
// (reception: prescription register, scanner capture; doctor: patient history, scan viewer).
//
// Additive and idempotent: it never truncates or resets anything. It refuses to run unless the stack is the disposable one
// on 127.0.0.1:56321 whose database container publishes 56322 (same guards as scripts/phase3b-synthetic.cjs).
// Run `node scripts/phase3b-local.cjs --start`, then `node scripts/phase3b-synthetic.cjs`, then this script.
//
//   node scripts/phase3b-local-staff.cjs                  reception + the seeded doctor
//   node scripts/phase3b-local-staff.cjs --second-doctor  also an unrelated doctor with NO care assignment (for 403 checks)
//
// What it changes, for the synthetic organisation `rm-local-synthetic` only: creates the receptionist (and optional second
// doctor), marks staff onboarding active for them and the seeded doctor, and switches the organisation's authenticator and
// separation-of-duties policy off, because no authenticator app exists on a throwaway stack. Passwords are random per run and are
// written to the gitignored scripts/.local-staff.json; they are never printed. Staff sign-in also needs Cloudflare's dummy
// Turnstile site key in scripts/.env.local-preview (see scripts/phase3b-local.cjs).
const { spawnSync } = require('node:child_process'),
  crypto = require('node:crypto'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');

const work = path.join(os.tmpdir(), 'rm-hospital-phase3b-local'),
  container = 'supabase_db_hms-phase3b-local',
  outFile = path.join(__dirname, '.local-staff.json'),
  secondDoctor = process.argv.includes('--second-doctor');
const run = (cmd, args, input) =>
  spawnSync(cmd, args, { input, encoding: 'utf8', windowsHide: true, shell: cmd === 'supabase' });

const stat = run('supabase', ['status', '--workdir', work, '-o', 'json']);
if (stat.status !== 0) throw new Error('Isolated Phase 3B stack is not running.');
const local = JSON.parse(stat.stdout),
  api = new URL(local.API_URL);
if (api.hostname !== '127.0.0.1' || api.port !== '56321') throw new Error('Unexpected stack; refusing.');
const inspect = run('docker', ['inspect', container, '--format', '{{json .NetworkSettings.Ports}}']);
if (inspect.status !== 0 || !JSON.parse(inspect.stdout)['5432/tcp'].some((x) => x.HostPort === '56322'))
  throw new Error('Local container identity mismatch; refusing.');

function sql(text) {
  const r = run(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-q',
      '-t',
      '-A',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    text,
  );
  if (r.status !== 0) throw new Error('SQL failed: ' + (r.stderr || '').slice(0, 300));
  return r.stdout.trim();
}
const quote = (x) => "'" + String(x).replaceAll("'", "''") + "'";
const headers = {
  apikey: local.SERVICE_ROLE_KEY,
  Authorization: 'Bearer ' + local.SERVICE_ROLE_KEY,
  'Content-Type': 'application/json',
};
async function ensureUser(email, password) {
  const created = await fetch(local.API_URL + '/auth/v1/admin/users', {
    method: 'POST',
    headers,
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (created.ok) return (await created.json()).id;
  const id = sql(`select id from auth.users where email=${quote(email)}`);
  if (!id) throw new Error('Cannot create or find ' + email);
  const reset = await fetch(local.API_URL + '/auth/v1/admin/users/' + id, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ password }),
  });
  if (!reset.ok) throw new Error('Cannot set the password for ' + email);
  return id;
}

(async () => {
  if (sql("select count(*) from hms.organizations where slug='rm-local-synthetic'") === '0')
    throw new Error('Run node scripts/phase3b-synthetic.cjs first.');
  const password = 'Local-' + crypto.randomBytes(9).toString('hex') + '-Aa1!',
    emails = {
      receptionEmail: 'phase3b-reception@qa.example.test',
      doctorEmail: 'phase3b-doctor@qa.example.test',
      ...(secondDoctor && { otherDoctorEmail: 'phase3b-doctor2@qa.example.test' }),
    };
  const reception = await ensureUser(emails.receptionEmail, password),
    doctor = await ensureUser(emails.doctorEmail, password),
    other = secondDoctor ? await ensureUser(emails.otherDoctorEmail, password) : null;

  sql(`BEGIN;
DO $$
DECLARE org uuid; branch uuid; dept uuid; m uuid; who uuid; doc uuid;
BEGIN
 SELECT id INTO org FROM hms.organizations WHERE slug='rm-local-synthetic';
 SELECT id INTO branch FROM hms.branches WHERE organization_id=org AND code='MAIN';
 SELECT id INTO dept FROM hms.departments WHERE organization_id=org LIMIT 1;
 INSERT INTO hms.profiles(user_id,display_name) VALUES(${quote(reception)},'Local Reception') ON CONFLICT(user_id) DO NOTHING;
 INSERT INTO hms.memberships(organization_id,user_id) VALUES(org,${quote(reception)}) ON CONFLICT(organization_id,user_id) DO UPDATE SET active=true;
 SELECT id INTO m FROM hms.memberships WHERE organization_id=org AND user_id=${quote(reception)};
 INSERT INTO hms.membership_branches VALUES(org,m,branch) ON CONFLICT DO NOTHING;
 INSERT INTO hms.user_roles VALUES(org,m,branch,'receptionist') ON CONFLICT DO NOTHING;
 ${
   other
     ? `INSERT INTO hms.profiles(user_id,display_name) VALUES(${quote(other)},'Dr Unrelated Synthetic') ON CONFLICT(user_id) DO NOTHING;
 INSERT INTO hms.memberships(organization_id,user_id) VALUES(org,${quote(other)}) ON CONFLICT(organization_id,user_id) DO UPDATE SET active=true;
 SELECT id INTO m FROM hms.memberships WHERE organization_id=org AND user_id=${quote(other)};
 INSERT INTO hms.membership_branches VALUES(org,m,branch) ON CONFLICT DO NOTHING;
 INSERT INTO hms.user_roles VALUES(org,m,branch,'doctor') ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM hms.doctors WHERE membership_id=m) THEN
  INSERT INTO hms.doctors(id,organization_id,membership_id,department_id,public_slug,display_name,specialty,fee_paise,published,profile_verified,bio,languages)
   VALUES(gen_random_uuid(),org,m,dept,'local-synthetic-unrelated','Dr Unrelated Synthetic','Synthetic outpatient consultation',50000,false,false,'Synthetic second doctor for access checks. Not an actual clinician.','English')
   RETURNING id INTO doc;
  INSERT INTO hms.doctor_branches(organization_id,doctor_id,branch_id) VALUES(org,doc,branch);
 END IF;`
     : ''
 }
 FOREACH who IN ARRAY ARRAY[${[reception, doctor, other].filter(Boolean).map(quote).join(',')}]::uuid[] LOOP
  SELECT id INTO m FROM hms.memberships WHERE organization_id=org AND user_id=who;
  INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,source,verified_at,verification_method,verification_note,approved_at,confirmed_at)
   VALUES(org,branch,m,who,'active','owner_attestation',now(),'second_channel','local synthetic fixture',now(),now())
  ON CONFLICT(membership_id) DO UPDATE SET state='active',source='owner_attestation',verified_at=now(),verification_method='second_channel',
   verification_note='local synthetic fixture',approved_at=now(),confirmed_at=now(),code_hash=NULL,code_expires_at=NULL,code_failures=0,
   suspended_at=NULL,suspended_by=NULL,suspend_reason=NULL,updated_at=now();
 END LOOP;
 INSERT INTO hms.security_policy(organization_id,mfa_required,separate_duties) VALUES(org,false,false)
  ON CONFLICT(organization_id) DO UPDATE SET mfa_required=false,separate_duties=false,updated_at=now();
END $$;
COMMIT;`);
  fs.writeFileSync(outFile, JSON.stringify({ ...emails, password }, null, 2));
  console.log('Local staff ready: ' + Object.values(emails).join(', '));
  console.log(
    'Password saved to scripts/.local-staff.json (gitignored). Authenticator policy is off for this synthetic organisation only.',
  );
})().catch((e) => {
  console.error('FAILED: ' + e.message);
  process.exit(1);
});
