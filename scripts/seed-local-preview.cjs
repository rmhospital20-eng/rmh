'use strict';
// Gives the DISPOSABLE local stack a realistic hospital identity so the website and portal can be reviewed
// without "QA"/"synthetic" wording. It uses only facts the owner supplied (docs/website-content/master-information.json
// and the printed letterhead): no invented email, registration number, legal operator, fee or clinical claim.
// Guarded exactly like the database tests: tests/db/guard.cjs refuses any target except hms-phase0-local.
//   HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local node scripts/seed-local-preview.cjs
// It is NOT a production setup script. Production values are entered in the portal (docs/PRODUCTION-CHECKLIST.md).
const L = require('../tests/db/lib.cjs');
const { policyDrafts, policyText } = require('../packages/types/policies.ts');

L.stackEnv(); // runs the full disposable-stack guard; throws for anything else
const fx = L.loadState();
const org = fx.org1.id;
const branch = fx.branches.main.id;
const u = fx.users;
const q = (v) => "'" + String(v).replaceAll("'", "''") + "'";

const name = 'RAJNISH MEMORIAL HOSPITAL';
const settings = {
  name,
  shortName: 'RM Hospital',
  hindiName: 'रजनीश मेमोरियल हॉस्पिटल',
  address: 'Patel Complex, Rauza Road, near Ishwar Chandra Vidyasagar School, Sasaram, Rohtas, Bihar 821115',
  landmark: 'Near Ishwar Chandra Vidyasagar School',
  city: 'Sasaram',
  district: 'Rohtas',
  state: 'Bihar',
  pinCode: '821115',
  country: 'India',
  phone: '+917870596004',
  whatsapp: '+917870596004',
  hours: 'Consultation 10:00 AM to 4:00 PM, closed on Saturdays. Emergency service available 24 hours.',
  description:
    'RAJNISH MEMORIAL HOSPITAL in Sasaram, Rohtas, Bihar, led by principal doctor Dr. Ambedkar Ranjan.',
  grievanceContact: 'Hospital reception: +91 78705 96004',
  arrivalInstructions:
    'Come to Patel Complex, Rauza Road, near Ishwar Chandra Vidyasagar School, Sasaram, and bring your booking confirmation.',
  mapQuery: 'RAJNISH MEMORIAL HOSPITAL, Rauza Road, Sasaram, Rohtas, Bihar 821115',
};
const profileNames = {
  admin1: 'Hospital administrator',
  content1: 'Content manager',
  reception1: 'Reception',
  reception2: 'Reception',
  billing1: 'Billing desk',
  nurse1: 'Nurse',
  doctorA: 'Dr. Ambedkar Ranjan',
  doctorB: 'RM Hospital review desk',
};

let sql = 'BEGIN;\n';
sql += `UPDATE hms.organizations SET name=${q(name)} WHERE id=${q(org)};\n`;
sql += `UPDATE hms.branches SET name='Main' WHERE id=${q(branch)};\n`;
for (const [key, display] of Object.entries(profileNames))
  sql += `UPDATE hms.profiles SET display_name=${q(display)} WHERE user_id=${q(u[key].id)};\n`;

// Published settings (the portal normally publishes these through two-person review; direct write is local only).
sql += `INSERT INTO hms.website_settings(organization_id,branch_id,draft,published,status,edited_by,reviewed_by,published_by,published_at)
 VALUES(${q(org)},${q(branch)},${q(JSON.stringify(settings))},${q(JSON.stringify(settings))},'published',${q(u.content1.id)},${q(u.doctorB.id)},${q(u.admin1.id)},now())
 ON CONFLICT(organization_id,branch_id) DO UPDATE SET draft=excluded.draft,published=excluded.published,status='published',published_at=now(),updated_at=now();\n`;

// Policies and privacy notice: replace the earlier fixture versions with the repository's real templates.
for (const t of ['hms.policy_versions', 'hms.privacy_notices'])
  sql += `ALTER TABLE ${t} DISABLE TRIGGER USER;\n`;
sql += `DELETE FROM hms.policy_versions WHERE organization_id=${q(org)};\nDELETE FROM hms.privacy_notices WHERE organization_id=${q(org)};\n`;
for (const kind of ['privacy', 'terms', 'refund']) {
  const d = { ...policyDrafts[kind], status: 'published', effectiveFrom: new Date().toISOString() };
  sql += `INSERT INTO hms.policy_versions(organization_id,kind,version,document,status,effective_from,created_by,edited_by,approved_by,approved_at,approval_reference,published_by,published_at)
 VALUES(${q(org)},${q(kind)},${q(d.version)},${q(JSON.stringify(d))},'published',now()-interval '1 minute',${q(u.content1.id)},${q(u.content1.id)},${q(u.admin1.id)},now(),'Owner approval, local preview',${q(u.admin1.id)},now());\n`;
  if (kind === 'privacy')
    sql += `INSERT INTO hms.privacy_notices(organization_id,version,title,body_en,body_hi,published_by)
 VALUES(${q(org)},${q(d.version)},${q(d.title)},${q(policyText(d, 'en'))},${q(policyText(d, 'hi'))},${q(u.admin1.id)});\n`;
}
for (const t of ['hms.policy_versions', 'hms.privacy_notices'])
  sql += `ALTER TABLE ${t} ENABLE TRIGGER USER;\n`;

// The principal doctor, from the owner's letterhead and identity notes. Registration number stays empty until verified.
sql += `UPDATE hms.doctors SET display_name='Dr. Ambedkar Ranjan',public_slug='dr-ambedkar-ranjan',specialty='General Medicine',
 qualifications='MBBS, MD (Medicine), PGDGM',experience='Former Senior Resident, Trauma Centre, IMS BHU (as printed on the hospital letterhead).',
 bio='Dr. Ambedkar Ranjan is the principal doctor and owner of RAJNISH MEMORIAL HOSPITAL in Sasaram, Bihar.',
 registration_number=NULL,fee_paise=50000,profile_verified=true,published=true,active=true WHERE organization_id=${q(org)} AND public_slug IN ('qa-doctora','dr-ambedkar-ranjan');\n`;
sql += `UPDATE hms.doctors SET published=false WHERE organization_id=${q(org)} AND public_slug='qa-doctorb';\n`;
sql += `UPDATE hms.departments SET name='General Medicine' WHERE organization_id=${q(org)} AND name ILIKE 'General medicine';\n`;
// Local preview only: staff sign in with email and password (no authenticator) and one person may review and publish
// website content. Production keeps both defaults (authenticator required, different people required).
sql += `INSERT INTO hms.security_policy(organization_id,mfa_required,separate_duties) VALUES (${q(org)},false,false) ON CONFLICT (organization_id) DO UPDATE SET mfa_required=false,separate_duties=false,updated_at=now();\n`;
sql += 'COMMIT;\n';

L.script(sql);
console.log(L.scalar(`select public.hms_public_settings('qa-hospital','MAIN')::text`));
