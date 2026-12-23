-- STAGING ONLY. Never run this against production.
-- OWNER-RUN: paste into the Supabase SQL editor of the STAGING project (runs as the database owner).
--
-- Adds two synthetic doctors so the booking page has someone to book:
--   Dr. Vikas     General Medicine   Mon-Sat 09:00-13:00   Rs 500
--   Dr. Ambedkar  Paediatrics        Mon-Sat 14:00-18:00   Rs 500
-- For each doctor it creates a profile, a doctor-role membership, the verified and published doctor record, a weekly
-- schedule and the next 31 days of 30-minute slots. Safe to run again: nothing is duplicated.
--
-- The doctors get an Auth user each (email below) with NO password, so nobody can sign in as them. If you want to sign in
-- as a doctor, create that email yourself in Authentication > Users first (the script reuses it), then give it
-- a password and attest it with 03_staging_qa_accounts.sql.
--
-- Safety: it refuses to run unless the staging QA admin account (admin1@qa.example.test, made for 03_staging_qa_accounts.sql)
-- exists in this project. Production never has it, so production stops here instead of getting fake, verified doctors.
-- hospital_slug must be the hospital the STAGING PORTAL serves (HMS_ORGANIZATION_SLUG on hms-portal-stg).
BEGIN;
DO $$
DECLARE
 hospital_slug text := 'rm-hospital';
 -- email, display name, public slug, specialty, shift start, shift end
 docs text[][] := ARRAY[
  ['doctor.vikas@qa.example.test','Dr. Vikas','dr-vikas','General Medicine','09:00','13:00'],
  ['doctor.ambedkar@qa.example.test','Dr. Ambedkar','dr-ambedkar','Paediatrics','14:00','18:00']
 ];
 org uuid; branch uuid; tz text; dept uuid; u uuid; m uuid; doc uuid; i int; made int;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE lower(email)='admin1@qa.example.test') THEN
  RAISE EXCEPTION 'The staging QA accounts are not in this project, so this does not look like staging. Nothing was changed.';
 END IF;
 SELECT id INTO org FROM hms.organizations WHERE slug=hospital_slug;
 IF org IS NULL THEN RAISE EXCEPTION 'Organisation % not found. Nothing was changed.',hospital_slug; END IF;
 SELECT id,timezone INTO branch,tz FROM hms.branches WHERE organization_id=org AND code='MAIN';
 IF branch IS NULL THEN RAISE EXCEPTION 'The MAIN branch of % does not exist. Run 03_staging_qa_accounts.sql first.',hospital_slug; END IF;

 FOR i IN 1..array_length(docs,1) LOOP
  INSERT INTO hms.departments(organization_id,name) VALUES(org,docs[i][4]) ON CONFLICT(organization_id,name) DO UPDATE SET name=excluded.name RETURNING id INTO dept;

  SELECT id INTO u FROM auth.users WHERE lower(email)=lower(docs[i][1]);
  IF u IS NULL THEN
   u := gen_random_uuid();
   INSERT INTO auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change_token_new,email_change)
   VALUES('00000000-0000-0000-0000-000000000000',u,'authenticated','authenticated',docs[i][1],'',now(),'{"provider":"email","providers":["email"]}','{}',now(),now(),'','','','');
  END IF;
  INSERT INTO hms.profiles(user_id,display_name) VALUES(u,docs[i][2]) ON CONFLICT(user_id) DO NOTHING;
  INSERT INTO hms.memberships(organization_id,user_id) VALUES(org,u) ON CONFLICT(organization_id,user_id) DO UPDATE SET active=true RETURNING id INTO m;
  INSERT INTO hms.membership_branches VALUES(org,m,branch) ON CONFLICT DO NOTHING;
  INSERT INTO hms.user_roles VALUES(org,m,branch,'doctor') ON CONFLICT DO NOTHING;

  INSERT INTO hms.doctors(organization_id,membership_id,department_id,public_slug,display_name,specialty,registration_number,fee_paise,published,profile_verified,bio,languages)
   VALUES(org,m,dept,docs[i][3],docs[i][2],docs[i][4],'STAGING-NOT-REAL',50000,true,true,'Staging test profile. Not a real clinician.','English, Hindi')
   ON CONFLICT(organization_id,membership_id) DO UPDATE SET display_name=excluded.display_name,specialty=excluded.specialty,department_id=excluded.department_id,
    published=true,profile_verified=true,active=true
   RETURNING id INTO doc;
  INSERT INTO hms.doctor_branches(organization_id,doctor_id,branch_id) VALUES(org,doc,branch) ON CONFLICT(organization_id,doctor_id,branch_id) DO UPDATE SET active=true;

  INSERT INTO hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
   SELECT org,doc,branch,d,docs[i][5]::time,docs[i][6]::time,30 FROM generate_series(1,6) d
   WHERE NOT EXISTS(SELECT 1 FROM hms.doctor_schedules s WHERE s.organization_id=org AND s.doctor_id=doc AND s.branch_id=branch AND s.weekday=d AND s.active);
 END LOOP;

 made := hms_private.generate_slots(org,branch,(now() AT TIME ZONE tz)::date,31);
 RAISE NOTICE 'Doctors ready: %. New slots created: %.',array_length(docs,1),made;
END $$;
COMMIT;

-- Check afterwards (two rows; slots is about 6 days a week x 8 half-hours over the next 31 days):
--   select d.display_name, d.specialty, d.published, d.profile_verified,
--          (select count(*) from hms.appointment_slots s where s.doctor_id=d.id and s.starts_at>now()) slots
--   from hms.doctors d join hms.organizations o on o.id=d.organization_id and o.slug='rm-hospital'
--   where d.public_slug in ('dr-vikas','dr-ambedkar');
-- The booking page also needs booking switched on (Admin > Settings) and the three policies published.
