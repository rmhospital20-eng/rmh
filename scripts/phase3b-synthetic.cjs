'use strict';
// Additive fixture data for the isolated Phase 3B development stack. Never truncates or resets a database.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'),
  work = path.join(os.tmpdir(), 'rm-hospital-phase3b-local'),
  container = 'supabase_db_hms-phase3b-local';
const run = (cmd, args, input) => spawnSync(cmd, args, { input, encoding: 'utf8', windowsHide: true });
const stat = run('supabase', ['status', '--workdir', work, '-o', 'json']);
if (stat.status !== 0) throw new Error('Isolated Phase 3B stack is not running.');
const local = JSON.parse(stat.stdout);
if (new URL(local.API_URL).hostname !== '127.0.0.1' || new URL(local.API_URL).port !== '56321')
  throw new Error('Unexpected stack; refusing.');
const inspect = run('docker', ['inspect', container, '--format', '{{json .NetworkSettings.Ports}}']);
if (inspect.status !== 0 || !JSON.parse(inspect.stdout)['5432/tcp'].some((x) => x.HostPort === '56322'))
  throw new Error('Local container identity mismatch.');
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
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}
const quote = (x) => "'" + String(x).replaceAll("'", "''") + "'";
(async () => {
  for (const file of [
    '202611240036_patient_documents_and_launch_guards.sql',
    '202611240037_verified_family_booking.sql',
    '202611240038_public_media_and_structure.sql',
    '202611240039_patient_notification_centre.sql',
  ]) {
    if (
      sql(
        file.includes('039')
          ? "select to_regprocedure('public.hms_product_patient_notifications(text,timestamptz)') is null"
          : file.includes('038')
            ? "select to_regprocedure('public.hms_product_structure(uuid,uuid,text,text,uuid,text,text,text,boolean)') is null"
            : file.includes('037')
              ? "select to_regprocedure('public.hms_product_family_grants(text,text)') is null"
              : "select to_regprocedure('public.hms_product_my_identity(text)') is null",
      ) === 't'
    )
      sql(fs.readFileSync(path.join(root, 'supabase', 'migrations', file), 'utf8'));
  }
  if (sql("select count(*) from hms.organizations where slug='rm-local-synthetic'") !== '0') {
    console.log('Existing synthetic fixtures retained; no reset performed.');
    return;
  }
  const users = [];
  for (const name of ['doctor', 'author', 'reviewer', 'publisher']) {
    const r = await fetch(local.API_URL + '/auth/v1/admin/users', {
      method: 'POST',
      headers: {
        apikey: local.SERVICE_ROLE_KEY,
        Authorization: 'Bearer ' + local.SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: `phase3b-${name}@qa.example.test`,
        password: crypto.randomBytes(24).toString('hex'),
        email_confirm: true,
      }),
    });
    if (!r.ok) throw new Error('Unable to create local synthetic identity.');
    users.push((await r.json()).id);
  }
  const [doctor, author, reviewer, publisher] = users,
    org = crypto.randomUUID(),
    branch = crypto.randomUUID(),
    dep = crypto.randomUUID(),
    member = crypto.randomUUID(),
    doc = crypto.randomUUID();
  const ts = require('typescript'),
    exports = {};
  new Function(
    'exports',
    ts.transpileModule(fs.readFileSync(path.join(root, 'packages/types/policies.ts'), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
  )(exports);
  const settings = {
    name: 'RM Hospital · Local synthetic environment',
    legalOperator: 'Synthetic local test operator — not a legal entity',
    address: 'Local test location — not a hospital address',
    phone: '+919000000001',
    email: 'support@qa.example.test',
    hours: 'Synthetic outpatient schedule · local development only',
    privacyEmail: 'privacy@qa.example.test',
    grievanceContact: 'Local synthetic test support only',
    processorSummary: 'Local Supabase only. External providers disabled.',
    retentionSummary: 'Synthetic development records; no statutory retention claim.',
    arrivalInstructions: 'Synthetic appointment. Do not attend a hospital based on this record.',
  };
  let body = `BEGIN;
 INSERT INTO hms.organizations(id,slug,name) VALUES(${quote(org)},'rm-local-synthetic','RM Hospital local synthetic');
 INSERT INTO hms.branches(id,organization_id,code,name) VALUES(${quote(branch)},${quote(org)},'MAIN','Local synthetic branch');
 INSERT INTO hms.hospital_settings(organization_id,branch_id,booking_enabled,online_payment_enabled) VALUES(${quote(org)},${quote(branch)},true,false);
 INSERT INTO hms.departments(id,organization_id,name) VALUES(${quote(dep)},${quote(org)},'Synthetic outpatient consultation');
 INSERT INTO hms.profiles(user_id,display_name) VALUES(${quote(doctor)},'Dr Local Synthetic');
 INSERT INTO hms.memberships(id,organization_id,user_id) VALUES(${quote(member)},${quote(org)},${quote(doctor)});
 INSERT INTO hms.membership_branches VALUES(${quote(org)},${quote(member)},${quote(branch)});
 INSERT INTO hms.user_roles VALUES(${quote(org)},${quote(member)},${quote(branch)},'doctor');
 INSERT INTO hms.doctors(id,organization_id,membership_id,department_id,public_slug,display_name,specialty,fee_paise,published,profile_verified,bio,languages)
 VALUES(${quote(doc)},${quote(org)},${quote(member)},${quote(dep)},'local-synthetic','Dr Local Synthetic','Synthetic outpatient consultation',50000,true,true,'Synthetic profile for local development. Not an actual clinician.','English, Hindi');
 INSERT INTO hms.doctor_branches(organization_id,doctor_id,branch_id) VALUES(${quote(org)},${quote(doc)},${quote(branch)});
 INSERT INTO hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes) SELECT ${quote(org)},${quote(doc)},${quote(branch)},d,'09:00','17:00',30 FROM generate_series(0,6) d;
 INSERT INTO hms.appointment_slots(organization_id,branch_id,doctor_id,starts_at,ends_at) SELECT ${quote(org)},${quote(branch)},${quote(doc)},x,x+interval '30 minutes' FROM generate_series(0,30) day CROSS JOIN LATERAL generate_series(((now() at time zone 'Asia/Kolkata')::date+day+time '09:00') at time zone 'Asia/Kolkata',((now() at time zone 'Asia/Kolkata')::date+day+time '16:30') at time zone 'Asia/Kolkata',interval '30 minutes') x;
 INSERT INTO hms.website_settings(organization_id,branch_id,draft,published,status,edited_by,reviewed_by,published_by,published_at) VALUES(${quote(org)},${quote(branch)},${quote(JSON.stringify(settings))},${quote(JSON.stringify(settings))},'published',${quote(author)},${quote(reviewer)},${quote(publisher)},now());
 `;
  for (const kind of ['privacy', 'terms', 'refund']) {
    const d = {
      ...exports.policyDrafts[kind],
      version: 'synthetic-only',
      status: 'published',
      effectiveFrom: new Date().toISOString(),
    };
    body += `INSERT INTO hms.policy_versions(organization_id,kind,version,document,status,effective_from,created_by,edited_by,approved_by,approved_at,approval_reference,published_by,published_at) VALUES(${quote(org)},${quote(kind)},'synthetic-only',${quote(JSON.stringify(d))},'published',now()-interval '1 minute',${quote(author)},${quote(author)},${quote(reviewer)},now(),'SYNTHETIC FIXTURE ONLY — no legal approval',${quote(publisher)},now());\n`;
    if (kind === 'privacy')
      body += `INSERT INTO hms.privacy_notices(organization_id,version,title,body_en,body_hi,published_by) VALUES(${quote(org)},'synthetic-only',${quote(d.title)},${quote(exports.policyText(d, 'en'))},${quote(exports.policyText(d, 'hi'))},${quote(publisher)});\n`;
  }
  body += 'COMMIT;';
  sql(body);
  console.log(
    'Added isolated synthetic directory, schedules and policy fixtures. No real hospital information or legal approval is represented.',
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
