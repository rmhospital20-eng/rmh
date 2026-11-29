BEGIN;
-- Public editorial changes never grant clinical access; letters use the existing care gate.
CREATE TABLE hms.clinical_letters (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL,
 appointment_id uuid NOT NULL REFERENCES hms.appointments(id), patient_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('referral','consultation_summary')),
 title text NOT NULL CHECK(length(title) BETWEEN 3 AND 160), recipient text CHECK(length(recipient)<=200), body text NOT NULL CHECK(length(body) BETWEEN 10 AND 12000),
 doctor_name text NOT NULL, registration text, issued_by uuid NOT NULL REFERENCES auth.users(id), issued_at timestamptz NOT NULL DEFAULT now(), release_to_patient boolean NOT NULL DEFAULT false,
 FOREIGN KEY(organization_id,patient_id) REFERENCES hms.patients(organization_id,id), FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
ALTER TABLE hms.clinical_letters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.clinical_letters FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER clinical_letters_immutable BEFORE UPDATE OR DELETE ON hms.clinical_letters FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only();
CREATE TRIGGER clinical_letters_no_truncate BEFORE TRUNCATE ON hms.clinical_letters FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();
CREATE FUNCTION public.hms_product_letter_issue(p_appointment uuid,p_kind text,p_title text,p_recipient text,p_body text,p_release boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments; did uuid; lid uuid;
BEGIN
 a:=hms_private.v3_clinical_access(p_appointment,true);
 IF NOT hms_private.staff_permission(a.organization_id,a.branch_id,'clinical.assigned.write') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF a.status NOT IN ('in_consultation','completed') OR p_kind NOT IN ('referral','consultation_summary') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF (SELECT count(*) FROM hms.clinical_letters WHERE appointment_id=a.id)>30 THEN RAISE EXCEPTION 'REQUEST_LIMIT'; END IF;
 INSERT INTO hms.clinical_letters(organization_id,branch_id,appointment_id,patient_id,kind,title,recipient,body,doctor_name,registration,issued_by,release_to_patient)
 SELECT a.organization_id,a.branch_id,a.id,a.patient_id,p_kind,trim(p_title),nullif(trim(p_recipient),''),trim(p_body),d.display_name,d.registration_number,auth.uid(),p_release FROM hms.doctors d WHERE d.id=a.doctor_id RETURNING id INTO lid;
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'clinical.letter.issue','clinical_letter',lid);RETURN lid;
END; $$;
CREATE FUNCTION public.hms_product_letters(p_appointment uuid,p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments; org uuid; pid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF p_appointment IS NOT NULL THEN a:=hms_private.v3_clinical_access(p_appointment,false);org:=a.organization_id;pid:=a.patient_id;
 ELSE SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;IF pid IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."issuedAt" DESC),'[]') FROM (
  SELECT l.id,l.kind,l.title,l.recipient,l.body,l.doctor_name AS doctor,l.registration,l.issued_at AS "issuedAt",l.release_to_patient AS released,p.full_name AS patient,p.mrn,ap.reference,
   coalesce(w.published->>'name',o.name) AS hospital,w.published->>'address' AS address,w.published->>'phone' AS phone
  FROM hms.clinical_letters l JOIN hms.patients p ON p.id=l.patient_id JOIN hms.appointments ap ON ap.id=l.appointment_id JOIN hms.organizations o ON o.id=l.organization_id LEFT JOIN hms.website_settings w ON w.organization_id=l.organization_id AND w.branch_id=l.branch_id
  WHERE l.organization_id=org AND l.patient_id=pid AND (CASE WHEN p_appointment IS NOT NULL THEN l.appointment_id=p_appointment ELSE l.release_to_patient END) ORDER BY l.issued_at DESC LIMIT 100) x);
END; $$;
CREATE FUNCTION public.hms_product_my_identity(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND phone_confirmed_at IS NOT NULL) THEN RAISE EXCEPTION 'PHONE_VERIFICATION_REQUIRED'; END IF;
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 RETURN (SELECT jsonb_build_object('name',p.full_name,'mrn',p.mrn,'birthDate',p.birth_date,'dobBasis',p.dob_basis,'sex',p.gender) FROM hms.patients p WHERE p.organization_id=org AND p.id=pid);
END; $$;
CREATE FUNCTION public.hms_product_my_email(p_slug text,p_email text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 IF pid IS NULL OR length(coalesce(p_email,''))>254 OR p_email !~ '^[^ @]+@[^ @]+\.[^ @]+$' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.patient_contacts WHERE patient_id=pid AND kind='email' AND contact_value=p_email) THEN
  INSERT INTO hms.patient_contacts(organization_id,patient_id,kind,contact_value) VALUES(org,pid,'email',p_email);
 END IF;
END; $$;
-- Prevent concurrent publication/booking from accepting a stale policy snapshot.
CREATE FUNCTION hms_private.policy_publish_lock() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.status='published' AND OLD.status<>'published' THEN PERFORM pg_advisory_xact_lock(hashtextextended(NEW.organization_id::text,734)); END IF;RETURN NEW;
END; $$;
CREATE TRIGGER policy_publish_lock BEFORE UPDATE ON hms.policy_versions FOR EACH ROW EXECUTE FUNCTION hms_private.policy_publish_lock();
-- Existing settings endpoints cannot publish an unverified profile or enable online providers alone.
CREATE OR REPLACE FUNCTION public.hms_admin_doctor(p_org uuid,p_branch uuid,p_doctor uuid,p_fee bigint,p_published boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') OR NOT EXISTS(SELECT 1 FROM hms.doctor_branches WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor AND active) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_fee NOT BETWEEN 0 AND 10000000 OR (p_published AND NOT EXISTS(SELECT 1 FROM hms.doctors WHERE id=p_doctor AND profile_verified)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.doctors SET fee_paise=p_fee,published=p_published WHERE organization_id=p_org AND id=p_doctor AND active;
 PERFORM hms_private.v3_audit(p_org,p_branch,'doctor.public_settings.update','doctor',p_doctor);
END; $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_product_letter_issue(uuid,text,text,text,text,boolean),public.hms_product_letters(uuid,text),public.hms_product_my_identity(text),public.hms_product_my_email(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_product_letter_issue(uuid,text,text,text,text,boolean),public.hms_product_letters(uuid,text),public.hms_product_my_identity(text),public.hms_product_my_email(text,text) TO authenticated;
COMMIT;
