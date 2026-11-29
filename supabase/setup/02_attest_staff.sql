-- OWNER-RUN ONLY. Run as the database owner (psql / SQL editor). There is no API, role or grant that can run this.
-- Purpose (migration 019, defect D-11): since migration 019 a staff account has NO access until its onboarding is
-- approved. This script records that approval for the first administrators and for staff who existed before 019
-- (the fail-closed transition). It pins each person's CURRENT verified authenticator(s); any authenticator added or
-- replaced later fails closed until the person is re-onboarded through the portal.
--
-- BEFORE RUNNING, for EACH person listed: meet them (or use a second verified channel), see them open their
-- authenticator app, and confirm the device in this script's printed factor list is theirs. A factor that someone
-- else enrolled using only a stolen password would be pinned just the same: this step is only as strong as that check.
-- Use the typed confirmation below to say you did. Every attestation is recorded in hms.security_events.
-- Do NOT list a person whose membership is inactive; the script stops and tells you.
-- After the first two administrators exist, onboard everyone else through the portal (two-person process).
-- Edit the values first. Safe by default: refuses to run while placeholders remain.
BEGIN;
DO $$
DECLARE
 hospital_slug text := 'REPLACE_HOSPITAL_SLUG';
 verification_method text := 'REPLACE_in_person_or_second_channel';
 verification_note text := 'REPLACE_short_note_without_ID_numbers';
 confirmation text := 'REPLACE_type_CONFIRMED_IN_PERSON_after_checking_each_person';
 staff_emails text[] := ARRAY['REPLACE_EMAIL_1'];
 e text; factor_list text;
BEGIN
 IF hospital_slug LIKE 'REPLACE%' OR verification_method LIKE 'REPLACE%' OR verification_note LIKE 'REPLACE%' OR confirmation LIKE 'REPLACE%' OR EXISTS(SELECT 1 FROM unnest(staff_emails) x WHERE x LIKE 'REPLACE%') THEN
  RAISE EXCEPTION 'Replace all setup placeholders first';
 END IF;
 FOREACH e IN ARRAY staff_emails LOOP
  SELECT string_agg(coalesce(f.friendly_name,'(unnamed)')||' enrolled '||f.created_at::date::text,'; ' ORDER BY f.created_at) INTO factor_list
   FROM auth.mfa_factors f JOIN auth.users u ON u.id=f.user_id WHERE lower(u.email)=lower(e) AND f.status='verified';
  RAISE NOTICE 'ATTESTING % ; factors that will be pinned: %',e,coalesce(factor_list,'NONE (this will fail)');
  PERFORM hms_private.attest_staff(hospital_slug,e,verification_method,verification_note,confirmation);
 END LOOP;
END $$;
COMMIT;
