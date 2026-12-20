-- STAGING ONLY. Never run this against production.
-- OWNER-RUN: paste into the Supabase SQL editor of the STAGING project (runs as the database owner).
--
-- What it does, for Auth users you have ALREADY created in the dashboard (Authentication > Users > Add user,
-- tick "Auto Confirm User"):
--   1. makes sure the hospital organisation, MAIN branch and a department exist,
--   2. gives each listed user a profile, membership, branch and role,
--   3. marks each one as an approved ("active") staff member so the portal lets them in,
--   4. creates the doctor record for the doctor,
--   5. turns the authenticator requirement OFF and the three-person publishing rule OFF for this hospital
--      (hms.security_policy), so QA can sign in with email + password. This is what the local preview does.
-- Every attestation and the policy change are written to hms.security_events.
--
-- Safe by default: refuses to run while a REPLACE_ value remains or the confirmation is not typed.
-- hospital_slug MUST equal HMS_ORGANIZATION_SLUG in the staging portal's environment variables.
BEGIN;
DO $$
DECLARE
 hospital_slug text := 'REPLACE_HOSPITAL_SLUG';
 hospital_name text := 'REPLACE_HOSPITAL_NAME';
 confirmation text := 'REPLACE_type_THIS_IS_STAGING_NOT_PRODUCTION';
 doctor_name text := 'Staging QA Doctor';
 doctor_specialty text := 'General Medicine';
 -- email, display name, role. A person can appear on several lines to hold several roles.
 -- Roles: super_admin, doctor, receptionist, billing, nurse, content_manager.
 -- Remove lines you do not need; every email must already exist in Authentication > Users.
 people text[][] := ARRAY[
  ['REPLACE_ADMIN_EMAIL','Staging Admin','super_admin'],
  ['REPLACE_DOCTOR_EMAIL','Staging QA Doctor','doctor'],
  ['REPLACE_RECEPTION_EMAIL','Staging Reception','receptionist'],
  ['REPLACE_RECEPTION_EMAIL','Staging Reception','billing'],
  ['REPLACE_NURSE_EMAIL','Staging Nurse','nurse'],
  ['REPLACE_CONTENT_EMAIL','Staging Content','content_manager']
 ];
 org uuid; branch uuid; dept uuid; u uuid; m uuid; doctor_id uuid; i int; n int := 0; seen uuid[] := '{}';
BEGIN
 IF confirmation IS DISTINCT FROM 'THIS_IS_STAGING_NOT_PRODUCTION' THEN
  RAISE EXCEPTION 'Type THIS_IS_STAGING_NOT_PRODUCTION in the confirmation value to confirm this is the staging project';
 END IF;
 IF hospital_slug LIKE 'REPLACE%' OR hospital_name LIKE 'REPLACE%' THEN RAISE EXCEPTION 'Replace the hospital slug and name first'; END IF;
 FOR i IN 1..array_length(people,1) LOOP
  IF people[i][1] LIKE 'REPLACE%' THEN RAISE EXCEPTION 'Replace or remove every REPLACE_ email (line %)',i; END IF;
 END LOOP;

 INSERT INTO hms.organizations(slug,name) VALUES(hospital_slug,hospital_name) ON CONFLICT(slug) DO UPDATE SET name=excluded.name RETURNING id INTO org;
 INSERT INTO hms.branches(organization_id,code,name) VALUES(org,'MAIN','Main branch') ON CONFLICT(organization_id,code) DO UPDATE SET name=excluded.name RETURNING id INTO branch;
 INSERT INTO hms.hospital_settings(organization_id,branch_id,booking_enabled,online_payment_enabled) VALUES(org,branch,false,false) ON CONFLICT DO NOTHING;
 INSERT INTO hms.departments(organization_id,name) VALUES(org,doctor_specialty) ON CONFLICT(organization_id,name) DO UPDATE SET name=excluded.name RETURNING id INTO dept;

 FOR i IN 1..array_length(people,1) LOOP
  SELECT id INTO u FROM auth.users WHERE lower(email)=lower(people[i][1]);
  IF u IS NULL THEN RAISE EXCEPTION 'No Auth user % : create it in Authentication > Users first',people[i][1]; END IF;
  INSERT INTO hms.profiles(user_id,display_name) VALUES(u,people[i][2]) ON CONFLICT(user_id) DO NOTHING;
  INSERT INTO hms.memberships(organization_id,user_id) VALUES(org,u) ON CONFLICT(organization_id,user_id) DO UPDATE SET active=true RETURNING id INTO m;
  INSERT INTO hms.membership_branches VALUES(org,m,branch) ON CONFLICT DO NOTHING;
  INSERT INTO hms.user_roles VALUES(org,m,branch,people[i][3]) ON CONFLICT DO NOTHING;
  IF people[i][3]='doctor' THEN
   INSERT INTO hms.doctors(organization_id,membership_id,department_id,public_slug,display_name,specialty,registration_number,fee_paise,published)
    VALUES(org,m,dept,'staging-qa-doctor',doctor_name,doctor_specialty,'STAGING-NOT-REAL',50000,false)
    ON CONFLICT(organization_id,membership_id) DO UPDATE SET display_name=excluded.display_name RETURNING id INTO doctor_id;
   INSERT INTO hms.doctor_branches(organization_id,doctor_id,branch_id) VALUES(org,doctor_id,branch) ON CONFLICT DO NOTHING;
  END IF;
  -- One onboarding row per person (not per role): approved without an authenticator because the policy below is off.
  IF NOT (u = ANY(seen)) THEN
   seen := seen || u;
   INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,source,verified_at,verification_method,verification_note,approved_at,confirmed_at)
    VALUES(org,branch,m,u,'active','owner_attestation',now(),'second_channel','staging QA fixture account',now(),now())
   ON CONFLICT(membership_id) DO UPDATE SET state='active',source='owner_attestation',verified_at=now(),verification_method='second_channel',
    verification_note='staging QA fixture account',approved_at=now(),confirmed_at=now(),code_hash=NULL,code_expires_at=NULL,code_failures=0,
    suspended_at=NULL,suspended_by=NULL,suspend_reason=NULL,updated_at=now();
   PERFORM hms_private.sec_event('onboarding.attested',NULL,u,org,branch,'success',NULL,jsonb_build_object('method','staging_fixture'));
   n := n + 1;
  END IF;
 END LOOP;

 INSERT INTO hms.security_policy(organization_id,mfa_required,separate_duties) VALUES(org,false,false)
  ON CONFLICT(organization_id) DO UPDATE SET mfa_required=false,separate_duties=false,updated_at=now();
 RAISE NOTICE 'Staging accounts ready: % people. Authenticator requirement is OFF for %.',n,hospital_slug;
END $$;
COMMIT;

-- Check afterwards (one row per person; state must be active):
--   select u.email, o.state, array_agg(r.role_key) roles
--   from hms.staff_onboarding o join auth.users u on u.id=o.user_id
--   join hms.user_roles r on r.membership_id=o.membership_id group by 1,2 order by 1;
--   select organization_id, mfa_required, separate_duties from hms.security_policy;
