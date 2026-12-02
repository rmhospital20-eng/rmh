BEGIN;
-- New booking references carry no global booking sequence. Historical references and lookups are unchanged.
CREATE OR REPLACE FUNCTION hms_private.assign_short_booking() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NEW.reference ~ '^APT-[A-F0-9]{32}$' THEN
  LOOP
   NEW.reference:='BK-'||upper(encode(extensions.gen_random_bytes(6),'hex'));
   PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text||':'||NEW.reference,812));
   EXIT WHEN NOT EXISTS(SELECT 1 FROM hms.appointments WHERE organization_id=NEW.organization_id AND reference=NEW.reference);
  END LOOP;
 END IF;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION hms_private.assign_short_booking() FROM PUBLIC,anon,authenticated;
COMMIT;
