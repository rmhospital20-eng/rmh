BEGIN;
-- Explicitly scoped family booking authority. This is never an ownership link or medical-record grant.
CREATE TABLE hms.family_booking_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, patient_id uuid NOT NULL,
 representative_user_id uuid NOT NULL REFERENCES auth.users(id), relationship text NOT NULL CHECK(length(relationship) BETWEEN 3 AND 80),
 evidence_reference text NOT NULL CHECK(length(evidence_reference) BETWEEN 5 AND 200), verified_by uuid NOT NULL REFERENCES auth.users(id), verified_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, revoked_at timestamptz, revoked_by uuid REFERENCES auth.users(id),
 FOREIGN KEY(organization_id,patient_id) REFERENCES hms.patients(organization_id,id), FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
ALTER TABLE hms.family_booking_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.family_booking_grants FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER family_grants_keep BEFORE DELETE ON hms.family_booking_grants FOR EACH ROW EXECUTE FUNCTION hms_private.guard_keep_rows();
ALTER TABLE hms.appointments ADD COLUMN family_booking_grant_id uuid REFERENCES hms.family_booking_grants(id);
CREATE FUNCTION public.hms_product_family_grants(p_slug text,p_branch text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND phone_confirmed_at IS NOT NULL AND nullif(phone,'') IS NOT NULL) THEN RAISE EXCEPTION 'PHONE_VERIFICATION_REQUIRED'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',p.full_name,'mrn',p.mrn,'birthDate',p.birth_date,'sex',p.gender,'relationship',g.relationship,'expiresAt',g.expires_at)),'[]') FROM hms.family_booking_grants g JOIN hms.organizations o ON o.id=g.organization_id AND o.active JOIN hms.branches b ON b.id=g.branch_id AND b.active JOIN hms.patients p ON p.id=g.patient_id WHERE o.slug=p_slug AND b.code=p_branch AND g.representative_user_id=auth.uid() AND g.revoked_at IS NULL AND g.expires_at>now());
END; $$;
CREATE FUNCTION public.hms_product_family_manage(p_org uuid,p_branch uuid,p_action text,p_id uuid DEFAULT NULL,p_mrn text DEFAULT NULL,p_user uuid DEFAULT NULL,p_relationship text DEFAULT NULL,p_reference text DEFAULT NULL,p_days integer DEFAULT 30) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'records.custodian') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_action='issue' THEN
  IF p_days NOT BETWEEN 1 AND 365 OR p_days IS NULL OR p_user=auth.uid() OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_user AND phone_confirmed_at IS NOT NULL AND nullif(phone,'') IS NOT NULL) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  SELECT p.id INTO pid FROM hms.patients p JOIN hms.patient_branches b ON b.patient_id=p.id AND b.branch_id=p_branch WHERE p.organization_id=p_org AND p.mrn=p_mrn;
  IF pid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  INSERT INTO hms.family_booking_grants(organization_id,branch_id,patient_id,representative_user_id,relationship,evidence_reference,verified_by,expires_at) VALUES(p_org,p_branch,pid,p_user,p_relationship,p_reference,auth.uid(),now()+make_interval(days=>p_days));
 ELSIF p_action='revoke' THEN
  UPDATE hms.family_booking_grants SET revoked_at=now(),revoked_by=auth.uid() WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch AND revoked_at IS NULL;
 ELSIF p_action<>'read' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_action<>'read' THEN PERFORM hms_private.v3_audit(p_org,p_branch,'family.booking.'||p_action,'branch',p_branch); END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'mrn',p.mrn,'userId',g.representative_user_id,'relationship',g.relationship,'expiresAt',g.expires_at,'revokedAt',g.revoked_at) ORDER BY g.verified_at DESC),'[]') FROM hms.family_booking_grants g JOIN hms.patients p ON p.id=g.patient_id WHERE g.organization_id=p_org AND g.branch_id=p_branch);
END; $$;
-- Move the already validated self path behind a private wrapper; only the unified RPC is callable by patients.
ALTER FUNCTION public.hms_product_book(text,text,jsonb) RENAME TO hms_product_book_self_internal;
REVOKE ALL ON FUNCTION public.hms_product_book_self_internal(text,text,jsonb) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.hms_product_book(p_slug text,p_branch text,p_input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.family_booking_grants; pr hms.policy_versions; te hms.policy_versions; re hms.policy_versions; pol integer; aid uuid; existing uuid; patient_name text;
BEGIN
 IF nullif(p_input->>'familyGrantId','') IS NULL THEN
  IF p_input->>'dobBasis'='exact' AND (p_input->>'birthDate')::date>(current_date-interval '18 years')::date THEN RAISE EXCEPTION 'GUARDIAN_REQUIRED'; END IF;
  RETURN public.hms_product_book_self_internal(p_slug,p_branch,p_input);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=auth.uid() AND phone_confirmed_at IS NOT NULL AND nullif(phone,'') IS NOT NULL) OR coalesce((p_input->>'adult')::boolean,false)=false THEN RAISE EXCEPTION 'PHONE_VERIFICATION_REQUIRED'; END IF;
 SELECT g0.* INTO g FROM hms.family_booking_grants g0 JOIN hms.organizations o ON o.id=g0.organization_id AND o.slug=p_slug AND o.active JOIN hms.branches b ON b.id=g0.branch_id AND b.code=p_branch AND b.active WHERE g0.id=(p_input->>'familyGrantId')::uuid AND g0.representative_user_id=auth.uid() AND g0.revoked_at IS NULL AND g0.expires_at>now() FOR SHARE OF g0;
 IF g.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(g.organization_id::text,734));
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 SELECT id INTO existing FROM hms.appointments WHERE organization_id=g.organization_id AND booking_user_id=auth.uid() AND request_id=(p_input->>'requestId')::uuid AND family_booking_grant_id=g.id;
 IF existing IS NOT NULL THEN RETURN hms_private.booking_view(existing)||jsonb_build_object('delegated',true); END IF;
 IF (SELECT count(*) FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id WHERE a.booking_user_id=auth.uid() AND s.starts_at>now() AND (a.status='confirmed' OR (a.status='held' AND a.hold_expires_at>now())))>=5 THEN RAISE EXCEPTION 'BOOKING_LIMIT'; END IF;
 pr:=hms_private.policy_current(g.organization_id,'privacy');te:=hms_private.policy_current(g.organization_id,'terms');re:=hms_private.policy_current(g.organization_id,'refund');
 IF pr.id IS NULL OR te.id IS NULL OR re.id IS NULL OR pr.id::text IS DISTINCT FROM p_input->>'privacyId' OR te.id::text IS DISTINCT FROM p_input->>'termsId' OR re.id::text IS DISTINCT FROM p_input->>'refundId' OR coalesce((p_input->>'privacyAccepted')::boolean,false)=false OR coalesce((p_input->>'termsAccepted')::boolean,false)=false THEN RAISE EXCEPTION 'NOTICE_CHANGED'; END IF;
 PERFORM 1 FROM hms.appointment_slots s JOIN hms.doctors d ON d.id=s.doctor_id AND d.active AND d.published AND d.profile_verified WHERE s.id=(p_input->>'slotId')::uuid AND s.organization_id=g.organization_id AND s.branch_id=g.branch_id FOR UPDATE OF s;
 IF NOT FOUND THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 SELECT cancel_policy_version INTO pol FROM hms.hospital_settings WHERE organization_id=g.organization_id AND branch_id=g.branch_id FOR SHARE;
 IF pol IS DISTINCT FROM (p_input->>'policyVersion')::integer THEN RAISE EXCEPTION 'POLICY_CHANGED'; END IF;
 -- The existing booking helper owns fee, capacity, schedule, hold, invoice and audit rules.
 aid:=hms_private.create_appointment((p_input->>'slotId')::uuid,g.patient_id,auth.uid(),(p_input->>'requestId')::uuid,p_input->>'payment','online',pr.version,(p_input->>'expectedFeePaise')::bigint);
 UPDATE hms.appointments SET family_booking_grant_id=g.id WHERE id=aid;
 INSERT INTO hms.booking_acknowledgements(appointment_id,user_id,privacy_policy,terms_policy,refund_policy,cancellation_version,language) VALUES(aid,auth.uid(),pr.id,te.id,re.id,pol,coalesce(p_input->>'language','en'));
 RETURN hms_private.booking_view(aid)||jsonb_build_object('delegated',true);
END; $$;
CREATE OR REPLACE FUNCTION public.hms_my_bookings(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(v ORDER BY created_at DESC),'[]') FROM (SELECT hms_private.booking_view(a.id)||jsonb_build_object('delegated',a.family_booking_grant_id IS NOT NULL) v,a.created_at FROM hms.appointments a JOIN hms.organizations o ON o.id=a.organization_id AND o.slug=p_slug AND o.active WHERE a.booking_user_id=auth.uid() AND a.source='online' AND (a.family_booking_grant_id IS NULL OR EXISTS(SELECT 1 FROM hms.family_booking_grants g WHERE g.id=a.family_booking_grant_id AND g.representative_user_id=auth.uid() AND g.revoked_at IS NULL AND g.expires_at>now())) ORDER BY a.created_at DESC LIMIT 50) q;
$$;
CREATE OR REPLACE FUNCTION hms_private.v4_owner(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM hms.appointments a JOIN auth.users u ON u.id=a.booking_user_id AND u.id=auth.uid() AND u.phone_confirmed_at IS NOT NULL AND nullif(u.phone,'') IS NOT NULL JOIN hms.organizations o ON o.id=a.organization_id AND o.active WHERE a.id=p_id AND a.source='online' AND (EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.organization_id=a.organization_id AND po.patient_id=a.patient_id AND po.user_id=auth.uid()) OR EXISTS(SELECT 1 FROM hms.family_booking_grants g WHERE g.id=a.family_booking_grant_id AND g.patient_id=a.patient_id AND g.representative_user_id=auth.uid() AND g.revoked_at IS NULL AND g.expires_at>now())));
$$;
-- The old one-step notice publisher cannot bypass the new independent review/publication workflow.
REVOKE EXECUTE ON FUNCTION public.hms_v6_notice_publish(uuid,uuid,text,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_product_family_grants(text,text),public.hms_product_family_manage(uuid,uuid,text,uuid,text,uuid,text,text,integer),public.hms_product_book(text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_product_family_grants(text,text),public.hms_product_family_manage(uuid,uuid,text,uuid,text,uuid,text,text,integer),public.hms_product_book(text,text,jsonb) TO authenticated;
COMMIT;
