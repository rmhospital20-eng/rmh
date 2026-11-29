-- OWNER-RUN ONLY. Run as the database owner (psql / SQL editor). There is no API, role or grant that can run this.
-- Purpose (migration 020, Phase 1B.1): incident response for a SUSPECTED-COMPROMISED staff account, including the
-- case the portal refuses on purpose - removing the last remaining administrator. It only REMOVES access:
--   * the membership is deactivated and the onboarding record is set to 'suspended'
--   * every session of the account is deleted (refresh tokens go with them)
--   * a security event 'staff.incident_suspended' is recorded
-- It does NOT ban the Auth account (do that in the Auth dashboard if the whole identity must be disabled, after
-- checking the person is not also a patient or staff elsewhere) and it is NOT a way to grant access.
-- Restoring access is deliberate and separate: re-onboard through the portal (two administrators), or re-activate the
-- membership as the owner and run 02_attest_staff.sql after confirming the person and their device in person.
-- A JWT already issued stays valid at other services until it expires (see Phase 1A report 5); the database refuses it
-- on the next call because the session and membership are gone.
-- Edit the values first. Safe by default: refuses to run while placeholders remain.
BEGIN;
DO $$
DECLARE
 hospital_slug text := 'REPLACE_HOSPITAL_SLUG';
 person_email text := 'REPLACE_EMAIL';
 reason text := 'REPLACE_short_reason_without_personal_details';
 confirmation text := 'REPLACE_type_INCIDENT_CONFIRMED_BY_OWNER';
BEGIN
 IF hospital_slug LIKE 'REPLACE%' OR person_email LIKE 'REPLACE%' OR reason LIKE 'REPLACE%' OR confirmation LIKE 'REPLACE%' THEN
  RAISE EXCEPTION 'Replace all setup placeholders first';
 END IF;
 PERFORM hms_private.incident_suspend_staff(hospital_slug,person_email,reason,confirmation);
 RAISE NOTICE 'Suspended %. Sessions removed. Restore access only through re-onboarding or 02_attest_staff.sql.',person_email;
END $$;
COMMIT;
