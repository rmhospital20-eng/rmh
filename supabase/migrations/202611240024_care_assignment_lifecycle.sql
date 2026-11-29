BEGIN;
-- Phase 1B.5: care-assignment lifecycle (ADR report 3). Specification and access matrix:
--   docs/audits/2026-11-28-phase-1b/09-care-assignment-lifecycle-and-access-matrix.md
--
-- POLICY (provisional; the continuing-care value needs clinical-lead approval before real patient use)
--   pending     confirmed booking. SCHEDULING information only. No chart access. (Today a confirmed booking already gives
--               chart access: that is the gap this migration closes.)
--   active      verified check-in, or an explicitly approved, time-limited pre-visit review. Expires (active_access_hours).
--   continuing  after a FINALISED consultation, for continuing_care_days (default 90). Entered only through the private
--               transition hms_private.care_start_continuing(), which Phase 1C's finalisation will call. Nothing in this
--               migration marks any encounter signed.
--   expired     derived: an active/continuing window that has ended. Denied everywhere, including the doctor's own drafts.
--   revoked     explicit (treating doctor for their own assignment, medical-records custodian, or administrator - the
--               administrator without chart visibility) or by cancellation. Effective on the very next call.
--   Viewing a chart NEVER extends access. Renewal needs the custodian, a reason, an expiry and a scope.
-- EXISTING DATA: no historical assignment is granted anything. Every existing row becomes 'pending' (no chart access)
--   EXCEPT a relationship whose patient is checked in or in consultation with that doctor RIGHT NOW (a live visit); that one
--   becomes 'active' for active_access_hours so a consultation in progress is not cut off by the upgrade.

-- ---------------------------------------------------------------------------------------------- policy columns
ALTER TABLE hms.security_policy
 ADD COLUMN continuing_care_days integer NOT NULL DEFAULT 90 CHECK(continuing_care_days BETWEEN 1 AND 365),
 ADD COLUMN active_access_hours integer NOT NULL DEFAULT 48 CHECK(active_access_hours BETWEEN 1 AND 168);
CREATE OR REPLACE FUNCTION hms_private.policy_value(p_org uuid,p_key text) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v integer;
BEGIN
 IF p_key='recent_mfa_seconds' THEN SELECT recent_mfa_seconds INTO v FROM hms.security_policy WHERE organization_id=p_org; RETURN coalesce(v,600); END IF;
 IF p_key='invite_ttl_hours' THEN SELECT invite_ttl_hours INTO v FROM hms.security_policy WHERE organization_id=p_org; RETURN coalesce(v,72); END IF;
 IF p_key='confirm_code_ttl_minutes' THEN SELECT confirm_code_ttl_minutes INTO v FROM hms.security_policy WHERE organization_id=p_org; RETURN coalesce(v,15); END IF;
 IF p_key='continuing_care_days' THEN SELECT continuing_care_days INTO v FROM hms.security_policy WHERE organization_id=p_org; RETURN coalesce(v,90); END IF;
 IF p_key='active_access_hours' THEN SELECT active_access_hours INTO v FROM hms.security_policy WHERE organization_id=p_org; RETURN coalesce(v,48); END IF;
 RETURN NULL;
END; $$;
CREATE OR REPLACE FUNCTION hms_private.sensitive_permission(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT p = ANY(ARRAY['refunds.approve','roles.manage','users.manage','settings.manage','records.custodian']); $$;

-- ----------------------------------------------------------------------------------------------- table changes
ALTER TABLE hms.care_assignments
 ADD COLUMN phase text NOT NULL DEFAULT 'pending' CHECK(phase IN ('pending','active','continuing')),
 ADD COLUMN source_appointment_id uuid,
 ADD COLUMN activated_at timestamptz,
 ADD COLUMN access_expires_at timestamptz,
 ADD COLUMN revoke_kind text CHECK(revoke_kind IN ('cancellation','explicit')),
 ADD COLUMN revoked_by uuid,
 ADD COLUMN revoke_reason text CHECK(revoke_reason IS NULL OR length(revoke_reason) BETWEEN 3 AND 200),
 ADD CHECK(phase='pending' OR access_expires_at IS NOT NULL);
-- (CHECK above is added NOT VALID-safe: existing rows are all 'pending'.)

CREATE TABLE hms.care_assignment_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 assignment_id uuid NOT NULL REFERENCES hms.care_assignments(id),
 organization_id uuid NOT NULL, branch_id uuid NOT NULL,
 event text NOT NULL CHECK(event IN ('created','activated','previsit_granted','continuing_started','renewed','revoked','correction_authorized')),
 actor_user_id uuid, reason text CHECK(reason IS NULL OR length(reason) BETWEEN 3 AND 200),
 scope text CHECK(scope IS NULL OR scope IN ('check_in','pre_visit','continuing_care','correction','finalised')),
 expires_at timestamptz, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX care_assignment_events_assignment ON hms.care_assignment_events(assignment_id,id);
ALTER TABLE hms.care_assignment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.care_assignment_events FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_care_assignment_events BEFORE UPDATE OR DELETE ON hms.care_assignment_events FOR EACH ROW EXECUTE FUNCTION hms_private.deny_change();
CREATE TRIGGER no_truncate_care_assignment_events BEFORE TRUNCATE ON hms.care_assignment_events FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();
CREATE TRIGGER no_truncate_care_assignments BEFORE TRUNCATE ON hms.care_assignments FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();
CREATE TRIGGER immutable_care_assignments_delete BEFORE DELETE ON hms.care_assignments FOR EACH ROW EXECUTE FUNCTION hms_private.deny_change();

CREATE FUNCTION hms_private.care_event(p_assignment uuid,p_event text,p_actor uuid,p_reason text,p_scope text,p_expires timestamptz) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ca hms.care_assignments%ROWTYPE;
BEGIN
 SELECT * INTO ca FROM hms.care_assignments WHERE id=p_assignment;
 INSERT INTO hms.care_assignment_events(assignment_id,organization_id,branch_id,event,actor_user_id,reason,scope,expires_at) VALUES(ca.id,ca.organization_id,ca.branch_id,p_event,p_actor,p_reason,p_scope,p_expires);
END; $$;

-- Conversion of existing rows (see header): historical = pending; a live visit = active for the active window.
UPDATE hms.care_assignments ca SET phase='active',activated_at=now(),access_expires_at=now()+make_interval(hours=>hms_private.policy_value(ca.organization_id,'active_access_hours'))
 WHERE ca.revoked_at IS NULL AND EXISTS(SELECT 1 FROM hms.appointments a WHERE a.organization_id=ca.organization_id AND a.branch_id=ca.branch_id AND a.patient_id=ca.patient_id AND a.doctor_id=ca.doctor_id AND a.status IN ('checked_in','in_consultation'));
UPDATE hms.care_assignments SET revoke_kind='cancellation' WHERE revoked_at IS NOT NULL AND revoke_kind IS NULL;
INSERT INTO hms.care_assignment_events(assignment_id,organization_id,branch_id,event,scope,expires_at)
 SELECT id,organization_id,branch_id,'created',NULL,NULL FROM hms.care_assignments;

-- ----------------------------------------------------------------------------------------------- state and access
CREATE FUNCTION hms_private.care_state(p_revoked timestamptz,p_phase text,p_expires timestamptz) RETURNS text LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
 IF p_revoked IS NOT NULL THEN RETURN 'revoked'; END IF;
 IF p_phase='pending' THEN RETURN 'pending'; END IF;
 IF p_expires IS NULL OR p_expires<=now() THEN RETURN 'expired'; END IF;
 RETURN p_phase;
END; $$;

-- THE choke point for every doctor chart read (history, search, documents, drafts, prescribing context, direct RPCs).
-- Only 'active' and 'continuing' relationships that are unexpired and unrevoked qualify; pending never does.
CREATE OR REPLACE FUNCTION hms_private.has_care_assignment(p_org uuid,p_branch uuid,p_patient uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM hms.care_assignments ca WHERE ca.organization_id=p_org AND ca.branch_id=p_branch AND ca.patient_id=p_patient
  AND ca.revoked_at IS NULL AND ca.phase IN ('active','continuing') AND ca.access_expires_at>now() AND hms_private.is_assigned_doctor(p_org,p_branch,ca.doctor_id)); $$;

-- Row-level rules: identity never changes, a revocation is final, phases move forward only, and the old cancellation code
-- (which sets revoked_at directly) is classified and can never end a valid continuing-care relationship.
CREATE FUNCTION hms_private.guard_care_assignments() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (to_jsonb(NEW)-'phase'-'activated_at'-'access_expires_at'-'revoked_at'-'revoke_kind'-'revoked_by'-'revoke_reason') IS DISTINCT FROM (to_jsonb(OLD)-'phase'-'activated_at'-'access_expires_at'-'revoked_at'-'revoke_kind'-'revoked_by'-'revoke_reason') THEN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: care assignment identity cannot change'; END IF;
 IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at OR NEW.phase IS DISTINCT FROM OLD.phase OR NEW.access_expires_at IS DISTINCT FROM OLD.access_expires_at) THEN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: a revoked care assignment stays revoked'; END IF;
 IF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL AND NEW.revoke_kind IS NULL THEN
  -- legacy cancellation path: it must not end a continuing-care relationship that is still valid
  IF OLD.phase='continuing' AND OLD.access_expires_at>now() THEN NEW.revoked_at:=NULL;
  ELSE NEW.revoke_kind:='cancellation'; END IF;
 END IF;
 IF NEW.phase IS DISTINCT FROM OLD.phase AND NOT ((OLD.phase='pending' AND NEW.phase='active') OR (OLD.phase='active' AND NEW.phase='continuing') OR (OLD.phase='continuing' AND NEW.phase='active')) THEN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: care assignment phase cannot move from % to %',OLD.phase,NEW.phase; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_care_assignments BEFORE UPDATE ON hms.care_assignments FOR EACH ROW EXECUTE FUNCTION hms_private.guard_care_assignments();

-- A confirmed booking creates (or keeps) a PENDING relationship, unless an explicit revocation was made after that
-- appointment was booked: a delayed event for an old appointment must not recreate access that someone revoked.
CREATE OR REPLACE FUNCTION hms_private.confirm_care(p_appointment uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; new_id uuid;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_appointment AND status='confirmed';
 IF NOT FOUND THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM hms.care_assignments r WHERE r.organization_id=a.organization_id AND r.branch_id=a.branch_id AND r.patient_id=a.patient_id AND r.doctor_id=a.doctor_id AND r.revoke_kind='explicit' AND r.revoked_at>=a.created_at) THEN RETURN; END IF;
 INSERT INTO hms.care_assignments(organization_id,branch_id,patient_id,doctor_id,source_appointment_id) VALUES(a.organization_id,a.branch_id,a.patient_id,a.doctor_id,a.id)
  ON CONFLICT(organization_id,branch_id,patient_id,doctor_id) WHERE revoked_at IS NULL DO NOTHING RETURNING care_assignments.id INTO new_id;
 IF new_id IS NOT NULL THEN PERFORM hms_private.care_event(new_id,'created',NULL,NULL,NULL,NULL); END IF;
END; $$;

-- Verified check-in (the reception status change) activates the pending relationship of THIS appointment's doctor and patient.
CREATE FUNCTION hms_private.activate_care_on_check_in() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record; hrs integer;
BEGIN
 IF NEW.status<>'checked_in' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM hms.care_assignments x WHERE x.organization_id=NEW.organization_id AND x.branch_id=NEW.branch_id AND x.patient_id=NEW.patient_id AND x.doctor_id=NEW.doctor_id AND x.revoke_kind='explicit' AND x.revoked_at>=NEW.created_at) THEN RETURN NEW; END IF;
 hrs:=hms_private.policy_value(NEW.organization_id,'active_access_hours');
 FOR r IN SELECT id,phase FROM hms.care_assignments WHERE organization_id=NEW.organization_id AND branch_id=NEW.branch_id AND patient_id=NEW.patient_id AND doctor_id=NEW.doctor_id AND revoked_at IS NULL AND phase='pending' FOR UPDATE LOOP
  UPDATE hms.care_assignments SET phase='active',activated_at=now(),access_expires_at=now()+make_interval(hours=>hrs) WHERE id=r.id;
  PERFORM hms_private.care_event(r.id,'activated',auth.uid(),NULL,'check_in',now()+make_interval(hours=>hrs));
 END LOOP;
 RETURN NEW;
END; $$;
CREATE TRIGGER activate_care_on_check_in AFTER UPDATE OF status ON hms.appointments FOR EACH ROW EXECUTE FUNCTION hms_private.activate_care_on_check_in();

-- The private transition Phase 1C's finalisation calls. Not callable through the API. Never marks an encounter signed.
CREATE FUNCTION hms_private.care_start_continuing(p_appointment uuid,p_finalised_at timestamptz DEFAULT now()) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; ca hms.care_assignments%ROWTYPE; days integer; exp timestamptz;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_appointment;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 SELECT * INTO ca FROM hms.care_assignments WHERE organization_id=a.organization_id AND branch_id=a.branch_id AND patient_id=a.patient_id AND doctor_id=a.doctor_id AND revoked_at IS NULL AND phase IN ('active','continuing') FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF; -- pending (never checked in) or revoked: finalisation does not create access
 days:=hms_private.policy_value(a.organization_id,'continuing_care_days');
 exp:=p_finalised_at+make_interval(days=>days);
 UPDATE hms.care_assignments SET phase='continuing',access_expires_at=greatest(exp,coalesce(access_expires_at,exp)) WHERE id=ca.id;
 PERFORM hms_private.care_event(ca.id,'continuing_started',NULL,NULL,'finalised',greatest(exp,coalesce(ca.access_expires_at,exp)));
 RETURN ca.id;
END; $$;

-- ---------------------------------------------------------------------------------------- patient access recording
-- Log only (no patient screen yet): who read a chart and when, never what. Every read RPC passes through this gate.
CREATE OR REPLACE FUNCTION hms_private.v3_clinical_access(p_id uuid,p_write boolean) RETURNS hms.appointments LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_id;
 IF NOT FOUND OR NOT hms_private.staff_permission(a.organization_id,a.branch_id,CASE WHEN p_write THEN 'clinical.assigned.write' ELSE 'clinical.assigned.read' END) OR NOT hms_private.is_assigned_doctor(a.organization_id,a.branch_id,a.doctor_id) OR NOT hms_private.has_care_assignment(a.organization_id,a.branch_id,a.patient_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT p_write THEN PERFORM hms_private.v3_audit(a.organization_id,a.branch_id,'chart.read','patient',a.patient_id); END IF;
 RETURN a;
END; $$;

-- ------------------------------------------------------------------------------------------- public functions
CREATE FUNCTION public.hms_v5_care_list(p_org uuid,p_branch uuid,p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE custodian boolean; admin boolean;
BEGIN
 custodian:=hms_private.staff_permission(p_org,p_branch,'records.custodian');
 admin:=hms_private.staff_permission(p_org,p_branch,'users.manage');
 IF NOT (custodian OR admin) THEN RETURN hms_private.deny_response(p_org,p_branch,'care.list.denied','care_assignment',NULL); END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN p_limit:=100; END IF;
 -- No clinical content. The patient's MRN is shown to the custodian only; the administrator sees opaque ids (revocation without chart visibility).
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."grantedAt" DESC),'[]'::jsonb) FROM (
  SELECT ca.id,d.display_name AS doctor,hms_private.care_state(ca.revoked_at,ca.phase,ca.access_expires_at) AS state,ca.granted_at AS "grantedAt",ca.activated_at AS "activatedAt",
   ca.access_expires_at AS "accessExpiresAt",ca.revoked_at AS "revokedAt",ca.revoke_kind AS "revokeKind",
   (SELECT p.mrn FROM hms.patients p WHERE p.id=ca.patient_id AND custodian) AS mrn
  FROM hms.care_assignments ca JOIN hms.doctors d ON d.id=ca.doctor_id WHERE ca.organization_id=p_org AND ca.branch_id=p_branch ORDER BY ca.granted_at DESC LIMIT p_limit) q);
END; $$;

CREATE FUNCTION public.hms_v5_care_revoke(p_org uuid,p_branch uuid,p_assignment uuid,p_reason text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ca hms.care_assignments%ROWTYPE; treating boolean:=false; custodian boolean; admin boolean;
BEGIN
 SELECT * INTO ca FROM hms.care_assignments WHERE id=p_assignment AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 custodian:=hms_private.staff_permission(p_org,p_branch,'records.custodian');
 admin:=hms_private.staff_permission(p_org,p_branch,'users.manage');
 IF FOUND THEN treating:=hms_private.staff_permission(p_org,p_branch,'clinical.assigned.read') AND hms_private.is_assigned_doctor(p_org,p_branch,ca.doctor_id); END IF;
 IF NOT FOUND OR NOT (treating OR custodian OR admin) THEN RETURN hms_private.deny_response(p_org,p_branch,'care.revoke.denied','care_assignment',p_assignment); END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF ca.revoked_at IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'already',true); END IF;
 UPDATE hms.care_assignments SET revoked_at=now(),revoke_kind='explicit',revoked_by=auth.uid(),revoke_reason=trim(p_reason) WHERE id=ca.id;
 PERFORM hms_private.care_event(ca.id,'revoked',auth.uid(),trim(p_reason),NULL,NULL);
 PERFORM hms_private.v3_audit(p_org,p_branch,'care.revoke','care_assignment',ca.id);
 PERFORM hms_private.sec_event('care.revoked',auth.uid(),NULL,p_org,p_branch,'success',p_correlation);
 RETURN jsonb_build_object('ok',true);
END; $$;

-- Renewal: custodian only; reason, scope and expiry mandatory; a revoked relationship is not renewable (a new booking starts a new one).
CREATE FUNCTION public.hms_v5_care_renew(p_org uuid,p_branch uuid,p_assignment uuid,p_reason text,p_scope text,p_days integer,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ca hms.care_assignments%ROWTYPE; exp timestamptz; maxd integer; newphase text; ev text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'records.custodian') THEN RETURN hms_private.deny_response(p_org,p_branch,'care.renew.denied','care_assignment',p_assignment); END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 OR p_scope IS NULL OR p_scope NOT IN ('continuing_care','correction') OR p_days IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 maxd:=180; newphase:='continuing'; ev:='renewed';
 IF p_scope='correction' THEN maxd:=7; newphase:='active'; ev:='correction_authorized'; END IF;
 IF p_days NOT BETWEEN 1 AND maxd THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO ca FROM hms.care_assignments WHERE id=p_assignment AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF ca.revoked_at IS NOT NULL OR ca.phase='pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF; -- pending is for pre-visit grants, never renewal
 exp:=now()+make_interval(days=>p_days);
 UPDATE hms.care_assignments SET phase=newphase,access_expires_at=exp WHERE id=ca.id;
 PERFORM hms_private.care_event(ca.id,ev,auth.uid(),trim(p_reason),p_scope,exp);
 PERFORM hms_private.v3_audit(p_org,p_branch,'care.renew','care_assignment',ca.id);
 PERFORM hms_private.sec_event('care.renewed',auth.uid(),NULL,p_org,p_branch,'success',p_correlation,jsonb_build_object('scope',p_scope,'days',p_days));
 RETURN jsonb_build_object('ok',true,'accessExpiresAt',exp);
END; $$;

-- Pre-visit clinical review: explicit, justified, time-limited, custodian-approved, for a PENDING relationship only.
CREATE FUNCTION public.hms_v5_care_previsit(p_org uuid,p_branch uuid,p_assignment uuid,p_reason text,p_hours integer,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ca hms.care_assignments%ROWTYPE; exp timestamptz;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'records.custodian') THEN RETURN hms_private.deny_response(p_org,p_branch,'care.previsit.denied','care_assignment',p_assignment); END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 OR p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 72 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO ca FROM hms.care_assignments WHERE id=p_assignment AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF ca.revoked_at IS NOT NULL OR ca.phase<>'pending' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 exp:=now()+make_interval(hours=>p_hours);
 UPDATE hms.care_assignments SET phase='active',activated_at=now(),access_expires_at=exp WHERE id=ca.id;
 PERFORM hms_private.care_event(ca.id,'previsit_granted',auth.uid(),trim(p_reason),'pre_visit',exp);
 PERFORM hms_private.v3_audit(p_org,p_branch,'care.previsit','care_assignment',ca.id);
 PERFORM hms_private.sec_event('care.previsit_granted',auth.uid(),NULL,p_org,p_branch,'success',p_correlation,jsonb_build_object('hours',p_hours));
 RETURN jsonb_build_object('ok',true,'accessExpiresAt',exp);
END; $$;

-- The two windows are configurable ONLY here: settings.manage + recent TOTP, bounded, and every change is a security event
-- carrying the old and new values.
CREATE FUNCTION public.hms_v5_care_policy_set(p_org uuid,p_branch uuid,p_continuing_days integer,p_active_hours integer,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE od integer; oh integer;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RETURN hms_private.deny_response(p_org,p_branch,'care.policy.denied','policy',NULL); END IF;
 IF p_continuing_days IS NULL OR p_continuing_days NOT BETWEEN 1 AND 365 OR p_active_hours IS NULL OR p_active_hours NOT BETWEEN 1 AND 168 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 od:=hms_private.policy_value(p_org,'continuing_care_days'); oh:=hms_private.policy_value(p_org,'active_access_hours');
 INSERT INTO hms.security_policy(organization_id,continuing_care_days,active_access_hours) VALUES(p_org,p_continuing_days,p_active_hours)
  ON CONFLICT(organization_id) DO UPDATE SET continuing_care_days=excluded.continuing_care_days,active_access_hours=excluded.active_access_hours,updated_at=now();
 PERFORM hms_private.sec_event('policy.care_windows_changed',auth.uid(),NULL,p_org,p_branch,'success',p_correlation,
  jsonb_build_object('old_continuing_days',od,'new_continuing_days',p_continuing_days,'old_active_hours',oh,'new_active_hours',p_active_hours));
 RETURN jsonb_build_object('ok',true,'continuingDays',p_continuing_days,'activeHours',p_active_hours);
END; $$;

-- --------------------------------------------------------------------------------------------- grants
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hms_v5_care_list(uuid,uuid,integer),public.hms_v5_care_revoke(uuid,uuid,uuid,text,uuid),public.hms_v5_care_renew(uuid,uuid,uuid,text,text,integer,uuid),
 public.hms_v5_care_previsit(uuid,uuid,uuid,text,integer,uuid),public.hms_v5_care_policy_set(uuid,uuid,integer,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v5_care_list(uuid,uuid,integer),public.hms_v5_care_revoke(uuid,uuid,uuid,text,uuid),public.hms_v5_care_renew(uuid,uuid,uuid,text,text,integer,uuid),
 public.hms_v5_care_previsit(uuid,uuid,uuid,text,integer,uuid),public.hms_v5_care_policy_set(uuid,uuid,integer,integer,uuid) TO authenticated;
COMMIT;
