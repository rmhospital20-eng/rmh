BEGIN;
ALTER TABLE hms.doctors ADD COLUMN qualifications text, ADD COLUMN languages text, ADD COLUMN clinical_interests text,
 ADD COLUMN experience text, ADD COLUMN profile_verified boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.hms_product_doctors(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN jsonb_build_object('doctors',(SELECT coalesce(jsonb_agg(to_jsonb(d)||jsonb_build_object('branchActive',db.active) ORDER BY d.display_name,d.id),'[]') FROM hms.doctors d JOIN hms.doctor_branches db ON db.organization_id=d.organization_id AND db.doctor_id=d.id AND db.branch_id=p_branch WHERE d.organization_id=p_org),
 'departments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name),'[]') FROM hms.departments WHERE organization_id=p_org AND active),
 'memberships',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',pr.display_name)),'[]') FROM hms.memberships m JOIN hms.profiles pr ON pr.user_id=m.user_id JOIN hms.membership_branches mb ON mb.membership_id=m.id AND mb.branch_id=p_branch WHERE m.organization_id=p_org AND (EXISTS(SELECT 1 FROM hms.user_roles r WHERE r.membership_id=m.id AND r.branch_id=p_branch AND r.role_key='doctor') OR EXISTS(SELECT 1 FROM hms.staff_onboarding s WHERE s.membership_id=m.id AND s.planned_role='doctor'))));
END; $$;
CREATE FUNCTION public.hms_product_doctor_save(p_org uuid,p_branch uuid,p_id uuid,p_data jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE did uuid; mid uuid; dep uuid; verified boolean; pub boolean;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 mid:=(p_data->>'membershipId')::uuid; dep:=nullif(p_data->>'departmentId','')::uuid; verified:=coalesce((p_data->>'verified')::boolean,false); pub:=coalesce((p_data->>'published')::boolean,false);
 IF length(trim(coalesce(p_data->>'name',''))) NOT BETWEEN 2 AND 100 OR coalesce(p_data->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(p_data->>'slug')>80 OR length(trim(coalesce(p_data->>'specialty','')))<2 OR (p_data->>'feePaise')::bigint NOT BETWEEN 0 AND 10000000 OR pg_column_size(p_data)>10000 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.memberships m JOIN hms.membership_branches b ON b.membership_id=m.id AND b.branch_id=p_branch WHERE m.organization_id=p_org AND m.id=mid AND (EXISTS(SELECT 1 FROM hms.user_roles r WHERE r.membership_id=m.id AND r.branch_id=p_branch AND r.role_key='doctor') OR EXISTS(SELECT 1 FROM hms.staff_onboarding s WHERE s.membership_id=m.id AND s.planned_role='doctor'))) THEN RAISE EXCEPTION 'DOCTOR_PROFILE_REQUIRED'; END IF;
 IF pub AND (NOT verified OR NOT EXISTS(SELECT 1 FROM hms.memberships m JOIN hms.user_roles r ON r.membership_id=m.id AND r.branch_id=p_branch AND r.role_key='doctor' WHERE m.id=mid AND m.organization_id=p_org AND m.active)) THEN RAISE EXCEPTION 'ONBOARDING_REQUIRED'; END IF;
 IF p_id IS NULL THEN
  INSERT INTO hms.doctors(organization_id,membership_id,department_id,public_slug,display_name,specialty,fee_paise) VALUES(p_org,mid,dep,p_data->>'slug',trim(p_data->>'name'),trim(p_data->>'specialty'),(p_data->>'feePaise')::bigint) RETURNING id INTO did;
  INSERT INTO hms.doctor_branches(organization_id,doctor_id,branch_id) VALUES(p_org,did,p_branch);
 ELSE
  SELECT d.id INTO did FROM hms.doctors d JOIN hms.doctor_branches b ON b.doctor_id=d.id AND b.branch_id=p_branch WHERE d.id=p_id AND d.organization_id=p_org AND d.membership_id=mid FOR UPDATE OF d;
  IF did IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 END IF;
 UPDATE hms.doctors SET department_id=dep,public_slug=p_data->>'slug',display_name=trim(p_data->>'name'),specialty=trim(p_data->>'specialty'),fee_paise=(p_data->>'feePaise')::bigint,bio=left(p_data->>'bio',4000),registration_number=left(p_data->>'registration',120),qualifications=left(p_data->>'qualifications',500),languages=left(p_data->>'languages',200),clinical_interests=left(p_data->>'interests',2000),experience=left(p_data->>'experience',200),profile_verified=verified,published=pub,active=coalesce((p_data->>'active')::boolean,true) WHERE id=did;
 PERFORM hms_private.v3_audit(p_org,p_branch,'doctor.profile.save','doctor',did); RETURN did;
END; $$;
CREATE OR REPLACE FUNCTION public.hms_catalog(p_slug text,p_branch text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('branchId',b.id,'timezone',b.timezone,'bookingEnabled',hs.booking_enabled AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['privacy','terms','refund']) k WHERE (hms_private.policy_current(o.id,k)).id IS NULL),'onlineEnabled',hs.online_payment_enabled,'doctors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'slug',d.public_slug,'name',d.display_name,'specialty',d.specialty,'departmentId',d.department_id,'feePaise',d.fee_paise,'bio',d.bio,'registrationNumber',d.registration_number,'qualifications',d.qualifications,'languages',d.languages,'interests',d.clinical_interests,'experience',d.experience,'schedule',(SELECT coalesce(jsonb_agg(jsonb_build_object('weekday',s.weekday,'start',s.start_local,'end',s.end_local) ORDER BY s.weekday,s.start_local),'[]') FROM hms.doctor_schedules s WHERE s.doctor_id=d.id AND s.branch_id=b.id AND s.active)) ORDER BY d.display_name,d.id) FROM hms.doctors d JOIN hms.doctor_branches db ON db.organization_id=d.organization_id AND db.doctor_id=d.id AND db.branch_id=b.id AND db.active WHERE d.organization_id=o.id AND d.active AND d.published AND d.profile_verified),'[]'))
 FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.active JOIN hms.hospital_settings hs ON hs.organization_id=o.id AND hs.branch_id=b.id WHERE o.slug=p_slug AND o.active AND b.code=p_branch;
$$;
CREATE FUNCTION public.hms_product_dates(p_slug text,p_branch text,p_doctor uuid,p_from date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text; start_day date; result jsonb:='[]'; day date;
BEGIN
 SELECT b.timezone INTO tz FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.active WHERE o.slug=p_slug AND b.code=p_branch AND o.active;
 IF tz IS NULL THEN RETURN '[]'; END IF;
 start_day:=greatest(p_from,(now() AT TIME ZONE tz)::date);
 FOR day IN SELECT generate_series(start_day::timestamp,least(start_day+30,(now() AT TIME ZONE tz)::date+30)::timestamp,interval '1 day')::date LOOP
  IF jsonb_array_length(public.hms_available_slots(p_slug,p_branch,p_doctor,day))>0 THEN result:=result||to_jsonb(day); END IF;
 END LOOP;
 RETURN result;
END; $$;

CREATE TABLE hms.booking_acknowledgements (
 appointment_id uuid PRIMARY KEY REFERENCES hms.appointments(id), user_id uuid NOT NULL REFERENCES auth.users(id),
 privacy_policy uuid NOT NULL REFERENCES hms.policy_versions(id), terms_policy uuid NOT NULL REFERENCES hms.policy_versions(id), refund_policy uuid NOT NULL REFERENCES hms.policy_versions(id),
 cancellation_version integer NOT NULL, language text NOT NULL CHECK(language IN ('en','hi')), accepted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hms.booking_acknowledgements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.booking_acknowledgements FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER booking_ack_immutable BEFORE UPDATE OR DELETE ON hms.booking_acknowledgements FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only();
CREATE TRIGGER booking_ack_no_truncate BEFORE TRUNCATE ON hms.booking_acknowledgements FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();
CREATE FUNCTION public.hms_product_book(p_slug text,p_branch text,p_input jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pr hms.policy_versions; te hms.policy_versions; re hms.policy_versions; r jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 SELECT id INTO org FROM hms.organizations WHERE slug=p_slug AND active;
 -- Serialize booking acknowledgement against concurrent policy publication for this organization.
 PERFORM pg_advisory_xact_lock(hashtextextended(org::text,734));
 pr:=hms_private.policy_current(org,'privacy'); te:=hms_private.policy_current(org,'terms'); re:=hms_private.policy_current(org,'refund');
 IF pr.id IS NULL OR te.id IS NULL OR re.id IS NULL OR pr.id::text IS DISTINCT FROM p_input->>'privacyId' OR te.id::text IS DISTINCT FROM p_input->>'termsId' OR re.id::text IS DISTINCT FROM p_input->>'refundId' OR coalesce((p_input->>'privacyAccepted')::boolean,false)=false OR coalesce((p_input->>'termsAccepted')::boolean,false)=false THEN RAISE EXCEPTION 'NOTICE_CHANGED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.doctors d JOIN hms.appointment_slots s ON s.doctor_id=d.id WHERE s.id=(p_input->>'slotId')::uuid AND d.profile_verified AND d.active AND d.published) THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 r:=public.hms_v5_book_self(p_slug,p_branch,(p_input->>'slotId')::uuid,p_input->>'name',p_input->>'payment',(p_input->>'requestId')::uuid,pr.version,(p_input->>'adult')::boolean,(p_input->>'expectedFeePaise')::bigint,(p_input->>'policyVersion')::integer,nullif(p_input->>'birthDate','')::date,p_input->>'dobBasis',nullif(p_input->>'ageYears','')::integer,p_input->>'sex');
 INSERT INTO hms.booking_acknowledgements(appointment_id,user_id,privacy_policy,terms_policy,refund_policy,cancellation_version,language) VALUES((r->>'id')::uuid,auth.uid(),pr.id,te.id,re.id,(p_input->>'policyVersion')::integer,coalesce(p_input->>'language','en')) ON CONFLICT(appointment_id) DO NOTHING;
 RETURN r;
END; $$;
REVOKE EXECUTE ON FUNCTION public.hms_v5_book_self(text,text,uuid,text,text,uuid,text,boolean,bigint,integer,date,text,integer,text) FROM PUBLIC,anon,authenticated;

-- A display gets its own revocable secret, with no staff session or access to private routes.
CREATE TABLE hms.display_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, label text NOT NULL CHECK(length(label) BETWEEN 2 AND 80),
 secret_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, revoked_at timestamptz, created_by uuid NOT NULL REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
ALTER TABLE hms.display_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.display_credentials FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.hms_product_display_manage(p_org uuid,p_branch uuid,p_action text,p_id uuid DEFAULT NULL,p_secret text DEFAULT NULL,p_label text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_action='create' THEN
  IF length(coalesce(p_secret,''))<>64 OR p_secret !~ '^[a-f0-9]+$' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  INSERT INTO hms.display_credentials(organization_id,branch_id,label,secret_hash,expires_at,created_by) VALUES(p_org,p_branch,p_label,encode(extensions.digest(p_secret,'sha256'),'hex'),now()+interval '30 days',auth.uid());
 ELSIF p_action='revoke' THEN
  UPDATE hms.display_credentials SET revoked_at=now() WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch AND revoked_at IS NULL;
 ELSIF p_action<>'read' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_action<>'read' THEN PERFORM hms_private.v3_audit(p_org,p_branch,'display.'||p_action,'branch',p_branch); END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'expiresAt',expires_at,'revokedAt',revoked_at) ORDER BY created_at DESC),'[]') FROM hms.display_credentials WHERE organization_id=p_org AND branch_id=p_branch);
END; $$;
-- Same narrow projection as the staff display; no clinical function or impersonation is used.
CREATE FUNCTION public.hms_product_display(p_secret text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c hms.display_credentials; tz text; day date;
BEGIN
 IF length(coalesce(p_secret,''))<>64 THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO c FROM hms.display_credentials WHERE secret_hash=encode(extensions.digest(p_secret,'sha256'),'hex') AND revoked_at IS NULL AND expires_at>now();
 IF c.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=c.branch_id AND active;
 IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 day:=(now() AT TIME ZONE tz)::date;
 RETURN jsonb_build_object('updatedAt',now(),'doctors',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.doctor),'[]') FROM (
  SELECT d.display_name AS doctor,db.room_label AS room,
   (SELECT coalesce(jsonb_agg(jsonb_build_object('token','OPD-'||lpad(e.token::text,3,'0'),'state',e.state) ORDER BY e.token),'[]') FROM hms.queue_entries e WHERE e.organization_id=c.organization_id AND e.branch_id=c.branch_id AND e.doctor_id=d.id AND e.service_date=day AND e.state IN ('called','in_consultation')) AS "nowServing",
   (SELECT coalesce(jsonb_agg('OPD-'||lpad(w.token::text,3,'0') ORDER BY w.priority DESC,w.sort_at,w.token),'[]') FROM (SELECT e.token,e.priority,e.sort_at FROM hms.queue_entries e WHERE e.organization_id=c.organization_id AND e.branch_id=c.branch_id AND e.doctor_id=d.id AND e.service_date=day AND e.state IN ('waiting','requeued') ORDER BY e.priority DESC,e.sort_at,e.token LIMIT 6) w) AS next,
   (SELECT count(*) FROM hms.queue_entries e WHERE e.organization_id=c.organization_id AND e.branch_id=c.branch_id AND e.doctor_id=d.id AND e.service_date=day AND e.state IN ('waiting','requeued')) AS waiting
  FROM hms.doctors d JOIN hms.doctor_branches db ON db.doctor_id=d.id AND db.branch_id=c.branch_id AND db.active WHERE d.organization_id=c.organization_id AND d.active) x));
END; $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
DO $$ DECLARE f record; BEGIN FOR f IN SELECT p.oid::regprocedure sig,p.proname name FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('hms_product_doctors','hms_product_doctor_save','hms_product_dates','hms_product_book','hms_product_display_manage','hms_product_display') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.sig);
 IF f.name IN ('hms_product_dates','hms_product_display') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon',f.sig); END IF;
END LOOP; END $$;
COMMIT;
