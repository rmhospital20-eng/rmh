BEGIN;
-- Phase 3 (part 0): business-rule corrections to Phase 2. Append-only; 001-027 untouched.
--  * Late arrivals: a configurable grace period; a patient who arrives well after their slot queues by arrival time instead of
--    jumping ahead on the old appointment time.
--  * Free follow-ups: tied to ONE original completed consultation (the root), the same doctor (or department, by setting),
--    inside the approved window counted from completion, and limited in number so they cannot be reused.
--  * Online registration: a possible duplicate is flagged for staff review without telling the patient anything about other people.

ALTER TABLE hms.hospital_settings
 ADD COLUMN late_grace_minutes integer NOT NULL DEFAULT 15 CHECK(late_grace_minutes BETWEEN 0 AND 240),
 ADD COLUMN late_arrival_policy text NOT NULL DEFAULT 'by_arrival' CHECK(late_arrival_policy IN ('by_arrival','keep_slot')),
 ADD COLUMN followup_scope text NOT NULL DEFAULT 'doctor' CHECK(followup_scope IN ('doctor','department')),
 ADD COLUMN followup_max_free integer NOT NULL DEFAULT 1 CHECK(followup_max_free BETWEEN 0 AND 5);
ALTER TABLE hms.appointments ADD COLUMN followup_of uuid REFERENCES hms.appointments(id), ADD COLUMN followup_free boolean NOT NULL DEFAULT false;
CREATE INDEX appointments_followup_of_idx ON hms.appointments(followup_of) WHERE followup_of IS NOT NULL;

-- Queue entry ordering time: only a checked-in patient has an entry at all, so only checked-in patients can ever be called.
CREATE OR REPLACE FUNCTION hms_private.queue_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE hs hms.hospital_settings%ROWTYPE; st timestamptz; srt timestamptz; eid uuid; ns text; old text;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 IF NEW.status='checked_in' AND NEW.queue_token IS NOT NULL THEN
  SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=NEW.organization_id AND branch_id=NEW.branch_id;
  SELECT starts_at INTO st FROM hms.appointment_slots WHERE id=NEW.slot_id;
  srt:=now();
  IF NEW.source<>'walk_in' AND st IS NOT NULL THEN
   IF hs.queue_ordering='appointment_time' THEN srt:=st; ELSIF hs.queue_ordering='earlier_of' THEN srt:=least(now(),st); END IF;
   IF hs.late_arrival_policy='by_arrival' AND now()>st+make_interval(mins=>hs.late_grace_minutes) THEN srt:=now(); END IF;
  END IF;
  INSERT INTO hms.queue_entries(organization_id,branch_id,appointment_id,doctor_id,service_date,token,state,source,entered_at,sort_at)
   VALUES(NEW.organization_id,NEW.branch_id,NEW.id,NEW.doctor_id,NEW.queue_day,NEW.queue_token,'waiting',NEW.source,now(),srt) ON CONFLICT(appointment_id) DO NOTHING RETURNING id INTO eid;
  IF eid IS NOT NULL THEN PERFORM hms_private.queue_log(eid,'checked_in',NULL,'waiting',auth.uid(),NULL); END IF;
  RETURN NEW;
 END IF;
 ns:=NULL;
 IF NEW.status='in_consultation' THEN ns:='in_consultation'; ELSIF NEW.status='completed' THEN ns:='completed'; ELSIF NEW.status='no_show' THEN ns:='no_show';
 ELSIF NEW.status IN ('cancelled','expired','rescheduled') THEN ns:='cancelled'; END IF;
 IF ns IS NOT NULL THEN
  SELECT id,state INTO eid,old FROM hms.queue_entries WHERE appointment_id=NEW.id FOR UPDATE;
  IF eid IS NOT NULL AND old<>ns THEN
   UPDATE hms.queue_entries SET state=ns,started_at=(CASE WHEN ns='in_consultation' THEN coalesce(started_at,now()) ELSE started_at END),completed_at=(CASE WHEN ns='completed' THEN now() ELSE completed_at END) WHERE id=eid;
   PERFORM hms_private.queue_log(eid,'appointment_'||NEW.status,old,ns,auth.uid(),NULL);
  END IF;
 END IF;
 RETURN NEW;
END; $$;

-- Queue and follow-up policy (read and write), kept separate from the OPD schedule settings.
CREATE FUNCTION public.hms_v6_policy_get(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'settings.manage') OR hms_private.staff_permission(p_org,p_branch,'appointments.read')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT jsonb_build_object('lateGraceMinutes',late_grace_minutes,'lateArrivalPolicy',late_arrival_policy,'followupScope',followup_scope,'followupMaxFree',followup_max_free,'followupWindowDays',followup_window_days,'queueOrdering',queue_ordering)
  FROM hms.hospital_settings WHERE organization_id=p_org AND branch_id=p_branch);
END; $$;
CREATE FUNCTION public.hms_v6_policy_set(p_org uuid,p_branch uuid,p_args jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_typeof(p_args)<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.hospital_settings SET
  late_grace_minutes=coalesce((p_args->>'lateGraceMinutes')::integer,late_grace_minutes),
  late_arrival_policy=coalesce(nullif(p_args->>'lateArrivalPolicy',''),late_arrival_policy),
  followup_scope=coalesce(nullif(p_args->>'followupScope',''),followup_scope),
  followup_max_free=coalesce((p_args->>'followupMaxFree')::integer,followup_max_free)
  WHERE organization_id=p_org AND branch_id=p_branch;
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.policy.update','branch',p_branch);
END; $$;

-- Follow-up booking: the visit must have been a COMPLETED consultation; follow-ups chain back to the original consultation so
-- one visit cannot start an endless free series. Free only inside the window (counted from completion), within the approved doctor
-- or department scope, and for no more than followup_max_free earlier free follow-ups of that original visit.
CREATE OR REPLACE FUNCTION public.hms_v5_followup_book(p_org uuid,p_branch uuid,p_from uuid,p_slot uuid,p_request uuid,p_notice text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.appointments%ROWTYPE; root hms.appointments%ROWTYPE; s hms.appointment_slots%ROWTYPE; hs hms.hospital_settings%ROWTYPE; aid uuid; fee bigint; done_at timestamptz; used integer; ok boolean:=true;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO f FROM hms.appointments WHERE id=p_from AND organization_id=p_org AND branch_id=p_branch AND status='completed';
 SELECT * INTO s FROM hms.appointment_slots WHERE id=p_slot AND organization_id=p_org AND branch_id=p_branch;
 IF f.id IS NULL OR s.id IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=p_org AND branch_id=p_branch;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 SELECT id INTO aid FROM hms.appointments WHERE booking_user_id=auth.uid() AND request_id=p_request AND organization_id=p_org AND branch_id=p_branch AND source='follow_up';
 IF aid IS NULL THEN
  IF f.followup_of IS NOT NULL THEN SELECT * INTO root FROM hms.appointments WHERE id=f.followup_of; ELSE root:=f; END IF;
  -- scope: same doctor, or (by setting) any doctor of the same department
  IF s.doctor_id<>root.doctor_id THEN
   IF hs.followup_scope<>'department' OR NOT EXISTS(SELECT 1 FROM hms.doctors a JOIN hms.doctors b ON b.department_id=a.department_id AND a.department_id IS NOT NULL WHERE a.id=root.doctor_id AND b.id=s.doctor_id) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  END IF;
  SELECT max(h.created_at) INTO done_at FROM hms.appointment_status_history h WHERE h.appointment_id=root.id AND h.to_status='completed';
  IF done_at IS NULL THEN done_at:=root.updated_at; END IF;
  SELECT count(*) INTO used FROM hms.appointments x WHERE x.followup_of=root.id AND x.followup_free AND x.status NOT IN ('cancelled','expired','rescheduled');
  IF now()>done_at+make_interval(days=>hs.followup_window_days) OR used>=hs.followup_max_free THEN ok:=false; END IF;
  fee:=NULL;
  IF ok THEN fee:=0; END IF;
  aid:=hms_private.create_appointment(p_slot,f.patient_id,auth.uid(),p_request,'hospital','follow_up',p_notice,NULL,fee);
  UPDATE hms.appointments SET followup_of=root.id,followup_free=ok WHERE id=aid;
 END IF;
 RETURN hms_private.booking_view(aid)||jsonb_build_object('freeFollowUp',(SELECT followup_free FROM hms.appointments WHERE id=aid));
END; $$;

-- Online booking: possible duplicates are flagged for staff and are never described to the patient. The reviewer sees both records.
CREATE OR REPLACE FUNCTION public.hms_v5_book_self(p_slug text,p_branch text,p_slot uuid,p_name text,p_payment text,p_request uuid,p_notice text,p_adult boolean,p_expected_fee bigint,p_policy integer,p_birth date,p_dob_basis text,p_age_years integer,p_sex text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb; birth date:=p_birth; pid uuid; pp hms.patients%ROWTYPE; ph text; cands uuid[];
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 IF p_sex IS NULL OR p_sex NOT IN ('female','male','other','unknown','not_disclosed') OR p_dob_basis IS NULL OR p_dob_basis NOT IN ('exact','estimated','unknown') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_dob_basis='exact' AND (birth IS NULL OR birth>current_date OR birth<date '1900-01-01') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_dob_basis='estimated' THEN
  IF p_age_years IS NULL OR p_age_years NOT BETWEEN 18 AND 120 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  birth:=(current_date-make_interval(years=>p_age_years))::date;
 END IF;
 IF p_dob_basis='unknown' THEN birth:=NULL; END IF;
 r:=public.hms_v4_book_self(p_slug,p_branch,p_slot,p_name,p_payment,p_request,p_notice,p_adult,p_expected_fee,p_policy);
 SELECT patient_id INTO pid FROM hms.appointments WHERE id=(r->>'id')::uuid;
 UPDATE hms.patients SET birth_date=coalesce(birth_date,birth),dob_basis=coalesce(nullif(dob_basis,'unknown'),p_dob_basis),gender=coalesce(nullif(gender,'unknown'),p_sex),registered_via=(CASE WHEN registered_via='legacy' THEN 'online' ELSE registered_via END)
  WHERE id=pid AND (birth_date IS NULL OR gender IS NULL OR gender='unknown');
 SELECT * INTO pp FROM hms.patients WHERE id=pid;
 SELECT c.contact_value INTO ph FROM hms.patient_contacts c WHERE c.patient_id=pid AND c.kind='phone' ORDER BY c.contact_value LIMIT 1;
 SELECT array_agg(c.id) INTO cands FROM hms_private.patient_candidates(pp.organization_id,pp.full_name,pp.birth_date,ph) c WHERE c.id<>pid AND c.blocking;
 IF cands IS NOT NULL AND NOT EXISTS(SELECT 1 FROM hms.patient_duplicate_reviews d WHERE d.patient_id=pid) THEN
  INSERT INTO hms.patient_duplicate_reviews(organization_id,branch_id,patient_id,candidate_ids,reason,decided_by)
   SELECT pp.organization_id,a.branch_id,pid,cands,'Automatic flag: possible existing record (online booking)',auth.uid() FROM hms.appointments a WHERE a.id=(r->>'id')::uuid;
 END IF;
 RETURN r;
END; $$;

REVOKE ALL ON FUNCTION public.hms_v6_policy_get(uuid,uuid),public.hms_v6_policy_set(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_policy_get(uuid,uuid),public.hms_v6_policy_set(uuid,uuid,jsonb) TO authenticated;
COMMIT;
