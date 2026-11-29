BEGIN;
-- Phase 2 (part 1): patient identity and duplicate prevention (D-6, D-7), reception search, online demographics,
-- server-side prescription drafts, persistent in-app correction notices, expired-hold release (D-9) and closing the
-- "complete a visit without finalising" loophole. Append-only; 001-025 untouched.

-- ================================================================================================ patient identity
-- A patient MEDICAL RECORD is separate from a portal LOGIN (hms.patient_owners). A verified phone is a contact, not proof
-- of identity: several records may share one number (family), and nothing here merges records.
ALTER TABLE hms.patients
 ADD COLUMN dob_basis text CHECK(dob_basis IN ('exact','estimated','unknown')),
 ADD COLUMN name_key text,
 ADD COLUMN address text CHECK(address IS NULL OR length(address)<=300),
 ADD COLUMN emergency_contact_name text CHECK(emergency_contact_name IS NULL OR length(emergency_contact_name)<=100),
 ADD COLUMN emergency_contact_phone text CHECK(emergency_contact_phone IS NULL OR emergency_contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
 ADD COLUMN guardian_name text CHECK(guardian_name IS NULL OR length(guardian_name)<=100),
 ADD COLUMN guardian_relationship text CHECK(guardian_relationship IS NULL OR guardian_relationship IN ('parent','spouse','child','sibling','guardian','relative','other')),
 ADD COLUMN guardian_phone text CHECK(guardian_phone IS NULL OR guardian_phone ~ '^\+[1-9][0-9]{7,14}$'),
 ADD COLUMN registered_via text NOT NULL DEFAULT 'legacy' CHECK(registered_via IN ('online','reception','walk_in','legacy'));
ALTER TABLE hms.patients ADD CONSTRAINT patients_gender_values CHECK(gender IS NULL OR gender IN ('female','male','other','unknown','not_disclosed')) NOT VALID;
ALTER TABLE hms.patient_contacts ADD COLUMN belongs_to text NOT NULL DEFAULT 'self' CHECK(belongs_to IN ('self','family','guardian','other'));

-- Normalised name key: lower case, punctuation removed, words sorted ("Raj  Sharma" = "sharma, raj").
CREATE FUNCTION hms_private.name_key(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(array_to_string(ARRAY(SELECT t FROM unnest(string_to_array(regexp_replace(lower(coalesce(p,'')),'[^a-z0-9ऀ-ॿ ]+',' ','g'),' ')) t WHERE t<>'' ORDER BY t),' '),''); $$;
CREATE FUNCTION hms_private.patient_name_key() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN NEW.name_key:=hms_private.name_key(NEW.full_name); RETURN NEW; END; $$;
CREATE TRIGGER patient_name_key BEFORE INSERT OR UPDATE OF full_name ON hms.patients FOR EACH ROW EXECUTE FUNCTION hms_private.patient_name_key();
UPDATE hms.patients SET name_key=hms_private.name_key(full_name);
UPDATE hms.patients SET dob_basis=(CASE WHEN birth_date IS NULL THEN 'unknown' ELSE 'exact' END) WHERE dob_basis IS NULL;
CREATE INDEX patients_name_key ON hms.patients(organization_id,name_key);
CREATE INDEX patient_contacts_value ON hms.patient_contacts(organization_id,contact_value);

CREATE TABLE hms.patient_duplicate_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL,
 patient_id uuid NOT NULL, candidate_ids uuid[] NOT NULL, decision text NOT NULL DEFAULT 'distinct' CHECK(decision IN ('distinct')),
 reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 300), decided_by uuid NOT NULL REFERENCES auth.users(id), decided_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewed')), reviewed_by uuid REFERENCES auth.users(id), reviewed_at timestamptz,
 FOREIGN KEY(organization_id,patient_id) REFERENCES hms.patients(organization_id,id)
);
ALTER TABLE hms.patient_duplicate_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.patient_duplicate_reviews FROM PUBLIC,anon,authenticated,service_role;

-- Possible existing records. blocking = needs an explicit decision; shared-phone-only is informational (families share numbers).
CREATE FUNCTION hms_private.patient_candidates(p_org uuid,p_name text,p_birth date,p_phone text) RETURNS TABLE(id uuid,mrn text,full_name text,birth_date date,reason text,blocking boolean)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH k AS (SELECT hms_private.name_key(p_name) nk),
 m AS (SELECT p.id,p.mrn,p.full_name,p.birth_date,
   (p.name_key=k.nk AND k.nk<>'') AS name_eq,
   -- a partial match needs two shared words, or one name's words wholly contained in the other ("Raj Sharma" / "Raj Kumar Sharma"); one common word ("Kumar") is not enough
   ((string_to_array(p.name_key,' ') <@ string_to_array(k.nk,' ') OR string_to_array(k.nk,' ') <@ string_to_array(p.name_key,' ')) AND k.nk<>'' OR cardinality(ARRAY(SELECT unnest(string_to_array(p.name_key,' ')) INTERSECT SELECT unnest(string_to_array(k.nk,' '))))>=2) AS name_part,
   (p_birth IS NOT NULL AND p.birth_date=p_birth) AS dob_eq,
   (p_phone IS NOT NULL AND EXISTS(SELECT 1 FROM hms.patient_contacts c WHERE c.organization_id=p.organization_id AND c.patient_id=p.id AND c.kind='phone' AND c.contact_value=p_phone)) AS phone_eq
  FROM hms.patients p, k WHERE p.organization_id=p_org)
 SELECT m.id,m.mrn,m.full_name,m.birth_date,
  (CASE WHEN m.name_eq AND m.dob_eq THEN 'same_name_and_birth_date' WHEN m.name_eq AND m.phone_eq THEN 'same_name_and_phone' WHEN m.phone_eq AND m.name_part THEN 'same_phone_similar_name'
        WHEN m.dob_eq AND m.name_part THEN 'same_birth_date_similar_name' ELSE 'same_phone' END),
  (m.name_eq AND (m.dob_eq OR m.phone_eq)) OR (m.phone_eq AND m.name_part) OR (m.dob_eq AND m.name_part)
 FROM m WHERE (m.name_eq AND (m.dob_eq OR m.phone_eq)) OR (m.phone_eq AND m.name_part) OR (m.dob_eq AND m.name_part) OR m.phone_eq
 ORDER BY 6 DESC,1 LIMIT 10; $$;

-- One registration implementation for reception (rich) and the legacy reception function (minimal).
CREATE FUNCTION hms_private.register_patient(p_org uuid,p_branch uuid,p_actor uuid,p_a jsonb,p_allow_distinct boolean,p_via text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE nm text:=trim(coalesce(p_a->>'name','')); basis text:=coalesce(nullif(p_a->>'dobBasis',''),'exact'); birth date; age integer; sex text:=coalesce(nullif(p_a->>'sex',''),'unknown');
 phone text:=nullif(p_a->>'phone',''); email text:=nullif(trim(coalesce(p_a->>'email','')),''); belongs text:=coalesce(nullif(p_a->>'phoneBelongsTo',''),'self'); notice text:=p_a->>'notice';
 reason text:=nullif(trim(coalesce(p_a->>'distinctReason','')),''); gname text:=nullif(trim(coalesce(p_a->>'guardianName','')),''); gphone text:=nullif(p_a->>'guardianPhone','');
 cands jsonb; blocking boolean; pid uuid; pmrn text;
BEGIN
 IF length(nm) NOT BETWEEN 2 AND 100 OR notice IS NULL OR length(notice) NOT BETWEEN 1 AND 50 OR sex NOT IN ('female','male','other','unknown','not_disclosed') OR basis NOT IN ('exact','estimated','unknown')
  OR belongs NOT IN ('self','family','guardian','other') OR (phone IS NOT NULL AND phone !~ '^\+[1-9][0-9]{7,14}$') OR (gphone IS NOT NULL AND gphone !~ '^\+[1-9][0-9]{7,14}$')
  OR (nullif(p_a->>'emergencyPhone','') IS NOT NULL AND (p_a->>'emergencyPhone') !~ '^\+[1-9][0-9]{7,14}$') OR (email IS NOT NULL AND (length(email)>254 OR email !~ '^[^@ ]+@[^@ ]+\.[^@ ]+$'))
  OR length(coalesce(p_a->>'address',''))>300 OR length(coalesce(p_a->>'emergencyName',''))>100 OR coalesce(length(gname),0)>100
  OR (nullif(p_a->>'guardianRelationship','') IS NOT NULL AND (p_a->>'guardianRelationship') NOT IN ('parent','spouse','child','sibling','guardian','relative','other')) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF basis='exact' THEN
  BEGIN birth:=(p_a->>'birth')::date; EXCEPTION WHEN others THEN RAISE EXCEPTION 'INVALID_REQUEST'; END;
  IF birth IS NULL OR birth>current_date OR birth<date '1900-01-01' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 ELSIF basis='estimated' THEN
  BEGIN age:=(p_a->>'ageYears')::integer; EXCEPTION WHEN others THEN RAISE EXCEPTION 'INVALID_REQUEST'; END;
  IF age IS NULL OR age NOT BETWEEN 0 AND 120 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  birth:=(current_date-make_interval(years=>age))::date;
 END IF;
 IF birth IS NOT NULL AND birth>(current_date-interval '18 years')::date AND gname IS NULL THEN RAISE EXCEPTION 'GUARDIAN_REQUIRED'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'mrn',c.mrn,'name',c.full_name,'birthDate',c.birth_date,'reason',c.reason,'blocking',c.blocking) ORDER BY c.blocking DESC),'[]'::jsonb),coalesce(bool_or(c.blocking),false)
  INTO cands,blocking FROM hms_private.patient_candidates(p_org,nm,birth,phone) c;
 IF blocking AND NOT (p_allow_distinct AND reason IS NOT NULL AND length(reason) BETWEEN 3 AND 300) THEN RETURN jsonb_build_object('ok',false,'duplicates',cands); END IF;
 INSERT INTO hms.patients(organization_id,mrn,full_name,birth_date,gender,dob_basis,address,emergency_contact_name,emergency_contact_phone,guardian_name,guardian_relationship,guardian_phone,registered_via)
  VALUES(p_org,'MRN-'||upper(replace(gen_random_uuid()::text,'-','')),nm,birth,sex,basis,nullif(trim(coalesce(p_a->>'address','')),''),nullif(trim(coalesce(p_a->>'emergencyName','')),''),nullif(p_a->>'emergencyPhone',''),gname,nullif(p_a->>'guardianRelationship',''),gphone,p_via)
  RETURNING id,mrn INTO pid,pmrn;
 INSERT INTO hms.patient_branches VALUES(p_org,pid,p_branch);
 IF phone IS NOT NULL THEN INSERT INTO hms.patient_contacts(organization_id,patient_id,kind,contact_value,belongs_to) VALUES(p_org,pid,'phone',phone,belongs); END IF;
 IF email IS NOT NULL THEN INSERT INTO hms.patient_contacts(organization_id,patient_id,kind,contact_value) VALUES(p_org,pid,'email',lower(email)); END IF;
 INSERT INTO hms.consent_records(organization_id,patient_id,purpose,notice_version,status,recorded_by) VALUES(p_org,pid,'registration',notice,'granted',p_actor);
 IF blocking THEN INSERT INTO hms.patient_duplicate_reviews(organization_id,branch_id,patient_id,candidate_ids,reason,decided_by) VALUES(p_org,p_branch,pid,ARRAY(SELECT (x->>'id')::uuid FROM jsonb_array_elements(cands) x WHERE (x->>'blocking')::boolean),reason,p_actor); END IF;
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(p_org,p_branch,p_actor,'patient.register','patient',pid,'success');
 RETURN jsonb_build_object('ok',true,'id',pid,'mrn',pmrn,'sharedPhone',(SELECT coalesce(jsonb_agg(x),'[]'::jsonb) FROM jsonb_array_elements(cands) x WHERE NOT (x->>'blocking')::boolean));
END; $$;

-- Legacy reception registration (same signature): now refuses a duplicate instead of silently creating a second chart.
CREATE OR REPLACE FUNCTION public.hms_staff_register(p_org uuid,p_branch uuid,p_name text,p_phone text,p_birth date,p_notice text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'patients.register') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_birth IS NOT NULL AND p_birth>current_date THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 r:=hms_private.register_patient(p_org,p_branch,auth.uid(),jsonb_build_object('name',p_name,'phone',p_phone,'birth',p_birth,'dobBasis',(CASE WHEN p_birth IS NULL THEN 'unknown' ELSE 'exact' END),'notice',p_notice),false,'reception');
 IF NOT (r->>'ok')::boolean THEN RAISE EXCEPTION 'DUPLICATE_PATIENT'; END IF;
 RETURN (r->>'id')::uuid;
END; $$;

-- Reception registration with full demographics. A possible duplicate is returned as data for the staff member to resolve.
CREATE FUNCTION public.hms_v5_patient_register(p_org uuid,p_branch uuid,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'patients.register') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_typeof(p_args)<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 RETURN hms_private.register_patient(p_org,p_branch,auth.uid(),p_args,true,coalesce(nullif(p_args->>'via',''),'reception'));
END; $$;

CREATE FUNCTION public.hms_v5_duplicate_reviews(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'patients.register') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."decidedAt" DESC),'[]'::jsonb) FROM (
  SELECT r.id,r.status,r.reason,r.decided_at AS "decidedAt",p.mrn,p.full_name AS name,
   (SELECT jsonb_agg(jsonb_build_object('mrn',c.mrn,'name',c.full_name)) FROM hms.patients c WHERE c.id=ANY(r.candidate_ids)) AS candidates
  FROM hms.patient_duplicate_reviews r JOIN hms.patients p ON p.id=r.patient_id WHERE r.organization_id=p_org AND r.branch_id=p_branch ORDER BY r.decided_at DESC LIMIT 100) q);
END; $$;
-- Closing a review records that someone looked at it. Merging medical records needs a separate, approved policy: not here.
CREATE FUNCTION public.hms_v5_duplicate_review_close(p_org uuid,p_branch uuid,p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'patients.register') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.patient_duplicate_reviews SET status='reviewed',reviewed_by=auth.uid(),reviewed_at=now() WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch AND status='open';
 PERFORM hms_private.v3_audit(p_org,p_branch,'patient.duplicate.review','patient',NULL);
END; $$;

-- Reception search: MRN, mobile number, name, date of birth (YYYY-MM-DD) or booking reference. Identifiers only; no clinical data.
CREATE FUNCTION public.hms_v5_patient_search(p_org uuid,p_branch uuid,p_q text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q text:=trim(coalesce(p_q,'')); digits text; ids uuid[]; tok text[]; nk text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'patients.demographics.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF length(q) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 digits:=regexp_replace(q,'[^0-9]','','g');
 IF upper(q) ~ '^(PT|MRN)-' THEN SELECT array_agg(id) INTO ids FROM hms.patients WHERE organization_id=p_org AND upper(mrn)=upper(q);
 ELSIF upper(q) ~ '^(BK|APT)-' THEN SELECT array_agg(patient_id) INTO ids FROM hms.appointments WHERE organization_id=p_org AND branch_id=p_branch AND upper(reference)=upper(q);
 ELSIF q ~ '^\d{4}-\d{2}-\d{2}$' THEN SELECT array_agg(id) INTO ids FROM (SELECT id FROM hms.patients WHERE organization_id=p_org AND birth_date=q::date LIMIT 50) x;
 ELSIF q ~ '^\+?[0-9 ()-]{6,18}$' AND length(digits)>=6 THEN
  SELECT array_agg(DISTINCT patient_id) INTO ids FROM (SELECT patient_id FROM hms.patient_contacts WHERE organization_id=p_org AND kind='phone' AND right(regexp_replace(contact_value,'[^0-9]','','g'),least(length(digits),10))=right(digits,least(length(digits),10)) LIMIT 50) x;
 ELSE
  nk:=hms_private.name_key(q); tok:=string_to_array(nk,' ');
  SELECT array_agg(id) INTO ids FROM (SELECT p.id FROM hms.patients p WHERE p.organization_id=p_org AND (SELECT bool_and(p.name_key LIKE '%'||t||'%') FROM unnest(tok) t) LIMIT 50) x;
 END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'patient.search','patient',NULL);
 RETURN coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.name) FROM (
  SELECT p.id,p.mrn,p.full_name AS name,p.birth_date AS "birthDate",p.dob_basis AS "dobBasis",p.gender AS sex,p.registered_via AS "registeredVia",
   (CASE WHEN p.birth_date IS NULL THEN NULL ELSE date_part('year',age(current_date,p.birth_date))::integer END) AS "ageYears",
   (SELECT '••••'||right(regexp_replace(c.contact_value,'[^0-9]','','g'),4) FROM hms.patient_contacts c WHERE c.patient_id=p.id AND c.kind='phone' ORDER BY c.contact_value LIMIT 1) AS "phoneHint",
   (SELECT jsonb_agg(jsonb_build_object('id',a.id,'reference',a.reference,'status',a.status,'doctor',d.display_name,'source',a.source) ORDER BY a.created_at DESC)
     FROM hms.appointments a JOIN hms.doctors d ON d.id=a.doctor_id WHERE a.patient_id=p.id AND a.branch_id=p_branch AND a.status IN ('held','confirmed','checked_in','in_consultation')) AS "activeVisits"
  FROM hms.patients p WHERE p.id=ANY(coalesce(ids,'{}')) AND EXISTS(SELECT 1 FROM hms.patient_branches pb WHERE pb.patient_id=p.id AND pb.branch_id=p_branch) LIMIT 25) r),'[]'::jsonb);
END; $$;

-- Online booking now records date of birth (or an explicit estimate) and sex; the name-only path is retired below.
CREATE FUNCTION public.hms_v5_book_self(p_slug text,p_branch text,p_slot uuid,p_name text,p_payment text,p_request uuid,p_notice text,p_adult boolean,p_expected_fee bigint,p_policy integer,p_birth date,p_dob_basis text,p_age_years integer,p_sex text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb; birth date:=p_birth; pid uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF p_sex IS NULL OR p_sex NOT IN ('female','male','other','unknown','not_disclosed') OR p_dob_basis IS NULL OR p_dob_basis NOT IN ('exact','estimated','unknown') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_dob_basis='exact' AND (birth IS NULL OR birth>current_date OR birth<date '1900-01-01') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_dob_basis='estimated' THEN
  IF p_age_years IS NULL OR p_age_years NOT BETWEEN 18 AND 120 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF; -- self-booking is for adults (the portal attests adulthood)
  birth:=(current_date-make_interval(years=>p_age_years))::date;
 END IF;
 IF p_dob_basis='unknown' THEN birth:=NULL; END IF;
 r:=public.hms_v4_book_self(p_slug,p_branch,p_slot,p_name,p_payment,p_request,p_notice,p_adult,p_expected_fee,p_policy);
 SELECT patient_id INTO pid FROM hms.appointments WHERE id=(r->>'id')::uuid;
 UPDATE hms.patients SET birth_date=coalesce(birth_date,birth),dob_basis=coalesce(nullif(dob_basis,'unknown'),p_dob_basis),gender=coalesce(nullif(gender,'unknown'),p_sex),registered_via=(CASE WHEN registered_via='legacy' THEN 'online' ELSE registered_via END)
  WHERE id=pid AND (birth_date IS NULL OR gender IS NULL OR gender='unknown');
 RETURN r;
END; $$;
REVOKE ALL ON FUNCTION public.hms_v4_book_self(text,text,uuid,text,text,uuid,text,boolean,bigint,integer) FROM PUBLIC,anon,authenticated;

-- ================================================================================================ prescription drafts
CREATE TABLE hms.prescription_drafts (
 appointment_id uuid PRIMARY KEY REFERENCES hms.appointments(id), organization_id uuid NOT NULL, branch_id uuid NOT NULL, doctor_user_id uuid NOT NULL REFERENCES auth.users(id),
 items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items)<=25 AND pg_column_size(items)<65536),
 follow_up_on date, release_to_patient boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hms.prescription_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.prescription_drafts FROM PUBLIC,anon,authenticated,service_role;
-- An unissued draft exists only here: no patient view, register, handover or print path reads this table.
CREATE FUNCTION public.hms_v5_rxdraft_get(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; d hms.prescription_drafts%ROWTYPE;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 SELECT * INTO d FROM hms.prescription_drafts WHERE appointment_id=a.id AND doctor_user_id=auth.uid();
 IF NOT FOUND THEN RETURN jsonb_build_object('exists',false,'version',0,'items','[]'::jsonb,'followUp',NULL,'release',false); END IF;
 RETURN jsonb_build_object('exists',true,'version',d.version,'items',d.items,'followUp',d.follow_up_on,'release',d.release_to_patient,'updatedAt',d.updated_at);
END; $$;
CREATE FUNCTION public.hms_v5_rxdraft_save(p_id uuid,p_items jsonb,p_follow date,p_release boolean,p_base_version integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; d hms.prescription_drafts%ROWTYPE;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 IF NOT hms_private.staff_permission(a.organization_id,a.branch_id,'prescriptions.issue') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF a.status<>'in_consultation' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)>25 OR p_base_version IS NULL OR p_base_version<0 OR p_release IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO d FROM hms.prescription_drafts WHERE appointment_id=a.id FOR UPDATE;
 IF NOT FOUND THEN
  IF p_base_version<>0 THEN RETURN jsonb_build_object('ok',false,'conflict',true,'currentVersion',0); END IF;
  INSERT INTO hms.prescription_drafts(appointment_id,organization_id,branch_id,doctor_user_id,items,follow_up_on,release_to_patient) VALUES(a.id,a.organization_id,a.branch_id,auth.uid(),p_items,p_follow,p_release);
  RETURN jsonb_build_object('ok',true,'version',1);
 END IF;
 IF d.doctor_user_id<>auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF d.version<>p_base_version THEN RETURN jsonb_build_object('ok',false,'conflict',true,'currentVersion',d.version,'currentItems',d.items,'currentFollowUp',d.follow_up_on,'currentRelease',d.release_to_patient); END IF;
 UPDATE hms.prescription_drafts SET items=p_items,follow_up_on=p_follow,release_to_patient=p_release,version=version+1,updated_at=now() WHERE appointment_id=a.id;
 RETURN jsonb_build_object('ok',true,'version',d.version+1);
END; $$;
CREATE FUNCTION public.hms_v5_rxdraft_discard(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 DELETE FROM hms.prescription_drafts WHERE appointment_id=a.id AND doctor_user_id=auth.uid();
END; $$;
-- Issuing consumes the draft (same body as 011, plus the draft removal).
CREATE OR REPLACE FUNCTION public.hms_v3_issue_rx(p_id uuid,p_items jsonb,p_follow date,p_release boolean,p_attest boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; d hms.doctors%ROWTYPE; p hms.patients%ROWTYPE; eid uuid; rid uuid; ver integer; item jsonb;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true); PERFORM 1 FROM hms.appointments WHERE id=p_id FOR UPDATE; a:=hms_private.v3_clinical_access(p_id,true);
 IF a.status<>'in_consultation' OR NOT hms_private.staff_permission(a.organization_id,a.branch_id,'prescriptions.issue') OR p_attest IS DISTINCT FROM true OR p_release IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 25 OR (p_follow IS NOT NULL AND p_follow<current_date) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO d FROM hms.doctors WHERE id=a.doctor_id; SELECT * INTO p FROM hms.patients WHERE id=a.patient_id;
 IF nullif(trim(d.registration_number),'') IS NULL THEN RAISE EXCEPTION 'REGISTRATION_REQUIRED'; END IF;
 INSERT INTO hms.encounters(organization_id,branch_id,appointment_id,patient_id,doctor_id) VALUES(a.organization_id,a.branch_id,a.id,a.patient_id,a.doctor_id) ON CONFLICT(organization_id,appointment_id) DO NOTHING;
 SELECT id INTO eid FROM hms.encounters WHERE appointment_id=a.id AND status='draft' FOR UPDATE;
 IF eid IS NULL THEN RAISE EXCEPTION 'SIGNED_RECORD'; END IF;
 IF EXISTS(SELECT 1 FROM hms.prescriptions WHERE encounter_id=eid AND status='signed') THEN RAISE EXCEPTION 'SIGNED_RECORD'; END IF;
 SELECT coalesce(max(version),0)+1 INTO ver FROM hms.prescriptions WHERE encounter_id=eid;
 INSERT INTO hms.prescriptions(organization_id,encounter_id,version,status,signed_at,issued_by,follow_up_on,release_to_patient,doctor_name_snapshot,registration_snapshot,patient_name_snapshot,patient_mrn_snapshot)
 VALUES(a.organization_id,eid,ver,'signed',now(),auth.uid(),p_follow,p_release,d.display_name,d.registration_number,p.full_name,p.mrn) RETURNING id INTO rid;
 FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
  IF coalesce(length(trim(item->>'medicine')),0) NOT BETWEEN 1 AND 180 OR coalesce(length(trim(item->>'dose')),0) NOT BETWEEN 1 AND 100 OR coalesce(length(trim(item->>'frequency')),0) NOT BETWEEN 1 AND 100 OR coalesce(length(trim(item->>'duration')),0) NOT BETWEEN 1 AND 100 OR length(coalesce(item->>'instructions',''))>500 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  INSERT INTO hms.prescription_items(organization_id,prescription_id,medication_name,dose_text,frequency_text,duration_text,instructions) VALUES(a.organization_id,rid,trim(item->>'medicine'),trim(item->>'dose'),trim(item->>'frequency'),trim(item->>'duration'),item->>'instructions');
 END LOOP;
 DELETE FROM hms.prescription_drafts WHERE appointment_id=a.id;
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'prescription.attested','prescription',rid);
 RETURN hms_private.v3_rx_view(rid);
END; $$;

-- ================================================================================================ correction notices
-- In-app notices do not depend on any optional external notification preference.
CREATE TABLE hms.patient_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, patient_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('prescription_withdrawn','prescription_replaced')), prescription_id uuid NOT NULL REFERENCES hms.prescriptions(id), replacement_id uuid REFERENCES hms.prescriptions(id),
 created_at timestamptz NOT NULL DEFAULT now(), acknowledged_at timestamptz, followup_at timestamptz, followup_by uuid REFERENCES auth.users(id), followup_note text CHECK(followup_note IS NULL OR length(followup_note) BETWEEN 3 AND 300),
 FOREIGN KEY(organization_id,patient_id) REFERENCES hms.patients(organization_id,id), UNIQUE(prescription_id,kind)
);
CREATE INDEX patient_notices_patient ON hms.patient_notices(organization_id,patient_id,created_at DESC);
ALTER TABLE hms.patient_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.patient_notices FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.hms_v5_rx_void(p_rx uuid,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; rel boolean;
BEGIN
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 a:=hms_private.rx_for_change(p_rx);
 UPDATE hms.prescriptions SET status='void',status_reason=trim(p_reason),status_changed_at=now(),status_changed_by=auth.uid() WHERE id=p_rx RETURNING release_to_patient INTO rel;
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'prescription.void','prescription',p_rx);
 IF rel OR EXISTS(SELECT 1 FROM hms.prescription_handover WHERE prescription_id=p_rx) THEN
  INSERT INTO hms.patient_notices(organization_id,patient_id,kind,prescription_id) VALUES(a.organization_id,a.patient_id,'prescription_withdrawn',p_rx) ON CONFLICT DO NOTHING;
  PERFORM hms_private.v3_enqueue(a.id,'prescription_corrected','rx-void:'||p_rx::text,now());
 END IF;
 RETURN hms_private.v3_rx_view(p_rx);
END; $$;
CREATE OR REPLACE FUNCTION public.hms_v5_rx_supersede(p_rx uuid,p_reason text,p_items jsonb,p_follow date,p_release boolean,p_attest boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; old hms.prescriptions%ROWTYPE; d hms.doctors%ROWTYPE; p hms.patients%ROWTYPE; rid uuid; ver integer; item jsonb;
BEGIN
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 OR p_attest IS DISTINCT FROM true OR p_release IS NULL
  OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 25 OR (p_follow IS NOT NULL AND p_follow<current_date) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 a:=hms_private.rx_for_change(p_rx);
 SELECT * INTO old FROM hms.prescriptions WHERE id=p_rx;
 SELECT * INTO d FROM hms.doctors WHERE id=a.doctor_id; SELECT * INTO p FROM hms.patients WHERE id=a.patient_id;
 IF nullif(trim(d.registration_number),'') IS NULL THEN RAISE EXCEPTION 'REGISTRATION_REQUIRED'; END IF;
 SELECT coalesce(max(version),0)+1 INTO ver FROM hms.prescriptions WHERE encounter_id=old.encounter_id;
 INSERT INTO hms.prescriptions(organization_id,encounter_id,version,status,signed_at,issued_by,follow_up_on,release_to_patient,doctor_name_snapshot,registration_snapshot,patient_name_snapshot,patient_mrn_snapshot,replaces_id)
  VALUES(a.organization_id,old.encounter_id,ver,'signed',now(),auth.uid(),p_follow,p_release,d.display_name,d.registration_number,p.full_name,p.mrn,old.id) RETURNING id INTO rid;
 FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
  IF coalesce(length(trim(item->>'medicine')),0) NOT BETWEEN 1 AND 180 OR coalesce(length(trim(item->>'dose')),0) NOT BETWEEN 1 AND 100 OR coalesce(length(trim(item->>'frequency')),0) NOT BETWEEN 1 AND 100 OR coalesce(length(trim(item->>'duration')),0) NOT BETWEEN 1 AND 100 OR length(coalesce(item->>'instructions',''))>500 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  INSERT INTO hms.prescription_items(organization_id,prescription_id,medication_name,dose_text,frequency_text,duration_text,instructions) VALUES(a.organization_id,rid,trim(item->>'medicine'),trim(item->>'dose'),trim(item->>'frequency'),trim(item->>'duration'),item->>'instructions');
 END LOOP;
 UPDATE hms.prescriptions SET status='superseded',status_reason=trim(p_reason),status_changed_at=now(),status_changed_by=auth.uid(),superseded_by=rid WHERE id=old.id;
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'prescription.supersede','prescription',rid);
 IF old.release_to_patient OR EXISTS(SELECT 1 FROM hms.prescription_handover WHERE prescription_id=old.id) THEN
  INSERT INTO hms.patient_notices(organization_id,patient_id,kind,prescription_id,replacement_id) VALUES(a.organization_id,a.patient_id,'prescription_replaced',old.id,rid) ON CONFLICT DO NOTHING;
  PERFORM hms_private.v3_enqueue(a.id,'prescription_corrected','rx-supersede:'||old.id::text,now());
 END IF;
 RETURN hms_private.v3_rx_view(rid);
END; $$;

-- Patient records now carry the correction notices (no clinical reason text).
CREATE OR REPLACE FUNCTION public.hms_v3_patient_records(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid;
BEGIN
 SELECT o.id,po.patient_id INTO org,pid FROM hms.organizations o JOIN hms.patient_owners po ON po.organization_id=o.id WHERE o.slug=p_slug AND o.active AND po.user_id=auth.uid();
 IF pid IS NULL THEN RETURN jsonb_build_object('profile',NULL,'prescriptions','[]'::jsonb,'invoices','[]'::jsonb,'notices','[]'::jsonb); END IF;
 INSERT INTO hms.audit_logs(organization_id,actor_user_id,action,resource_type,resource_id,result) VALUES(org,auth.uid(),'patient.self.records.read','patient',pid,'success');
 RETURN jsonb_build_object('profile',(SELECT jsonb_build_object('name',full_name,'mrn',mrn,'birthDate',birth_date) FROM hms.patients WHERE id=pid),
 'prescriptions',coalesce((SELECT jsonb_agg(hms_private.v3_rx_view(q.id)-'statusReason' ORDER BY q.created_at DESC) FROM (SELECT r.id,r.created_at FROM hms.prescriptions r JOIN hms.encounters e ON e.id=r.encounter_id WHERE e.organization_id=org AND e.patient_id=pid AND r.status IN ('signed','void','superseded') AND r.release_to_patient ORDER BY r.created_at DESC LIMIT 100) q),'[]'::jsonb),
 'notices',coalesce((SELECT jsonb_agg(jsonb_build_object('id',n.id,'kind',n.kind,'createdAt',n.created_at,'acknowledgedAt',n.acknowledged_at,'prescriptionVersion',r.version,'replacementVersion',r2.version,'doctor',r.doctor_name_snapshot) ORDER BY n.created_at DESC)
   FROM hms.patient_notices n JOIN hms.prescriptions r ON r.id=n.prescription_id LEFT JOIN hms.prescriptions r2 ON r2.id=n.replacement_id WHERE n.organization_id=org AND n.patient_id=pid),'[]'::jsonb),
 'invoices',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM (SELECT i.invoice_number,i.status,i.total_paise,i.issued_at,a.reference FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE a.organization_id=org AND a.patient_id=pid AND i.status<>'draft' ORDER BY i.created_at DESC LIMIT 100) q),'[]'::jsonb));
END; $$;
CREATE FUNCTION public.hms_v5_notice_ack(p_slug text,p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 UPDATE hms.patient_notices n SET acknowledged_at=coalesce(n.acknowledged_at,now())
  WHERE n.id=p_id AND EXISTS(SELECT 1 FROM hms.organizations o JOIN hms.patient_owners po ON po.organization_id=o.id WHERE o.slug=p_slug AND o.id=n.organization_id AND po.patient_id=n.patient_id AND po.user_id=auth.uid());
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
END; $$;
-- Staff follow-up: corrections the patient has not acknowledged after a day, with the means to reach them. No clinical text.
CREATE FUNCTION public.hms_v5_notice_followups(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'prescriptions.archive') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."createdAt"),'[]'::jsonb) FROM (
  SELECT n.id,n.kind,n.created_at AS "createdAt",n.followup_at AS "followupAt",n.followup_note AS "followupNote",p.mrn,p.full_name AS name,r.version AS "prescriptionVersion",
   (SELECT c.contact_value FROM hms.patient_contacts c WHERE c.patient_id=p.id AND c.kind='phone' ORDER BY c.contact_value LIMIT 1) AS phone
  FROM hms.patient_notices n JOIN hms.patients p ON p.id=n.patient_id JOIN hms.prescriptions r ON r.id=n.prescription_id
  WHERE n.organization_id=p_org AND n.acknowledged_at IS NULL AND n.created_at<now()-interval '24 hours' AND EXISTS(SELECT 1 FROM hms.patient_branches pb WHERE pb.patient_id=p.id AND pb.branch_id=p_branch) ORDER BY n.created_at LIMIT 100) q);
END; $$;
CREATE FUNCTION public.hms_v5_notice_followup_log(p_org uuid,p_branch uuid,p_id uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'prescriptions.archive') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.patient_notices SET followup_at=now(),followup_by=auth.uid(),followup_note=trim(p_note) WHERE id=p_id AND organization_id=p_org AND acknowledged_at IS NULL;
 PERFORM hms_private.v3_audit(p_org,p_branch,'prescription.notice.followup','prescription',NULL);
END; $$;

-- ================================================================================================ finalisation is the only way to complete
-- hms_change_status loses the doctor's in_consultation -> completed transition; finalisation completes the visit itself.
CREATE OR REPLACE FUNCTION public.hms_change_status(p_id uuid,p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; allowed boolean:=false; old text;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM 1 FROM hms.appointment_slots WHERE id=a.slot_id FOR UPDATE;
 SELECT * INTO a FROM hms.appointments WHERE id=p_id FOR UPDATE; old:=a.status;
 IF hms_private.staff_permission(a.organization_id,a.branch_id,'appointments.checkin') THEN allowed:=(old='confirmed' AND (p_status='checked_in' OR (p_status='no_show' AND EXISTS(SELECT 1 FROM hms.appointment_slots WHERE id=a.slot_id AND starts_at<=now())))); END IF;
 -- 'completed' is intentionally absent: a clinical visit is completed only by hms_v5_finalise.
 IF hms_private.staff_permission(a.organization_id,a.branch_id,'clinical.assigned.write') AND hms_private.is_assigned_doctor(a.organization_id,a.branch_id,a.doctor_id) THEN allowed:=allowed OR (old='checked_in' AND p_status='in_consultation'); END IF;
 IF NOT allowed THEN RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 UPDATE hms.appointments SET status=p_status,updated_at=now() WHERE id=p_id;
 INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,actor_user_id) VALUES(a.organization_id,a.id,old,p_status,auth.uid());
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(a.organization_id,a.branch_id,auth.uid(),'appointment.'||p_status,'appointment',a.id,'success');
END; $$;
CREATE OR REPLACE FUNCTION public.hms_v5_finalise(p_id uuid,p_base_version integer,p_attest boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; e hms.encounters%ROWTYPE; cur hms.clinical_notes%ROWTYPE; ca uuid; old text;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 PERFORM 1 FROM hms.appointment_slots WHERE id=a.slot_id FOR UPDATE; -- same lock order as every other status change
 PERFORM 1 FROM hms.appointments WHERE id=p_id FOR UPDATE;
 SELECT * INTO a FROM hms.appointments WHERE id=p_id; old:=a.status;
 IF p_attest IS DISTINCT FROM true OR p_base_version IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO e FROM hms.encounters WHERE appointment_id=a.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;
 IF e.status<>'draft' THEN RAISE EXCEPTION 'SIGNED_RECORD'; END IF;
 IF old NOT IN ('in_consultation','completed') OR e.doctor_id<>a.doctor_id THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 SELECT * INTO cur FROM hms.clinical_notes WHERE encounter_id=e.id ORDER BY version DESC LIMIT 1;
 IF NOT FOUND OR length(trim(cur.body))<1 THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;
 IF cur.version<>p_base_version THEN RETURN jsonb_build_object('ok',false,'conflict',true,'currentVersion',cur.version,'currentNote',cur.body); END IF;
 UPDATE hms.clinical_notes SET signed_at=now() WHERE id=cur.id;
 UPDATE hms.encounters SET status='signed',signed_at=now(),signed_by=auth.uid(),finalised_note_version=cur.version WHERE id=e.id;
 IF old='in_consultation' THEN
  UPDATE hms.appointments SET status='completed',updated_at=now() WHERE id=a.id;
  INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,actor_user_id,reason_code) VALUES(a.organization_id,a.id,'in_consultation','completed',auth.uid(),'finalised');
  INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(a.organization_id,a.branch_id,auth.uid(),'appointment.completed','appointment',a.id,'success');
 END IF;
 DELETE FROM hms.prescription_drafts WHERE appointment_id=a.id; -- an unissued draft does not outlive the consultation
 ca:=hms_private.care_start_continuing(p_id,now());
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'encounter.finalise','encounter',e.id);
 RETURN jsonb_build_object('ok',true,'signedAt',now(),'continuingCare',ca IS NOT NULL,'accessUntil',(SELECT access_expires_at FROM hms.care_assignments WHERE id=ca));
END; $$;

-- ================================================================================================ expired holds (D-9)
-- Releases every genuinely expired, unpaid hold. Idempotent; only status 'held' with an elapsed timer is touched, so a
-- confirmed, checked-in or completed visit cannot be affected, and a payment that races the expiry is decided by the slot
-- lock (capture confirms first, or the hold expires and the late payment goes to reconciliation as before). Payment orders
-- are deliberately left alone: a late capture must still find its order (migration 007's reconciliation path).
CREATE FUNCTION hms_private.sweep_expired_holds(p_org uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s record; n integer:=0;
BEGIN
 FOR s IN SELECT DISTINCT slot_id FROM hms.appointments WHERE organization_id=p_org AND status='held' AND hold_expires_at<=now() ORDER BY slot_id LIMIT 500 LOOP
  n:=n+hms_private.expire_slot_holds(p_org,s.slot_id);
 END LOOP;
 RETURN n;
END; $$;
CREATE OR REPLACE FUNCTION public.hms_v3_maintenance(p_slug text,p_branch text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; br uuid; tz text;
BEGIN
 SELECT o.id,b.id,b.timezone INTO org,br,tz FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id WHERE o.slug=p_slug AND b.code=p_branch AND o.active AND b.active;
 IF br IS NULL THEN RAISE EXCEPTION 'CONFIGURATION_REQUIRED'; END IF;
 PERFORM hms_private.sweep_expired_holds(org);
 RETURN hms_private.generate_slots(org,br,(now() AT TIME ZONE tz)::date,31);
END;$$;

-- --------------------------------------------------------------------------------------------- grants
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hms_v5_patient_register(uuid,uuid,jsonb),public.hms_v5_duplicate_reviews(uuid,uuid),public.hms_v5_duplicate_review_close(uuid,uuid,uuid),public.hms_v5_patient_search(uuid,uuid,text),
 public.hms_v5_book_self(text,text,uuid,text,text,uuid,text,boolean,bigint,integer,date,text,integer,text),public.hms_v5_rxdraft_get(uuid),public.hms_v5_rxdraft_save(uuid,jsonb,date,boolean,integer),public.hms_v5_rxdraft_discard(uuid),
 public.hms_v5_notice_ack(text,uuid),public.hms_v5_notice_followups(uuid,uuid),public.hms_v5_notice_followup_log(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v5_patient_register(uuid,uuid,jsonb),public.hms_v5_duplicate_reviews(uuid,uuid),public.hms_v5_duplicate_review_close(uuid,uuid,uuid),public.hms_v5_patient_search(uuid,uuid,text),
 public.hms_v5_book_self(text,text,uuid,text,text,uuid,text,boolean,bigint,integer,date,text,integer,text),public.hms_v5_rxdraft_get(uuid),public.hms_v5_rxdraft_save(uuid,jsonb,date,boolean,integer),public.hms_v5_rxdraft_discard(uuid),
 public.hms_v5_notice_ack(text,uuid),public.hms_v5_notice_followups(uuid,uuid),public.hms_v5_notice_followup_log(uuid,uuid,uuid,text) TO authenticated;
COMMIT;
