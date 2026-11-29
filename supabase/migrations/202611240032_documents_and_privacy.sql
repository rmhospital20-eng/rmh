BEGIN;
-- Phase 3 (part 4): medical document lifecycle and privacy management. Append-only; 001-031 untouched.
--  * A document is never visible to the patient until a clinician with a care relationship has verified and released it.
--  * Uploads still go through the session-bound grant and the private scanner (see the portal); nothing here can mark a file clean.
--  * Privacy: versioned notices, separate optional consents, requests with an audit trail, retention policies and legal holds are
--    CONFIGURATION. Nothing here deletes anything, and no retention period is invented.

-- ================================================================================================ document lifecycle
ALTER TABLE hms.patient_documents
 ADD COLUMN category text NOT NULL DEFAULT 'other' CHECK(category IN ('previous_report','external_prescription','diagnostic_report','discharge_summary','referral','other')),
 ADD COLUMN source_name text CHECK(source_name IS NULL OR length(source_name) BETWEEN 2 AND 120),
 ADD COLUMN document_date date,
 ADD COLUMN lifecycle text NOT NULL DEFAULT 'pending_verification' CHECK(lifecycle IN ('pending_verification','quarantined','verified','released','rejected','withdrawn','archived')),
 ADD COLUMN lifecycle_reason text CHECK(lifecycle_reason IS NULL OR length(lifecycle_reason) BETWEEN 3 AND 200),
 ADD COLUMN verified_by uuid, ADD COLUMN verified_at timestamptz, ADD COLUMN released_by uuid, ADD COLUMN released_at timestamptz;
UPDATE hms.patient_documents SET
 lifecycle=(CASE WHEN scan_state='rejected' THEN 'rejected' WHEN scan_state='quarantined' THEN 'quarantined' WHEN patient_visible THEN 'released' ELSE 'verified' END),
 category=(CASE document_type WHEN 'report' THEN 'previous_report' WHEN 'referral' THEN 'referral' WHEN 'paper_prescription' THEN 'external_prescription' ELSE 'other' END);

-- Inserts keep the older rule (a released upload is visible; a paper prescription follows its own register) and a new upload otherwise
-- waits for verification.
CREATE FUNCTION hms_private.document_insert_state() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.document_type='paper_prescription' THEN NEW.lifecycle:='verified'; NEW.category:='external_prescription'; NEW.verified_at:=coalesce(NEW.verified_at,now()); NEW.verified_by:=coalesce(NEW.verified_by,NEW.uploaded_by);
 ELSIF NEW.scan_state='quarantined' THEN NEW.lifecycle:='quarantined';
 ELSIF NEW.scan_state='rejected' THEN NEW.lifecycle:='rejected';
 ELSIF NEW.patient_visible THEN NEW.lifecycle:='released'; NEW.released_at:=now(); NEW.released_by:=NEW.uploaded_by; NEW.verified_at:=now(); NEW.verified_by:=NEW.uploaded_by;
 ELSE NEW.lifecycle:='pending_verification'; END IF;
 NEW.patient_visible:=(NEW.lifecycle='released');
 RETURN NEW;
END; $$;
CREATE TRIGGER document_insert_state BEFORE INSERT ON hms.patient_documents FOR EACH ROW EXECUTE FUNCTION hms_private.document_insert_state();
CREATE FUNCTION hms_private.guard_patient_documents() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on patient_documents'; END IF;
 IF (to_jsonb(NEW)-'lifecycle'-'lifecycle_reason'-'verified_by'-'verified_at'-'released_by'-'released_at'-'patient_visible'-'scan_state')
    IS DISTINCT FROM (to_jsonb(OLD)-'lifecycle'-'lifecycle_reason'-'verified_by'-'verified_at'-'released_by'-'released_at'-'patient_visible'-'scan_state') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: document facts cannot change'; END IF;
 IF NEW.scan_state IS DISTINCT FROM OLD.scan_state AND NOT (OLD.scan_state='quarantined' AND NEW.scan_state IN ('clean','rejected')) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: scan result cannot move from % to %',OLD.scan_state,NEW.scan_state; END IF;
 IF NEW.lifecycle IS DISTINCT FROM OLD.lifecycle AND NOT (
   (OLD.lifecycle='pending_verification' AND NEW.lifecycle IN ('verified','rejected','quarantined'))
   OR (OLD.lifecycle='quarantined' AND NEW.lifecycle IN ('pending_verification','rejected'))
   OR (OLD.lifecycle='verified' AND NEW.lifecycle IN ('released','rejected','archived'))
   OR (OLD.lifecycle='released' AND NEW.lifecycle IN ('withdrawn','archived'))
   OR (OLD.lifecycle='withdrawn' AND NEW.lifecycle IN ('verified','archived'))
   OR (OLD.lifecycle='rejected' AND NEW.lifecycle='archived')) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: document state cannot move from % to %',OLD.lifecycle,NEW.lifecycle; END IF;
 IF NEW.patient_visible IS DISTINCT FROM (NEW.lifecycle='released' AND NEW.scan_state='clean') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: only a released, scanned document is visible to the patient'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_patient_documents BEFORE UPDATE OR DELETE ON hms.patient_documents FOR EACH ROW EXECUTE FUNCTION hms_private.guard_patient_documents();

CREATE FUNCTION public.hms_v6_document_add(p_grant uuid,p_path text,p_mime text,p_bytes bigint,p_name text,p_category text,p_source text,p_date date) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.operation_grants%ROWTYPE; did uuid;
BEGIN
 g:=hms_private.consume_grant(p_grant,'document.add');
 IF p_path IS NULL OR p_path NOT LIKE g.organization_id::text||'/'||g.patient_id::text||'/%' OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 10485760
  OR p_mime IS NULL OR p_mime NOT IN ('application/pdf','image/png','image/jpeg') OR p_name IS NULL OR length(p_name)>180
  OR p_category IS NULL OR p_category NOT IN ('previous_report','external_prescription','diagnostic_report','discharge_summary','referral','other')
  OR (p_source IS NOT NULL AND length(trim(p_source)) NOT BETWEEN 2 AND 120) OR (p_date IS NOT NULL AND p_date>current_date) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.appointments a JOIN hms.doctors d ON d.id=a.doctor_id JOIN hms.memberships m ON m.id=d.membership_id
  WHERE a.id=g.resource_id AND a.organization_id=g.organization_id AND a.branch_id=g.branch_id AND a.patient_id=g.patient_id AND m.user_id=g.user_id AND m.active AND d.active) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.patient_documents(organization_id,branch_id,patient_id,appointment_id,storage_path,mime_type,byte_size,document_type,uploaded_by,original_name,scan_state,patient_visible,category,source_name,document_date)
  VALUES(g.organization_id,g.branch_id,g.patient_id,g.resource_id,p_path,p_mime,p_bytes,'report',g.user_id,p_name,'clean',false,p_category,nullif(trim(coalesce(p_source,'')),''),p_date) RETURNING id INTO did;
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(g.organization_id,g.branch_id,g.user_id,'document.upload','document',did,'success');
 RETURN did;
END; $$;

CREATE FUNCTION public.hms_v6_documents(p_appointment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE;
BEGIN
 a:=hms_private.v3_clinical_access(p_appointment,false);
 PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'document.list','patient',a.patient_id);
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."createdAt" DESC),'[]'::jsonb) FROM (
  SELECT d.id,d.original_name AS name,d.category,d.source_name AS source,d.document_date AS "documentDate",d.mime_type AS "mimeType",d.byte_size AS "byteSize",d.lifecycle,d.lifecycle_reason AS reason,d.created_at AS "createdAt",
   d.released_at AS "releasedAt",(SELECT display_name FROM hms.profiles WHERE user_id=d.uploaded_by) AS "uploadedBy",(d.appointment_id=a.id) AS "thisVisit"
  FROM hms.patient_documents d WHERE d.organization_id=a.organization_id AND d.patient_id=a.patient_id AND d.document_type<>'paper_prescription' AND d.lifecycle<>'archived' ORDER BY d.created_at DESC LIMIT 100) q);
END; $$;
CREATE FUNCTION public.hms_v6_document_move(p_id uuid,p_to text,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d hms.patient_documents%ROWTYPE; why text:=nullif(trim(coalesce(p_reason,'')),''); clin boolean; cust boolean;
BEGIN
 SELECT * INTO d FROM hms.patient_documents WHERE id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 clin:=hms_private.staff_permission(d.organization_id,d.branch_id,'clinical.assigned.write') AND hms_private.has_care_assignment(d.organization_id,d.branch_id,d.patient_id);
 cust:=p_to='archived' AND hms_private.staff_permission(d.organization_id,d.branch_id,'records.custodian');
 IF NOT (clin OR cust) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_to IS NULL OR p_to NOT IN ('verified','released','rejected','withdrawn','archived') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_to IN ('rejected','withdrawn','archived') AND (why IS NULL OR length(why) NOT BETWEEN 3 AND 200) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_to='released' AND d.scan_state<>'clean' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 UPDATE hms.patient_documents SET lifecycle=p_to,lifecycle_reason=(CASE WHEN why IS NOT NULL THEN why ELSE lifecycle_reason END),
  verified_by=(CASE WHEN p_to='verified' THEN auth.uid() ELSE verified_by END),verified_at=(CASE WHEN p_to='verified' THEN now() ELSE verified_at END),
  released_by=(CASE WHEN p_to='released' THEN auth.uid() ELSE released_by END),released_at=(CASE WHEN p_to='released' THEN now() ELSE released_at END),
  patient_visible=(p_to='released' AND scan_state='clean') WHERE id=d.id;
 IF p_to='released' AND d.appointment_id IS NOT NULL THEN PERFORM hms_private.v3_enqueue(d.appointment_id,'record_available','doc:'||d.id::text,now()); END IF;
 PERFORM hms_private.v3_audit(d.organization_id,d.branch_id,'document.'||p_to,'document',d.id);
 RETURN jsonb_build_object('ok',true,'lifecycle',p_to);
END; $$;
-- The clinician's download path: rejected or quarantined files are never served, and a patient only ever gets a RELEASED document.
CREATE OR REPLACE FUNCTION public.hms_v3_document_access(p_id uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d hms.patient_documents%ROWTYPE;
BEGIN
 SELECT * INTO d FROM hms.patient_documents WHERE id=p_id AND scan_state='clean';
 IF NOT FOUND OR NOT((d.patient_visible AND d.lifecycle='released' AND EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.organization_id=d.organization_id AND po.patient_id=d.patient_id AND po.user_id=auth.uid()))
   OR (d.lifecycle IN ('pending_verification','verified','released','withdrawn') AND hms_private.staff_permission(d.organization_id,d.branch_id,'clinical.assigned.read') AND hms_private.has_care_assignment(d.organization_id,d.branch_id,d.patient_id))) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.v3_audit(d.organization_id,d.branch_id,'document.download','document',d.id); RETURN d.storage_path;
END; $$;
CREATE FUNCTION public.hms_v6_my_documents(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid;
BEGIN
 SELECT id INTO org FROM hms.organizations WHERE slug=p_slug AND active;
 IF auth.uid() IS NULL OR org IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."releasedAt" DESC),'[]'::jsonb) FROM (
  SELECT d.id,d.original_name AS name,d.category,d.source_name AS source,d.document_date AS "documentDate",d.mime_type AS "mimeType",d.byte_size AS "byteSize",d.released_at AS "releasedAt"
  FROM hms.patient_documents d WHERE d.organization_id=org AND d.patient_visible AND d.lifecycle='released' AND d.scan_state='clean'
   AND EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.organization_id=org AND po.patient_id=d.patient_id AND po.user_id=auth.uid()) ORDER BY d.released_at DESC LIMIT 100) q);
END; $$;

-- ================================================================================================ privacy
INSERT INTO hms.permissions(key,description) VALUES('privacy.manage','Handle privacy requests, retention configuration and legal holds') ON CONFLICT DO NOTHING;
INSERT INTO hms.role_permissions(role_key,permission_key) VALUES('super_admin','privacy.manage'),('records_custodian','privacy.manage') ON CONFLICT DO NOTHING;

ALTER TABLE hms.patients ADD COLUMN preferred_language text NOT NULL DEFAULT 'en' CHECK(preferred_language IN ('en','hi'));
-- Consent and acknowledgement history is never edited: the latest row per purpose is the current answer.
CREATE TRIGGER immutable_consent_records BEFORE UPDATE OR DELETE ON hms.consent_records FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only();
CREATE TRIGGER no_truncate_consent_records BEFORE TRUNCATE ON hms.consent_records FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

CREATE TABLE hms.privacy_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id), version text NOT NULL CHECK(length(version) BETWEEN 1 AND 50),
 title text NOT NULL CHECK(length(title) BETWEEN 3 AND 150), body_en text NOT NULL CHECK(length(body_en) BETWEEN 20 AND 20000), body_hi text CHECK(body_hi IS NULL OR length(body_hi)<=20000),
 effective_from timestamptz NOT NULL DEFAULT now(), published_by uuid NOT NULL REFERENCES auth.users(id), published_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,version)
);
ALTER TABLE hms.privacy_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.privacy_notices FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_privacy_notices BEFORE UPDATE OR DELETE ON hms.privacy_notices FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only();
CREATE TRIGGER no_truncate_privacy_notices BEFORE TRUNCATE ON hms.privacy_notices FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

CREATE TABLE hms.privacy_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, patient_id uuid NOT NULL, requested_by uuid NOT NULL REFERENCES auth.users(id),
 kind text NOT NULL CHECK(kind IN ('access','correction','export','erasure_review','restriction','grievance','consent_withdrawal')),
 detail text NOT NULL CHECK(length(detail) BETWEEN 3 AND 1000), status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','in_review','completed','rejected','withdrawn')),
 due_at timestamptz NOT NULL DEFAULT now()+interval '30 days', response_note text CHECK(response_note IS NULL OR length(response_note)<=1000), handled_by uuid REFERENCES auth.users(id),
 export_until timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz,
 FOREIGN KEY(organization_id,patient_id) REFERENCES hms.patients(organization_id,id)
);
CREATE INDEX privacy_requests_open_idx ON hms.privacy_requests(organization_id,status);
CREATE TABLE hms.privacy_request_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, request_id uuid NOT NULL REFERENCES hms.privacy_requests(id), actor_user_id uuid REFERENCES auth.users(id), event text NOT NULL CHECK(length(event) BETWEEN 2 AND 60),
 from_status text, to_status text, note text CHECK(note IS NULL OR length(note)<=1000), at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hms.retention_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id),
 data_class text NOT NULL CHECK(data_class IN ('clinical_records','prescriptions','documents','financial_records','audit_logs','notifications','consent_records','privacy_requests')),
 retention_years smallint CHECK(retention_years IS NULL OR retention_years BETWEEN 1 AND 100), action_after text NOT NULL DEFAULT 'review' CHECK(action_after IN ('review','archive','anonymise')),
 legal_basis text CHECK(legal_basis IS NULL OR length(legal_basis)<=300), status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved')), approved_by uuid REFERENCES auth.users(id), approved_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,data_class),
 CHECK(status='draft' OR (retention_years IS NOT NULL AND legal_basis IS NOT NULL AND approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE TABLE hms.legal_holds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, patient_id uuid NOT NULL, reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 300), reference text CHECK(reference IS NULL OR length(reference)<=80),
 placed_by uuid NOT NULL REFERENCES auth.users(id), placed_at timestamptz NOT NULL DEFAULT now(), released_by uuid REFERENCES auth.users(id), released_at timestamptz, release_note text CHECK(release_note IS NULL OR length(release_note)<=300),
 FOREIGN KEY(organization_id,patient_id) REFERENCES hms.patients(organization_id,id)
);
CREATE UNIQUE INDEX legal_holds_one_active ON hms.legal_holds(organization_id,patient_id) WHERE released_at IS NULL;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['privacy_requests','privacy_request_events','retention_policies','legal_holds'] LOOP
  EXECUTE format('ALTER TABLE hms.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON hms.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
END $$;
CREATE TRIGGER immutable_privacy_request_events BEFORE UPDATE OR DELETE ON hms.privacy_request_events FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only();
CREATE TRIGGER no_truncate_privacy_request_events BEFORE TRUNCATE ON hms.privacy_request_events FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();
CREATE FUNCTION hms_private.guard_keep_rows() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on %',TG_TABLE_NAME; END; $$;
CREATE TRIGGER no_delete_privacy_requests BEFORE DELETE ON hms.privacy_requests FOR EACH ROW EXECUTE FUNCTION hms_private.guard_keep_rows();
CREATE TRIGGER no_delete_retention_policies BEFORE DELETE ON hms.retention_policies FOR EACH ROW EXECUTE FUNCTION hms_private.guard_keep_rows();
CREATE TRIGGER no_delete_legal_holds BEFORE DELETE ON hms.legal_holds FOR EACH ROW EXECUTE FUNCTION hms_private.guard_keep_rows();

CREATE FUNCTION hms_private.current_notice(p_org uuid) RETURNS hms.privacy_notices LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT n FROM hms.privacy_notices n WHERE n.organization_id=p_org AND n.effective_from<=now() ORDER BY n.effective_from DESC,n.published_at DESC LIMIT 1; $$;

-- Optional purposes are separate from the necessary processing of a hospital visit and can be withdrawn without affecting care.
CREATE FUNCTION hms_private.optional_purposes() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT ARRAY['marketing_communications','feedback_surveys']; $$;

CREATE FUNCTION public.hms_v6_notice_current(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('version',n.version,'title',n.title,'bodyEn',n.body_en,'bodyHi',n.body_hi,'effectiveFrom',n.effective_from)
  FROM hms.organizations o CROSS JOIN LATERAL hms_private.current_notice(o.id) n WHERE o.slug=p_slug AND o.active AND n.id IS NOT NULL),'null'::jsonb); $$;
CREATE FUNCTION public.hms_v6_notice_publish(p_org uuid,p_branch uuid,p_version text,p_title text,p_body_en text,p_body_hi text,p_effective timestamptz) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE nid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.privacy_notices(organization_id,version,title,body_en,body_hi,effective_from,published_by) VALUES(p_org,trim(p_version),trim(p_title),trim(p_body_en),nullif(trim(coalesce(p_body_hi,'')),''),coalesce(p_effective,now()),auth.uid()) RETURNING id INTO nid;
 PERFORM hms_private.v3_audit(p_org,p_branch,'privacy.notice.publish','branch',p_branch);
 RETURN nid;
END; $$;

CREATE FUNCTION hms_private.my_patient(p_slug text) RETURNS TABLE(org uuid,patient uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT o.id,po.patient_id FROM hms.organizations o JOIN hms.patient_owners po ON po.organization_id=o.id WHERE o.slug=p_slug AND o.active AND po.user_id=auth.uid() LIMIT 1; $$;

CREATE FUNCTION public.hms_v6_privacy_state(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid; n hms.privacy_notices; ack text; purposes text[]:=hms_private.optional_purposes();
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 IF pid IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 n:=hms_private.current_notice(org);
 SELECT c.notice_version INTO ack FROM hms.consent_records c WHERE c.organization_id=org AND c.patient_id=pid AND c.purpose='privacy_notice' AND c.status='granted' ORDER BY c.recorded_at DESC LIMIT 1;
 RETURN jsonb_build_object('notice',(CASE WHEN n.id IS NULL THEN NULL ELSE jsonb_build_object('version',n.version,'title',n.title,'bodyEn',n.body_en,'bodyHi',n.body_hi) END),'acknowledgedVersion',ack,'needsAcknowledgement',n.id IS NOT NULL AND ack IS DISTINCT FROM n.version,'language',(SELECT preferred_language FROM hms.patients WHERE id=pid),
  'optional',(SELECT jsonb_agg(jsonb_build_object('purpose',p,'granted',coalesce((SELECT c.status='granted' FROM hms.consent_records c WHERE c.organization_id=org AND c.patient_id=pid AND c.purpose=p ORDER BY c.recorded_at DESC,c.id DESC LIMIT 1),false))) FROM unnest(purposes) p),
  'history',(SELECT coalesce(jsonb_agg(jsonb_build_object('purpose',c.purpose,'version',c.notice_version,'status',c.status,'at',c.recorded_at) ORDER BY c.recorded_at DESC),'[]'::jsonb) FROM (SELECT * FROM hms.consent_records WHERE organization_id=org AND patient_id=pid ORDER BY recorded_at DESC LIMIT 30) c),
  'requests',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'status',r.status,'detail',r.detail,'createdAt',r.created_at,'dueAt',r.due_at,'response',r.response_note,'canDownload',(r.kind IN ('access','export') AND r.status='completed' AND r.export_until>now())) ORDER BY r.created_at DESC),'[]'::jsonb) FROM hms.privacy_requests r WHERE r.organization_id=org AND r.patient_id=pid));
END; $$;
CREATE FUNCTION public.hms_v6_privacy_ack(p_slug text,p_version text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid; n hms.privacy_notices;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 IF pid IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 n:=hms_private.current_notice(org);
 IF n.id IS NULL OR n.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'NOTICE_CHANGED'; END IF;
 INSERT INTO hms.consent_records(organization_id,patient_id,purpose,notice_version,status,recorded_by) VALUES(org,pid,'privacy_notice',n.version,'granted',auth.uid());
END; $$;
CREATE FUNCTION public.hms_v6_consent_set(p_slug text,p_purpose text,p_granted boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid; n hms.privacy_notices;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 IF pid IS NULL OR p_granted IS NULL OR NOT (p_purpose=ANY(hms_private.optional_purposes())) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 n:=hms_private.current_notice(org);
 INSERT INTO hms.consent_records(organization_id,patient_id,purpose,notice_version,status,recorded_by) VALUES(org,pid,p_purpose,coalesce(n.version,'none'),(CASE WHEN p_granted THEN 'granted' ELSE 'withdrawn' END),auth.uid());
END; $$;
CREATE FUNCTION public.hms_v6_language_set(p_slug text,p_language text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 IF pid IS NULL OR p_language NOT IN ('en','hi') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.patients SET preferred_language=p_language WHERE id=pid;
END; $$;

CREATE FUNCTION public.hms_v6_request_create(p_slug text,p_kind text,p_detail text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid; rid uuid;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 IF pid IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('access','correction','export','erasure_review','restriction','grievance','consent_withdrawal') OR p_detail IS NULL OR length(trim(p_detail)) NOT BETWEEN 3 AND 1000 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF (SELECT count(*) FROM hms.privacy_requests WHERE patient_id=pid AND status IN ('received','in_review'))>=5 THEN RAISE EXCEPTION 'REQUEST_LIMIT'; END IF;
 INSERT INTO hms.privacy_requests(organization_id,patient_id,requested_by,kind,detail) VALUES(org,pid,auth.uid(),p_kind,trim(p_detail)) RETURNING id INTO rid;
 INSERT INTO hms.privacy_request_events(request_id,actor_user_id,event,to_status) VALUES(rid,auth.uid(),'created','received');
 RETURN rid;
END; $$;
CREATE FUNCTION public.hms_v6_request_withdraw(p_slug text,p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid; old text;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 SELECT status INTO old FROM hms.privacy_requests WHERE id=p_id AND patient_id=pid FOR UPDATE;
 IF pid IS NULL OR old IS NULL OR old NOT IN ('received','in_review') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 UPDATE hms.privacy_requests SET status='withdrawn',closed_at=now(),updated_at=now() WHERE id=p_id;
 INSERT INTO hms.privacy_request_events(request_id,actor_user_id,event,from_status,to_status) VALUES(p_id,auth.uid(),'withdrawn',old,'withdrawn');
END; $$;

-- Staff: administrators see the work queue WITHOUT patient names; only the records custodian sees who the patient is.
CREATE FUNCTION public.hms_v6_requests(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE names boolean;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'privacy.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 names:=hms_private.staff_permission(p_org,p_branch,'records.custodian');
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC),'[]'::jsonb) FROM (
  SELECT r.id,r.kind,r.status,r.detail,r.created_at AS "createdAt",r.due_at AS "dueAt",(r.status IN ('received','in_review') AND r.due_at<now()) AS overdue,r.response_note AS response,p.mrn,(CASE WHEN names THEN p.full_name ELSE NULL END) AS name,
   EXISTS(SELECT 1 FROM hms.legal_holds h WHERE h.patient_id=r.patient_id AND h.released_at IS NULL) AS "onHold",
   (SELECT coalesce(jsonb_agg(jsonb_build_object('event',e.event,'from',e.from_status,'to',e.to_status,'note',e.note,'at',e.at) ORDER BY e.at),'[]'::jsonb) FROM hms.privacy_request_events e WHERE e.request_id=r.id) AS events
  FROM hms.privacy_requests r JOIN hms.patients p ON p.id=r.patient_id WHERE r.organization_id=p_org AND EXISTS(SELECT 1 FROM hms.patient_branches pb WHERE pb.patient_id=p.id AND pb.branch_id=p_branch) ORDER BY r.created_at DESC LIMIT 200) x);
END; $$;
CREATE FUNCTION public.hms_v6_request_update(p_org uuid,p_branch uuid,p_id uuid,p_status text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.privacy_requests%ROWTYPE; note text:=nullif(trim(coalesce(p_note,'')),'');
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'privacy.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO r FROM hms.privacy_requests WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND OR p_status NOT IN ('in_review','completed','rejected') OR NOT (
   (r.status='received' AND p_status IN ('in_review','rejected','completed')) OR (r.status='in_review' AND p_status IN ('completed','rejected'))) THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF p_status IN ('completed','rejected') AND (note IS NULL OR length(note)<3) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_status='completed' AND r.kind='erasure_review' AND EXISTS(SELECT 1 FROM hms.legal_holds h WHERE h.patient_id=r.patient_id AND h.released_at IS NULL) AND note NOT ILIKE '%hold%' THEN RAISE EXCEPTION 'LEGAL_HOLD'; END IF;
 UPDATE hms.privacy_requests SET status=p_status,response_note=coalesce(note,response_note),handled_by=auth.uid(),updated_at=now(),
  closed_at=(CASE WHEN p_status IN ('completed','rejected') THEN now() ELSE closed_at END),export_until=(CASE WHEN p_status='completed' AND r.kind IN ('access','export') THEN now()+interval '14 days' ELSE export_until END) WHERE id=r.id;
 INSERT INTO hms.privacy_request_events(request_id,actor_user_id,event,from_status,to_status,note) VALUES(r.id,auth.uid(),'status',r.status,p_status,note);
 PERFORM hms_private.v3_audit(p_org,p_branch,'privacy.request.'||p_status,'patient',r.patient_id);
 RETURN jsonb_build_object('ok',true);
END; $$;

-- The data package for an access/export request: the patient's own information only, built when asked for, never stored.
CREATE FUNCTION hms_private.patient_package(p_org uuid,p_patient uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('generatedAt',now(),
  'profile',(SELECT jsonb_build_object('name',p.full_name,'mrn',p.mrn,'birthDate',p.birth_date,'sex',p.gender,'address',p.address,'emergencyContact',p.emergency_contact_name,'emergencyPhone',p.emergency_contact_phone,'language',p.preferred_language) FROM hms.patients p WHERE p.id=p_patient AND p.organization_id=p_org),
  'contacts',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'value',c.contact_value)),'[]'::jsonb) FROM hms.patient_contacts c WHERE c.patient_id=p_patient),
  'appointments',(SELECT coalesce(jsonb_agg(jsonb_build_object('reference',a.reference,'status',a.status,'source',a.source,'doctor',d.display_name,'startsAt',s.starts_at) ORDER BY s.starts_at DESC),'[]'::jsonb) FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id JOIN hms.doctors d ON d.id=a.doctor_id WHERE a.patient_id=p_patient AND a.organization_id=p_org),
  'invoices',(SELECT coalesce(jsonb_agg(jsonb_build_object('number',i.invoice_number,'status',i.status,'issuedAt',i.issued_at,'netPaise',hms_private.invoice_money(i.id)->'netPaise','receivedPaise',hms_private.invoice_money(i.id)->'receivedPaise')),'[]'::jsonb) FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE a.patient_id=p_patient AND i.organization_id=p_org),
  'prescriptions',(SELECT coalesce(jsonb_agg(jsonb_build_object('version',r.version,'status',r.status,'issuedAt',r.signed_at,'doctor',r.doctor_name_snapshot,'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('medicine',pi.medication_name,'dose',pi.dose_text,'frequency',pi.frequency_text,'duration',pi.duration_text,'instructions',pi.instructions)),'[]'::jsonb) FROM hms.prescription_items pi WHERE pi.prescription_id=r.id))),'[]'::jsonb)
     FROM hms.prescriptions r JOIN hms.encounters e ON e.id=r.encounter_id JOIN hms.appointments a ON a.id=e.appointment_id WHERE a.patient_id=p_patient AND a.organization_id=p_org AND r.release_to_patient),
  'documents',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',d.original_name,'category',d.category,'source',d.source_name,'documentDate',d.document_date,'releasedAt',d.released_at)),'[]'::jsonb) FROM hms.patient_documents d WHERE d.patient_id=p_patient AND d.organization_id=p_org AND d.lifecycle='released'),
  'consents',(SELECT coalesce(jsonb_agg(jsonb_build_object('purpose',c.purpose,'version',c.notice_version,'status',c.status,'at',c.recorded_at) ORDER BY c.recorded_at),'[]'::jsonb) FROM hms.consent_records c WHERE c.patient_id=p_patient AND c.organization_id=p_org)); $$;
CREATE FUNCTION public.hms_v6_request_export(p_org uuid,p_branch uuid,p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.privacy_requests%ROWTYPE;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'privacy.manage') AND hms_private.staff_permission(p_org,p_branch,'records.custodian')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO r FROM hms.privacy_requests WHERE id=p_id AND organization_id=p_org;
 IF NOT FOUND OR r.kind NOT IN ('access','export') OR r.status NOT IN ('in_review','completed') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'privacy.export','patient',r.patient_id);
 RETURN hms_private.patient_package(p_org,r.patient_id);
END; $$;
CREATE FUNCTION public.hms_v6_my_export(p_slug text,p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; pid uuid; r hms.privacy_requests%ROWTYPE;
BEGIN
 SELECT m.org,m.patient INTO org,pid FROM hms_private.my_patient(p_slug) m;
 SELECT * INTO r FROM hms.privacy_requests WHERE id=p_id AND patient_id=pid;
 IF pid IS NULL OR NOT FOUND OR r.kind NOT IN ('access','export') OR r.status<>'completed' OR r.export_until IS NULL OR r.export_until<=now() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.privacy_request_events(request_id,actor_user_id,event) VALUES(r.id,auth.uid(),'downloaded');
 RETURN hms_private.patient_package(org,pid);
END; $$;

-- Retention and holds: configuration and records only. No job reads these to delete anything.
CREATE FUNCTION public.hms_v6_retention(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'privacy.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN jsonb_build_object('policies',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'dataClass',data_class,'retentionYears',retention_years,'actionAfter',action_after,'legalBasis',legal_basis,'status',status,'approvedAt',approved_at) ORDER BY data_class),'[]'::jsonb) FROM hms.retention_policies WHERE organization_id=p_org),
  'holds',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.id,'mrn',p.mrn,'reason',h.reason,'reference',h.reference,'placedAt',h.placed_at,'releasedAt',h.released_at) ORDER BY h.placed_at DESC),'[]'::jsonb) FROM hms.legal_holds h JOIN hms.patients p ON p.id=h.patient_id WHERE h.organization_id=p_org));
END; $$;
CREATE FUNCTION public.hms_v6_retention_save(p_org uuid,p_branch uuid,p_class text,p_years smallint,p_action text,p_basis text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'privacy.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.retention_policies(organization_id,data_class,retention_years,action_after,legal_basis,status) VALUES(p_org,p_class,p_years,coalesce(p_action,'review'),nullif(trim(coalesce(p_basis,'')),''),'draft')
 ON CONFLICT(organization_id,data_class) DO UPDATE SET retention_years=EXCLUDED.retention_years,action_after=EXCLUDED.action_after,legal_basis=EXCLUDED.legal_basis,status='draft',approved_by=NULL,approved_at=NULL,updated_at=now();
 PERFORM hms_private.v3_audit(p_org,p_branch,'retention.draft','branch',p_branch);
END; $$;
CREATE FUNCTION public.hms_v6_retention_approve(p_org uuid,p_branch uuid,p_class text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.retention_policies SET status='approved',approved_by=auth.uid(),approved_at=now(),updated_at=now() WHERE organization_id=p_org AND data_class=p_class AND status='draft' AND retention_years IS NOT NULL AND legal_basis IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'retention.approve','branch',p_branch);
END; $$;
CREATE FUNCTION public.hms_v6_hold_place(p_org uuid,p_branch uuid,p_mrn text,p_reason text,p_reference text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE pid uuid; hid uuid;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'privacy.manage') AND hms_private.staff_permission(p_org,p_branch,'records.custodian')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT p.id INTO pid FROM hms.patients p WHERE p.organization_id=p_org AND upper(p.mrn)=upper(trim(p_mrn)) AND EXISTS(SELECT 1 FROM hms.patient_branches pb WHERE pb.patient_id=p.id AND pb.branch_id=p_branch);
 IF pid IS NULL OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 INSERT INTO hms.legal_holds(organization_id,patient_id,reason,reference,placed_by) VALUES(p_org,pid,trim(p_reason),nullif(trim(coalesce(p_reference,'')),''),auth.uid()) RETURNING id INTO hid;
 PERFORM hms_private.v3_audit(p_org,p_branch,'legal_hold.place','patient',pid);
 RETURN hid;
END; $$;
CREATE FUNCTION public.hms_v6_hold_release(p_org uuid,p_branch uuid,p_id uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'privacy.manage') AND hms_private.staff_permission(p_org,p_branch,'records.custodian')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.legal_holds SET released_at=now(),released_by=auth.uid(),release_note=trim(p_note) WHERE id=p_id AND organization_id=p_org AND released_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'legal_hold.release','branch',p_branch);
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_v6_document_add(uuid,text,text,bigint,text,text,text,date),public.hms_v6_documents(uuid),public.hms_v6_document_move(uuid,text,text),public.hms_v6_my_documents(text),
 public.hms_v6_notice_current(text),public.hms_v6_notice_publish(uuid,uuid,text,text,text,text,timestamptz),public.hms_v6_privacy_state(text),public.hms_v6_privacy_ack(text,text),public.hms_v6_consent_set(text,text,boolean),
 public.hms_v6_language_set(text,text),public.hms_v6_request_create(text,text,text),public.hms_v6_request_withdraw(text,uuid),public.hms_v6_requests(uuid,uuid),public.hms_v6_request_update(uuid,uuid,uuid,text,text),
 public.hms_v6_request_export(uuid,uuid,uuid),public.hms_v6_my_export(text,uuid),public.hms_v6_retention(uuid,uuid),public.hms_v6_retention_save(uuid,uuid,text,smallint,text,text),public.hms_v6_retention_approve(uuid,uuid,text),
 public.hms_v6_hold_place(uuid,uuid,text,text,text),public.hms_v6_hold_release(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_documents(uuid),public.hms_v6_document_move(uuid,text,text),public.hms_v6_my_documents(text),public.hms_v6_notice_publish(uuid,uuid,text,text,text,text,timestamptz),
 public.hms_v6_privacy_state(text),public.hms_v6_privacy_ack(text,text),public.hms_v6_consent_set(text,text,boolean),public.hms_v6_language_set(text,text),public.hms_v6_request_create(text,text,text),public.hms_v6_request_withdraw(text,uuid),
 public.hms_v6_requests(uuid,uuid),public.hms_v6_request_update(uuid,uuid,uuid,text,text),public.hms_v6_request_export(uuid,uuid,uuid),public.hms_v6_my_export(text,uuid),public.hms_v6_retention(uuid,uuid),
 public.hms_v6_retention_save(uuid,uuid,text,smallint,text,text),public.hms_v6_retention_approve(uuid,uuid,text),public.hms_v6_hold_place(uuid,uuid,text,text,text),public.hms_v6_hold_release(uuid,uuid,uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_notice_current(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_document_add(uuid,text,text,bigint,text,text,text,date) TO service_role;
COMMIT;
