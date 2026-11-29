BEGIN;
-- Phase 1C: encounter finalisation (D-3), clinical amendments, prescription void/supersede (D-4), allergy status,
-- version-conflict protection. Append-only; 001-024 untouched.
--
-- Immutability stays CONTENT-BASED (no session flag): the triggers below permit exactly the lifecycle transitions and
-- require the metadata that makes a transition meaningful (who, when, why). A bare UPDATE of the same columns, as the
-- table owner, is still refused because that metadata is missing.

-- ------------------------------------------------------------------------------------------------ columns
ALTER TABLE hms.clinical_notes
 ADD COLUMN amends_note_id uuid REFERENCES hms.clinical_notes(id),
 ADD COLUMN amendment_reason text CHECK(amendment_reason IS NULL OR length(amendment_reason) BETWEEN 3 AND 500),
 ADD CHECK((amends_note_id IS NULL) = (amendment_reason IS NULL));
ALTER TABLE hms.encounters
 ADD COLUMN signed_by uuid REFERENCES auth.users(id),
 ADD COLUMN finalised_note_version integer;
ALTER TABLE hms.prescriptions
 ADD COLUMN status_reason text CHECK(status_reason IS NULL OR length(status_reason) BETWEEN 3 AND 500),
 ADD COLUMN status_changed_at timestamptz,
 ADD COLUMN status_changed_by uuid REFERENCES auth.users(id),
 ADD COLUMN replaces_id uuid REFERENCES hms.prescriptions(id),
 ADD COLUMN superseded_by uuid REFERENCES hms.prescriptions(id);
-- "No known allergies" is a recorded statement, distinct from "not recorded".
DO $$ DECLARE c text; BEGIN
 SELECT conname INTO c FROM pg_constraint WHERE conrelid='hms.patient_history'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%allergy%';
 IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE hms.patient_history DROP CONSTRAINT %I',c); END IF;
END $$;
ALTER TABLE hms.patient_history ADD CONSTRAINT patient_history_kind_check CHECK(kind IN ('allergy','condition','history','no_known_allergies'));

-- -------------------------------------------------------------------------- narrow immutability relaxations
DROP TRIGGER immutable_clinical_notes ON hms.clinical_notes;
DROP TRIGGER immutable_encounters ON hms.encounters;
DROP TRIGGER immutable_prescriptions ON hms.prescriptions;

-- A note version is never edited. The only update is signing it once.
CREATE FUNCTION hms_private.guard_clinical_notes() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on clinical_notes'; END IF;
 IF (to_jsonb(NEW)-'signed_at') IS DISTINCT FROM (to_jsonb(OLD)-'signed_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: clinical note content cannot change'; END IF;
 IF NOT (OLD.signed_at IS NULL AND NEW.signed_at IS NOT NULL) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a note is signed once and never re-dated'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_clinical_notes BEFORE UPDATE OR DELETE ON hms.clinical_notes FOR EACH ROW EXECUTE FUNCTION hms_private.guard_clinical_notes();

-- draft -> signed (who, when, which version recorded, once); signed/amended -> amended. Identity never changes.
CREATE FUNCTION hms_private.guard_encounters() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on encounters'; END IF;
 IF (to_jsonb(NEW)-'status'-'signed_at'-'signed_by'-'finalised_note_version') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'signed_at'-'signed_by'-'finalised_note_version') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: encounter identity cannot change'; END IF;
 IF OLD.status='draft' AND NEW.status='signed' THEN
  IF NEW.signed_at IS NULL OR NEW.signed_by IS NULL OR NEW.finalised_note_version IS NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: signing records who, when and which note version'; END IF;
 ELSIF OLD.status IN ('signed','amended') AND NEW.status='amended' THEN
  IF NEW.signed_at IS DISTINCT FROM OLD.signed_at OR NEW.signed_by IS DISTINCT FROM OLD.signed_by OR NEW.finalised_note_version IS DISTINCT FROM OLD.finalised_note_version THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: the original signature is kept'; END IF;
 ELSE RAISE EXCEPTION 'IMMUTABLE_RECORD: encounter cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_encounters BEFORE UPDATE OR DELETE ON hms.encounters FOR EACH ROW EXECUTE FUNCTION hms_private.guard_encounters();

-- Content never changes. signed -> void | superseded, with a reason, who and when; superseded also names its replacement.
CREATE FUNCTION hms_private.guard_prescriptions() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on prescriptions'; END IF;
 IF (to_jsonb(NEW)-'status'-'status_reason'-'status_changed_at'-'status_changed_by'-'superseded_by') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'status_reason'-'status_changed_at'-'status_changed_by'-'superseded_by') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: prescription content cannot change'; END IF;
 IF OLD.status='signed' AND NEW.status IN ('void','superseded') THEN
  IF NEW.status_reason IS NULL OR NEW.status_changed_at IS NULL OR NEW.status_changed_by IS NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: withdrawing or replacing needs a reason, a time and a person'; END IF;
  IF NEW.status='superseded' AND NEW.superseded_by IS NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a superseded prescription names its replacement'; END IF;
  IF NEW.status='void' AND NEW.superseded_by IS NOT NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a void prescription has no replacement'; END IF;
 ELSE RAISE EXCEPTION 'IMMUTABLE_RECORD: prescription status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_prescriptions BEFORE UPDATE OR DELETE ON hms.prescriptions FOR EACH ROW EXECUTE FUNCTION hms_private.guard_prescriptions();

-- ------------------------------------------------------------------------------------------- shared views
-- Prescription view now carries its lifecycle; "current" is true only for an issued prescription.
CREATE OR REPLACE FUNCTION hms_private.v3_rx_view(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',r.id,'version',r.version,'status',r.status,'current',r.status='signed','issuedAt',r.signed_at,'doctor',coalesce(r.doctor_name_snapshot,d.display_name),'registration',coalesce(r.registration_snapshot,d.registration_number),'patient',coalesce(r.patient_name_snapshot,p.full_name),'mrn',coalesce(r.patient_mrn_snapshot,p.mrn),'followUp',r.follow_up_on,'released',r.release_to_patient,
  'statusReason',r.status_reason,'statusChangedAt',r.status_changed_at,'replacesId',r.replaces_id,'supersededBy',r.superseded_by,
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('medicine',i.medication_name,'dose',i.dose_text,'frequency',i.frequency_text,'duration',i.duration_text,'instructions',i.instructions) ORDER BY i.id) FROM hms.prescription_items i WHERE i.prescription_id=r.id),'[]'::jsonb))
 FROM hms.prescriptions r JOIN hms.encounters e ON e.id=r.encounter_id JOIN hms.doctors d ON d.id=e.doctor_id JOIN hms.patients p ON p.id=e.patient_id WHERE r.id=p_id;
$$;

-- The patient sees released prescriptions with their status. A withdrawn or replaced one is labelled and carries no
-- clinical reason text (the doctor's reason stays in the clinical record).
CREATE OR REPLACE FUNCTION public.hms_v3_patient_records(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid;
BEGIN
 SELECT o.id,po.patient_id INTO org,pid FROM hms.organizations o JOIN hms.patient_owners po ON po.organization_id=o.id WHERE o.slug=p_slug AND o.active AND po.user_id=auth.uid();
 IF pid IS NULL THEN RETURN jsonb_build_object('profile',NULL,'prescriptions','[]'::jsonb,'invoices','[]'::jsonb); END IF;
 INSERT INTO hms.audit_logs(organization_id,actor_user_id,action,resource_type,resource_id,result) VALUES(org,auth.uid(),'patient.self.records.read','patient',pid,'success');
 RETURN jsonb_build_object('profile',(SELECT jsonb_build_object('name',full_name,'mrn',mrn,'birthDate',birth_date) FROM hms.patients WHERE id=pid),
 'prescriptions',coalesce((SELECT jsonb_agg(hms_private.v3_rx_view(q.id)-'statusReason' ORDER BY q.created_at DESC) FROM (SELECT r.id,r.created_at FROM hms.prescriptions r JOIN hms.encounters e ON e.id=r.encounter_id WHERE e.organization_id=org AND e.patient_id=pid AND r.status IN ('signed','void','superseded') AND r.release_to_patient ORDER BY r.created_at DESC LIMIT 100) q),'[]'::jsonb),
 'invoices',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM (SELECT i.invoice_number,i.status,i.total_paise,i.issued_at,a.reference FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE a.organization_id=org AND a.patient_id=pid AND i.status<>'draft' ORDER BY i.created_at DESC LIMIT 100) q),'[]'::jsonb));
END; $$;

-- ------------------------------------------------------------------------------------------- consult context
-- What the authorised treating doctor needs on screen next to the notes: encounter state, the note with its version,
-- version and amendment history, and the allergy status. Same gate as every chart read (and the same audit row).
CREATE FUNCTION public.hms_v5_consult_context(p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; e hms.encounters%ROWTYPE; n hms.clinical_notes%ROWTYPE; astatus text; nka timestamptz;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,false);
 SELECT * INTO e FROM hms.encounters WHERE appointment_id=a.id;
 SELECT * INTO n FROM hms.clinical_notes WHERE encounter_id=e.id ORDER BY version DESC LIMIT 1;
 IF EXISTS(SELECT 1 FROM hms.patient_history WHERE organization_id=a.organization_id AND branch_id=a.branch_id AND patient_id=a.patient_id AND kind='allergy') THEN astatus:='known';
 ELSE
  SELECT max(recorded_at) INTO nka FROM hms.patient_history WHERE organization_id=a.organization_id AND branch_id=a.branch_id AND patient_id=a.patient_id AND kind='no_known_allergies';
  IF nka IS NOT NULL THEN astatus:='none_known'; ELSE astatus:='not_recorded'; END IF;
 END IF;
 RETURN jsonb_build_object(
  'appointmentStatus',a.status,
  'encounter',(SELECT jsonb_build_object('status',x.status,'signedAt',x.signed_at,'signedBy',(SELECT display_name FROM hms.profiles WHERE user_id=x.signed_by),'finalisedVersion',x.finalised_note_version) FROM hms.encounters x WHERE x.id=e.id),
  'note',jsonb_build_object('version',coalesce(n.version,0),'body',coalesce(n.body,''),'signed',n.signed_at IS NOT NULL),
  'versions',coalesce((SELECT jsonb_agg(jsonb_build_object('version',x.version,'body',x.body,'author',pr.display_name,'createdAt',x.created_at,'signedAt',x.signed_at,'amendmentReason',x.amendment_reason,'amendsVersion',y.version) ORDER BY x.version DESC)
   FROM hms.clinical_notes x LEFT JOIN hms.clinical_notes y ON y.id=x.amends_note_id LEFT JOIN hms.profiles pr ON pr.user_id=x.author_user_id WHERE x.encounter_id=e.id AND (x.signed_at IS NOT NULL OR x.version=n.version)),'[]'::jsonb),
  'allergies',jsonb_build_object('status',astatus,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('detail',h.detail,'recordedAt',h.recorded_at) ORDER BY h.recorded_at DESC)
   FROM hms.patient_history h WHERE h.organization_id=a.organization_id AND h.branch_id=a.branch_id AND h.patient_id=a.patient_id AND h.kind='allergy'),'[]'::jsonb),'noneKnownAt',nka));
END; $$;

-- Draft save with a version check: a stale save is refused with the current text, never overwriting it.
CREATE FUNCTION public.hms_v5_draft_save(p_id uuid,p_note text,p_base_version integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; eid uuid; cur hms.clinical_notes%ROWTYPE; v integer;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 PERFORM 1 FROM hms.appointments WHERE id=p_id FOR UPDATE;
 SELECT * INTO a FROM hms.appointments WHERE id=p_id;
 IF a.status<>'in_consultation' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 12000 OR p_base_version IS NULL OR p_base_version<0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 INSERT INTO hms.encounters(organization_id,branch_id,appointment_id,patient_id,doctor_id) VALUES(a.organization_id,a.branch_id,a.id,a.patient_id,a.doctor_id) ON CONFLICT(organization_id,appointment_id) DO NOTHING;
 SELECT id INTO eid FROM hms.encounters WHERE appointment_id=a.id AND status='draft' FOR UPDATE;
 IF eid IS NULL THEN RAISE EXCEPTION 'SIGNED_RECORD'; END IF;
 SELECT * INTO cur FROM hms.clinical_notes WHERE encounter_id=eid ORDER BY version DESC LIMIT 1;
 v:=coalesce(cur.version,0);
 IF v<>p_base_version THEN RETURN jsonb_build_object('ok',false,'conflict',true,'currentVersion',v,'currentNote',coalesce(cur.body,'')); END IF;
 INSERT INTO hms.clinical_notes(organization_id,encounter_id,version,body,author_user_id) VALUES(a.organization_id,eid,v+1,p_note,auth.uid());
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'clinical.draft.write','appointment',a.id);
 RETURN jsonb_build_object('ok',true,'version',v+1);
END; $$;

-- ------------------------------------------------------------------------------------------- finalisation (D-3)
-- ONE transaction: sign the note and the encounter, complete the appointment, start continuing care. Only the treating
-- doctor of an unexpired, unrevoked relationship; explicit attestation; once only.
CREATE FUNCTION public.hms_v5_finalise(p_id uuid,p_base_version integer,p_attest boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; e hms.encounters%ROWTYPE; cur hms.clinical_notes%ROWTYPE; ca uuid;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 PERFORM 1 FROM hms.appointments WHERE id=p_id FOR UPDATE;
 SELECT * INTO a FROM hms.appointments WHERE id=p_id;
 IF p_attest IS DISTINCT FROM true OR p_base_version IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO e FROM hms.encounters WHERE appointment_id=a.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;
 IF e.status<>'draft' THEN RAISE EXCEPTION 'SIGNED_RECORD'; END IF; -- duplicate finalisation is refused
 IF a.status NOT IN ('in_consultation','completed') OR e.doctor_id<>a.doctor_id THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 SELECT * INTO cur FROM hms.clinical_notes WHERE encounter_id=e.id ORDER BY version DESC LIMIT 1;
 IF NOT FOUND OR length(trim(cur.body))<1 THEN RAISE EXCEPTION 'NOTE_REQUIRED'; END IF;
 IF cur.version<>p_base_version THEN RETURN jsonb_build_object('ok',false,'conflict',true,'currentVersion',cur.version,'currentNote',cur.body); END IF;
 UPDATE hms.clinical_notes SET signed_at=now() WHERE id=cur.id;
 UPDATE hms.encounters SET status='signed',signed_at=now(),signed_by=auth.uid(),finalised_note_version=cur.version WHERE id=e.id;
 IF a.status='in_consultation' THEN PERFORM public.hms_change_status(p_id,'completed'); END IF;
 ca:=hms_private.care_start_continuing(p_id,now());
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'encounter.finalise','encounter',e.id);
 RETURN jsonb_build_object('ok',true,'signedAt',now(),'continuingCare',ca IS NOT NULL,
  'accessUntil',(SELECT access_expires_at FROM hms.care_assignments WHERE id=ca));
END; $$;

-- ------------------------------------------------------------------------------------------- amendment
-- The treating doctor's own signed record only. The original stays; the amendment is a new signed version that points to
-- it. Uses the normal chart gate, so an expired relationship needs the custodian's correction authorisation first, and
-- amending never renews general access.
CREATE FUNCTION public.hms_v5_amend(p_id uuid,p_reason text,p_note text,p_base_version integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; e hms.encounters%ROWTYPE; cur hms.clinical_notes%ROWTYPE; lastsigned uuid;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 12000 OR p_base_version IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO e FROM hms.encounters WHERE appointment_id=a.id FOR UPDATE;
 IF NOT FOUND OR e.status NOT IN ('signed','amended') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 IF e.doctor_id<>a.doctor_id THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO cur FROM hms.clinical_notes WHERE encounter_id=e.id ORDER BY version DESC LIMIT 1;
 IF cur.version<>p_base_version THEN RETURN jsonb_build_object('ok',false,'conflict',true,'currentVersion',cur.version,'currentNote',cur.body); END IF;
 SELECT id INTO lastsigned FROM hms.clinical_notes WHERE encounter_id=e.id AND signed_at IS NOT NULL ORDER BY version DESC LIMIT 1;
 INSERT INTO hms.clinical_notes(organization_id,encounter_id,version,body,author_user_id,signed_at,amends_note_id,amendment_reason)
  VALUES(a.organization_id,e.id,cur.version+1,p_note,auth.uid(),now(),lastsigned,trim(p_reason));
 UPDATE hms.encounters SET status='amended' WHERE id=e.id AND status<>'amended';
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'encounter.amend','encounter',e.id);
 RETURN jsonb_build_object('ok',true,'version',cur.version+1);
END; $$;

-- ------------------------------------------------------------------------------------------- allergy status
CREATE FUNCTION public.hms_v5_allergy_set(p_id uuid,p_status text,p_detail text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE;
BEGIN
 a:=hms_private.v3_clinical_access(p_id,true);
 IF a.status<>'in_consultation' OR p_status IS NULL OR p_status NOT IN ('known','none_known') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 IF p_status='known' AND (p_detail IS NULL OR length(trim(p_detail)) NOT BETWEEN 1 AND 1000) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_status='known' THEN
  INSERT INTO hms.patient_history(organization_id,patient_id,branch_id,kind,detail,recorded_by) VALUES(a.organization_id,a.patient_id,a.branch_id,'allergy',trim(p_detail),auth.uid());
 ELSE
  INSERT INTO hms.patient_history(organization_id,patient_id,branch_id,kind,detail,recorded_by) VALUES(a.organization_id,a.patient_id,a.branch_id,'no_known_allergies','No known allergies recorded at this visit',auth.uid());
 END IF;
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'clinical.allergy.status','patient',a.patient_id);
END; $$;

-- ------------------------------------------------------------------------------------------- prescriptions (D-4)
CREATE FUNCTION hms_private.rx_for_change(p_rx uuid) RETURNS hms.appointments LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; r hms.prescriptions%ROWTYPE;
BEGIN
 SELECT * INTO r FROM hms.prescriptions WHERE id=p_rx FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT ap.* INTO a FROM hms.encounters e JOIN hms.appointments ap ON ap.id=e.appointment_id WHERE e.id=r.encounter_id;
 a:=hms_private.v3_clinical_access(a.id,true);
 IF NOT hms_private.staff_permission(a.organization_id,a.branch_id,'prescriptions.issue') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF r.status<>'signed' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 RETURN a;
END; $$;

-- Withdraws an issued prescription without replacing it.
CREATE FUNCTION public.hms_v5_rx_void(p_rx uuid,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; rel boolean;
BEGIN
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 a:=hms_private.rx_for_change(p_rx);
 UPDATE hms.prescriptions SET status='void',status_reason=trim(p_reason),status_changed_at=now(),status_changed_by=auth.uid() WHERE id=p_rx RETURNING release_to_patient INTO rel;
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'prescription.void','prescription',p_rx);
 IF rel THEN PERFORM hms_private.v3_enqueue(a.id,'prescription_corrected','rx-void:'||p_rx::text,now()); END IF;
 RETURN hms_private.v3_rx_view(p_rx);
END; $$;

-- Issues the replacement and marks the old one replaced, atomically. The old content is kept as issued.
CREATE FUNCTION public.hms_v5_rx_supersede(p_rx uuid,p_reason text,p_items jsonb,p_follow date,p_release boolean,p_attest boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
 IF old.release_to_patient OR p_release THEN PERFORM hms_private.v3_enqueue(a.id,'prescription_corrected','rx-supersede:'||old.id::text,now()); END IF;
 RETURN hms_private.v3_rx_view(rid);
END; $$;

-- --------------------------------------------------------------------------------------------- grants
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hms_v5_consult_context(uuid),public.hms_v5_draft_save(uuid,text,integer),public.hms_v5_finalise(uuid,integer,boolean),public.hms_v5_amend(uuid,text,text,integer),
 public.hms_v5_allergy_set(uuid,text,text),public.hms_v5_rx_void(uuid,text),public.hms_v5_rx_supersede(uuid,text,jsonb,date,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v5_consult_context(uuid),public.hms_v5_draft_save(uuid,text,integer),public.hms_v5_finalise(uuid,integer,boolean),public.hms_v5_amend(uuid,text,text,integer),
 public.hms_v5_allergy_set(uuid,text,text),public.hms_v5_rx_void(uuid,text),public.hms_v5_rx_supersede(uuid,text,jsonb,date,boolean,boolean) TO authenticated;
COMMIT;
