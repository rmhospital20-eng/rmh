BEGIN;
-- Phase 1B.1: residual authentication and authorization gaps left by Phase 1A (reports 10, findings 1/4/5/6).
-- Append-only and backward compatible except where a service-only function is replaced (listed below).
--
-- 1. Service-mediated operations (document upload, paper-prescription upload, staff invitation) no longer trust a
--    caller-supplied actor id. The initiating USER session first obtains a short-lived, single-use operation grant
--    (HMS: hms.operation_grants) from a function that runs the full staff gate. The service-only "add" function
--    consumes the grant and re-validates, at consumption time, that the SAME session is still live, AAL2, reached with
--    an approved factor, onboarding is active and the permission is still held (plus a recent TOTP on that session
--    for sensitive permissions). Replaced (service_role grant revoked): hms_v3_document_add, hms_v4_paper_add;
--    hms_v5_invite_staff (019) is dropped and re-created with a grant parameter.
-- 2. Administrator availability: routine deactivation / re-onboarding / role change cannot leave fewer than two
--    active, onboarded administrators; an explicit emergency suspension is allowed (never self, never the last
--    administrator), and an owner-only incident function exists for the rest. The generic role function can no longer
--    grant or strip administrator-class roles, or touch accounts whose onboarding is not active.
-- 3. Attempt limits for onboarding verification and confirmation (per organisation / per user, per hour).
-- 4. Role removal revokes the affected user's sessions; the Auth account is NOT banned (portal behaviour unchanged).

-- ------------------------------------------------------------------------------------- operation grants
CREATE TABLE hms.operation_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 operation text NOT NULL CHECK(operation IN ('document.add','paper.add','staff.invite')),
 user_id uuid NOT NULL,
 session_id uuid NOT NULL,
 organization_id uuid NOT NULL REFERENCES hms.organizations(id),
 branch_id uuid NOT NULL,
 permission text NOT NULL,
 resource_id uuid,
 patient_id uuid,
 issued_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '10 minutes'),
 consumed_at timestamptz
);
CREATE INDEX operation_grants_user ON hms.operation_grants(user_id,issued_at);
ALTER TABLE hms.operation_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.operation_grants FROM PUBLIC,anon,authenticated,service_role;

-- Same checks as staff_session_ok, but for an explicit user and session (a service-mediated call has no JWT of its own).
CREATE FUNCTION hms_private.session_ok_for(p_user uuid,p_session uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_user IS NOT NULL AND p_session IS NOT NULL AND EXISTS (
  SELECT 1 FROM auth.sessions s JOIN hms.staff_onboarding o ON o.user_id=s.user_id AND o.organization_id=p_org AND o.state='active'
  JOIN hms.memberships m ON m.id=o.membership_id AND m.active
  WHERE s.id=p_session AND s.user_id=p_user AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now())
   AND s.factor_id=ANY(o.approved_factor_ids)
   AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified')
   AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified' AND NOT (f.id=ANY(o.approved_factor_ids)))); $$;
CREATE FUNCTION hms_private.session_recent_mfa(p_session uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM auth.mfa_amr_claims c WHERE c.session_id=p_session AND c.authentication_method='totp'
  AND c.updated_at>now()-make_interval(secs=>hms_private.policy_value(p_org,'recent_mfa_seconds'))); $$;

-- Issued from the caller's OWN session, after the caller has passed the staff gate for p_permission.
CREATE FUNCTION hms_private.issue_grant(p_op text,p_org uuid,p_branch uuid,p_permission text,p_resource uuid,p_patient uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE gid uuid; sid uuid:=hms_private.current_session_id();
BEGIN
 IF auth.uid() IS NULL OR sid IS NULL OR NOT hms_private.staff_session_ok(p_org) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.operation_grants(operation,user_id,session_id,organization_id,branch_id,permission,resource_id,patient_id,expires_at)
  VALUES(p_op,auth.uid(),sid,p_org,p_branch,p_permission,p_resource,p_patient,now()+interval '120 seconds') RETURNING id INTO gid;
 RETURN gid;
END; $$;

-- Single use. Locks the row so two concurrent consumers cannot both succeed. A later failure in the caller rolls the
-- consumption back with everything else (nothing happened, so the grant is still unspent until it expires).
CREATE FUNCTION hms_private.consume_grant(p_grant uuid,p_op text) RETURNS hms.operation_grants LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.operation_grants%ROWTYPE;
BEGIN
 IF p_grant IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO g FROM hms.operation_grants WHERE id=p_grant FOR UPDATE;
 IF NOT FOUND OR g.operation<>p_op OR g.consumed_at IS NOT NULL OR g.expires_at<=now()
  OR NOT hms_private.session_ok_for(g.user_id,g.session_id,g.organization_id)
  OR NOT hms_private.user_has_permission(g.user_id,g.organization_id,g.branch_id,g.permission) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF hms_private.sensitive_permission(g.permission) AND NOT hms_private.session_recent_mfa(g.session_id,g.organization_id) THEN RAISE EXCEPTION 'STEP_UP_REQUIRED'; END IF;
 UPDATE hms.operation_grants SET consumed_at=now() WHERE id=g.id RETURNING * INTO g;
 RETURN g;
END; $$;

-- ---------------------------------------------------------------------------------------- document upload
CREATE FUNCTION public.hms_v5_document_grant(p_appointment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE;
BEGIN
 a:=hms_private.v3_clinical_access(p_appointment,true);
 RETURN jsonb_build_object('grant',hms_private.issue_grant('document.add',a.organization_id,a.branch_id,'clinical.assigned.write',a.id,a.patient_id),
  'org',a.organization_id,'branch',a.branch_id,'patient',a.patient_id,'appointment',a.id);
END; $$;
CREATE FUNCTION public.hms_v5_document_add(p_grant uuid,p_path text,p_mime text,p_bytes bigint,p_name text,p_type text,p_release boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.operation_grants%ROWTYPE; did uuid;
BEGIN
 g:=hms_private.consume_grant(p_grant,'document.add');
 IF p_path IS NULL OR p_path NOT LIKE g.organization_id::text||'/'||g.patient_id::text||'/%' OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 10485760
  OR p_mime IS NULL OR p_mime NOT IN ('application/pdf','image/png','image/jpeg') OR p_type IS NULL OR p_type NOT IN ('report','image','referral','other')
  OR p_name IS NULL OR length(p_name)>180 OR p_release IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 -- The grant's user must still be the assigned doctor for this appointment (same test as the retired function).
 IF NOT EXISTS(SELECT 1 FROM hms.appointments a JOIN hms.doctors d ON d.id=a.doctor_id JOIN hms.memberships m ON m.id=d.membership_id
  WHERE a.id=g.resource_id AND a.organization_id=g.organization_id AND a.branch_id=g.branch_id AND a.patient_id=g.patient_id AND m.user_id=g.user_id AND m.active AND d.active) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.patient_documents(organization_id,branch_id,patient_id,appointment_id,storage_path,mime_type,byte_size,document_type,uploaded_by,original_name,scan_state,patient_visible)
  VALUES(g.organization_id,g.branch_id,g.patient_id,g.resource_id,p_path,p_mime,p_bytes,p_type,g.user_id,p_name,'clean',p_release) RETURNING id INTO did;
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(g.organization_id,g.branch_id,g.user_id,'document.upload','document',did,'success');
 RETURN did;
END; $$;

-- ------------------------------------------------------------------------------- paper prescription upload
CREATE FUNCTION public.hms_v5_paper_grant(p_appointment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_appointment AND status IN ('in_consultation','completed');
 IF a.id IS NULL OR NOT hms_private.staff_permission(a.organization_id,a.branch_id,'prescriptions.archive') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN jsonb_build_object('grant',hms_private.issue_grant('paper.add',a.organization_id,a.branch_id,'prescriptions.archive',a.id,a.patient_id),
  'org',a.organization_id,'branch',a.branch_id,'patient',a.patient_id,'appointment',a.id);
END; $$;
CREATE FUNCTION public.hms_v5_paper_add(p_grant uuid,p_path text,p_mime text,p_bytes bigint,p_name text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.operation_grants%ROWTYPE; a hms.appointments%ROWTYPE; did uuid;
BEGIN
 g:=hms_private.consume_grant(p_grant,'paper.add');
 SELECT * INTO a FROM hms.appointments WHERE id=g.resource_id AND organization_id=g.organization_id AND branch_id=g.branch_id AND patient_id=g.patient_id AND status IN ('in_consultation','completed');
 IF a.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_path IS NULL OR p_path NOT LIKE a.organization_id::text||'/'||a.patient_id::text||'/%' OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND 4194304
  OR p_mime IS NULL OR p_mime NOT IN ('application/pdf','image/png','image/jpeg') OR p_name IS NULL OR length(p_name)>180 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 INSERT INTO hms.patient_documents(organization_id,branch_id,patient_id,appointment_id,storage_path,mime_type,byte_size,document_type,uploaded_by,original_name,scan_state,patient_visible)
  VALUES(a.organization_id,a.branch_id,a.patient_id,a.id,p_path,p_mime,p_bytes,'paper_prescription',g.user_id,p_name,'clean',false) RETURNING id INTO did;
 INSERT INTO hms.paper_prescription_archive(document_id,organization_id,branch_id,appointment_id,uploaded_by) VALUES(did,a.organization_id,a.branch_id,a.id,g.user_id);
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(a.organization_id,a.branch_id,g.user_id,'prescription.paper.archive','document',did,'success');
 RETURN did;
END; $$;

-- ------------------------------------------------------------------------------------- staff invitation
DROP FUNCTION public.hms_v5_invite_staff(uuid,uuid,uuid,uuid,text,text,uuid);
CREATE FUNCTION public.hms_v5_invite_grant(p_org uuid,p_branch uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; -- raises STEP_UP_REQUIRED when the TOTP is stale
 RETURN hms_private.issue_grant('staff.invite',p_org,p_branch,'users.manage',NULL,NULL);
END; $$;
CREATE FUNCTION public.hms_v5_invite_staff(p_grant uuid,p_user uuid,p_name text,p_role text,p_correlation uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.operation_grants%ROWTYPE; mid uuid; oid uuid;
BEGIN
 g:=hms_private.consume_grant(p_grant,'staff.invite'); -- also proves the initiating session is live, AAL2, approved-factor and recent-TOTP
 IF p_user IS NULL OR g.user_id=p_user OR p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 100
  OR p_role IS NULL OR p_role NOT IN ('receptionist','billing','nurse','content_manager') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF EXISTS(SELECT 1 FROM hms.memberships WHERE user_id=p_user) THEN RAISE EXCEPTION 'EXISTING_MEMBERSHIP'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.branches WHERE id=g.branch_id AND organization_id=g.organization_id AND active) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.profiles(user_id,display_name) VALUES(p_user,trim(p_name)) ON CONFLICT(user_id) DO NOTHING;
 INSERT INTO hms.memberships(organization_id,user_id,active) VALUES(g.organization_id,p_user,false) RETURNING id INTO mid;
 INSERT INTO hms.membership_branches VALUES(g.organization_id,mid,g.branch_id);
 INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,planned_role,invited_by,invite_expires_at)
  VALUES(g.organization_id,g.branch_id,mid,p_user,'invited',p_role,g.user_id,now()+make_interval(hours=>hms_private.policy_value(g.organization_id,'invite_ttl_hours'))) RETURNING id INTO oid;
 PERFORM hms_private.sec_event('onboarding.invited',g.user_id,p_user,g.organization_id,g.branch_id,'success',p_correlation,jsonb_build_object('role',p_role));
 RETURN oid;
END; $$;

-- ------------------------------------------------------------------------------ administrator safety
-- An "administrator" is an active, onboarded member holding users.manage anywhere in the organisation.
CREATE FUNCTION hms_private.active_admin_count(p_org uuid,p_excluding uuid DEFAULT NULL) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(DISTINCT m.user_id)::integer FROM hms.memberships m JOIN hms.staff_onboarding o ON o.membership_id=m.id AND o.state='active'
  JOIN hms.user_roles ur ON ur.organization_id=m.organization_id AND ur.membership_id=m.id
  JOIN hms.role_permissions rp ON rp.role_key=ur.role_key AND rp.permission_key='users.manage'
  WHERE m.organization_id=p_org AND m.active AND (p_excluding IS NULL OR m.user_id<>p_excluding); $$;
CREATE FUNCTION hms_private.is_admin_user(p_org uuid,p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM hms.memberships m JOIN hms.user_roles ur ON ur.organization_id=m.organization_id AND ur.membership_id=m.id
  JOIN hms.role_permissions rp ON rp.role_key=ur.role_key AND rp.permission_key='users.manage' WHERE m.organization_id=p_org AND m.user_id=p_user AND m.active); $$;
CREATE FUNCTION hms_private.admin_lock(p_org uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT pg_advisory_xact_lock(hashtextextended('hms-admins:'||p_org::text,0)); $$;
-- Raises LAST_ADMIN_PROTECTED when removing p_target (an administrator) would leave fewer than the minimum.
-- Routine: at least 2 must remain (the two-person onboarding rule needs an inviter and an independent approver).
-- Emergency: at least 1 must remain. Neither can be overridden through the API; the owner-only incident function is the last resort.
CREATE FUNCTION hms_private.guard_admin_removal(p_org uuid,p_target_user uuid,p_emergency boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE remaining integer; minimum integer:=2;
BEGIN
 PERFORM hms_private.admin_lock(p_org);
 IF NOT hms_private.is_admin_user(p_org,p_target_user) THEN RETURN; END IF;
 IF p_emergency THEN minimum:=1; END IF;
 remaining:=hms_private.active_admin_count(p_org,p_target_user);
 IF remaining<minimum THEN RAISE EXCEPTION 'LAST_ADMIN_PROTECTED'; END IF;
END; $$;

-- Replace the 019 functions (same names; the emergency flag is new and defaults to false).
DROP FUNCTION public.hms_v5_staff_deactivate(uuid,uuid,uuid,text,uuid);
DROP FUNCTION public.hms_v5_staff_reonboard(uuid,uuid,uuid,text,uuid);
CREATE FUNCTION public.hms_v5_staff_deactivate(p_org uuid,p_branch uuid,p_membership uuid,p_reason text,p_correlation uuid DEFAULT NULL,p_emergency boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target hms.memberships%ROWTYPE; ev text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 OR p_emergency IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 PERFORM hms_private.admin_lock(p_org);
 SELECT m.* INTO target FROM hms.memberships m WHERE m.organization_id=p_org AND m.id=p_membership
  AND EXISTS(SELECT 1 FROM hms.membership_branches mb WHERE mb.organization_id=p_org AND mb.membership_id=m.id AND mb.branch_id=p_branch) FOR UPDATE;
 IF NOT FOUND OR target.user_id=auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.guard_admin_removal(p_org,target.user_id,p_emergency);
 UPDATE hms.memberships SET active=false WHERE id=target.id;
 UPDATE hms.staff_onboarding SET state='suspended',suspended_at=now(),suspended_by=auth.uid(),suspend_reason=trim(p_reason),updated_at=now() WHERE membership_id=target.id;
 -- Membership-wide: every session of the user is deleted so a stale token cannot outlive the decision (JWT limit documented in report 3).
 DELETE FROM auth.sessions WHERE user_id=target.user_id;
 ev:='staff.deactivated'; IF p_emergency THEN ev:='staff.emergency_suspended'; END IF;
 PERFORM hms_private.sec_event(ev,auth.uid(),target.user_id,p_org,p_branch,'success',p_correlation);
 RETURN jsonb_build_object('ok',true,'userId',target.user_id,'authBanAdvised',NOT EXISTS(SELECT 1 FROM hms.memberships m2 WHERE m2.user_id=target.user_id AND m2.active AND m2.id<>target.id)
  AND NOT EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.user_id=target.user_id));
END; $$;
CREATE FUNCTION public.hms_v5_staff_reonboard(p_org uuid,p_branch uuid,p_membership uuid,p_reason text,p_correlation uuid DEFAULT NULL,p_emergency boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target hms.memberships%ROWTYPE; ev text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 OR p_emergency IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 PERFORM hms_private.admin_lock(p_org);
 SELECT m.* INTO target FROM hms.memberships m WHERE m.organization_id=p_org AND m.id=p_membership
  AND EXISTS(SELECT 1 FROM hms.membership_branches mb WHERE mb.organization_id=p_org AND mb.membership_id=m.id AND mb.branch_id=p_branch) FOR UPDATE;
 IF NOT FOUND OR target.user_id=auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.guard_admin_removal(p_org,target.user_id,p_emergency); -- re-onboarding removes access until the sequence completes
 UPDATE hms.memberships SET active=false WHERE id=target.id;
 DELETE FROM auth.mfa_factors WHERE user_id=target.user_id;
 DELETE FROM auth.sessions WHERE user_id=target.user_id;
 INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,invited_by,invite_expires_at)
  VALUES(p_org,p_branch,target.id,target.user_id,'invited',auth.uid(),now()+make_interval(hours=>hms_private.policy_value(p_org,'invite_ttl_hours')))
 ON CONFLICT(membership_id) DO UPDATE SET state='invited',invited_by=auth.uid(),invited_at=now(),invite_expires_at=excluded.invite_expires_at,
  verified_by=NULL,verified_at=NULL,verification_method=NULL,verification_note=NULL,code_hash=NULL,code_expires_at=NULL,code_failures=0,
  confirmed_at=NULL,confirmed_factor_ids='{}',approved_by=NULL,approved_at=NULL,approved_factor_ids='{}',suspended_at=NULL,suspended_by=NULL,suspend_reason=NULL,updated_at=now();
 ev:='staff.reonboard_started'; IF p_emergency THEN ev:='staff.emergency_reonboard_started'; END IF;
 PERFORM hms_private.sec_event(ev,auth.uid(),target.user_id,p_org,p_branch,'success',p_correlation);
 RETURN jsonb_build_object('ok',true,'userId',target.user_id);
END; $$;

-- Generic role assignment: cannot grant/strip administrator-class roles (those are decided at onboarding or by the
-- owner), cannot touch an account whose onboarding is not active, keeps the self-protection, and now revokes the
-- target's sessions when any role is REMOVED so reduced rights apply on the next sign-in as well as the next DB call.
CREATE OR REPLACE FUNCTION public.hms_v3_roles(p_org uuid,p_branch uuid,p_member uuid,p_roles text[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target hms.memberships%ROWTYPE; role text; removed boolean; ev text:='staff.role_changed';
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'roles.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.admin_lock(p_org);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_branch::text,0));
 SELECT * INTO target FROM hms.memberships WHERE organization_id=p_org AND id=p_member AND active FOR UPDATE;
 IF NOT FOUND OR target.user_id=auth.uid() OR NOT EXISTS(SELECT 1 FROM hms.membership_branches WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch)
  OR NOT hms_private.user_onboarding_active(target.user_id,p_org) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_roles IS NULL OR cardinality(p_roles)>6 OR EXISTS(SELECT 1 FROM unnest(p_roles) r(k) WHERE k IS NULL OR NOT EXISTS(SELECT 1 FROM hms.roles WHERE key=k)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 -- Administrator-class role is never granted or removed through this function.
 IF 'super_admin'=ANY(p_roles) <> EXISTS(SELECT 1 FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch AND role_key='super_admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF 'doctor'=ANY(p_roles) AND NOT EXISTS(SELECT 1 FROM hms.doctors d JOIN hms.doctor_branches db ON db.doctor_id=d.id WHERE d.organization_id=p_org AND d.membership_id=p_member AND d.active AND db.branch_id=p_branch AND db.active) THEN RAISE EXCEPTION 'DOCTOR_PROFILE_REQUIRED'; END IF;
 removed:=EXISTS(SELECT 1 FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch AND NOT (role_key=ANY(p_roles)));
 DELETE FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch;
 FOREACH role IN ARRAY p_roles LOOP INSERT INTO hms.user_roles VALUES(p_org,p_member,p_branch,role) ON CONFLICT DO NOTHING; END LOOP;
 IF removed THEN DELETE FROM auth.sessions WHERE user_id=target.user_id; END IF; -- sessions only; the Auth account is not banned
 PERFORM hms_private.v3_audit(p_org,p_branch,'team.roles.change','membership',p_member);
 IF removed THEN ev:='staff.role_removed'; END IF;
 PERFORM hms_private.sec_event(ev,auth.uid(),target.user_id,p_org,p_branch,'success',NULL);
END; $$;

-- Owner-only incident suspension (no API grant): for a suspected-compromised administrator when the routine and
-- emergency paths cannot be used (for example the account is the last administrator). Not a bypass of onboarding:
-- it only removes access; restoring access still needs the two-person sequence or 02_attest_staff.sql.
CREATE FUNCTION hms_private.incident_suspend_staff(p_org_slug text,p_email text,p_reason text,p_confirm text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; uid uuid; m hms.memberships%ROWTYPE;
BEGIN
 IF p_confirm IS DISTINCT FROM 'INCIDENT_CONFIRMED_BY_OWNER' THEN RAISE EXCEPTION 'CONFIRMATION_REQUIRED'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT id INTO org FROM hms.organizations WHERE slug=p_org_slug;
 SELECT id INTO uid FROM auth.users WHERE lower(email)=lower(p_email);
 IF org IS NULL OR uid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 SELECT * INTO m FROM hms.memberships WHERE organization_id=org AND user_id=uid FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 PERFORM hms_private.admin_lock(org);
 UPDATE hms.memberships SET active=false WHERE id=m.id;
 UPDATE hms.staff_onboarding SET state='suspended',suspended_at=now(),suspend_reason=trim(p_reason),updated_at=now() WHERE membership_id=m.id;
 DELETE FROM auth.sessions WHERE user_id=uid;
 PERFORM hms_private.sec_event('staff.incident_suspended',NULL,uid,org,NULL,'success',NULL);
 RETURN uid;
END; $$;

-- ------------------------------------------------------------------------------------- attempt limits
-- Per-organisation hourly ceilings on identity verification and per-user ceilings on confirmation attempts, on top of
-- the five-attempt code lock. Counted from security_events so no new mutable counter exists.
CREATE FUNCTION hms_private.attempt_limit(p_type text,p_org uuid,p_user uuid,p_max integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF (SELECT count(*) FROM hms.security_events WHERE event_type=p_type AND occurred_at>now()-interval '1 hour'
   AND ((p_user IS NOT NULL AND target_user_id=p_user) OR (p_user IS NULL AND organization_id=p_org)))>=p_max THEN RAISE EXCEPTION 'RATE_LIMITED'; END IF;
END; $$;
CREATE OR REPLACE FUNCTION public.hms_v5_onboarding_verify_identity(p_id uuid,p_method text,p_note text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o hms.staff_onboarding%ROWTYPE; code text; ttl integer;
BEGIN
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id;
 IF NOT FOUND OR NOT hms_private.staff_permission(o.organization_id,o.branch_id,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF auth.uid() IN (o.invited_by,o.user_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.attempt_limit('onboarding.identity_verified',o.organization_id,NULL,30); -- at most 30 codes issued per organisation per hour
 IF p_method IS NULL OR p_method NOT IN ('in_person','second_channel') OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id FOR UPDATE;
 IF o.state<>'invited' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF o.invite_expires_at<=now() THEN RAISE EXCEPTION 'INVITATION_EXPIRED'; END IF;
 ttl:=hms_private.policy_value(o.organization_id,'confirm_code_ttl_minutes');
 code:=lpad((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint % 100000000)::text,8,'0');
 UPDATE hms.staff_onboarding SET state='identity_verified',verified_by=auth.uid(),verified_at=now(),verification_method=p_method,verification_note=trim(p_note),
  code_hash=encode(sha256(convert_to(code||':'||o.id::text,'UTF8')),'hex'),code_expires_at=now()+make_interval(mins=>ttl),code_failures=0,updated_at=now() WHERE id=o.id;
 PERFORM hms_private.sec_event('onboarding.identity_verified',auth.uid(),o.user_id,o.organization_id,o.branch_id,'success',p_correlation,jsonb_build_object('method',p_method));
 RETURN jsonb_build_object('ok',true,'code',code,'expiresAt',now()+make_interval(mins=>ttl));
END; $$;
-- Confirmation: a user who has already burned 15 attempts in the last hour is refused before the code is evaluated.
-- Returned as a result (not raised) so the refusal itself is recorded; the five-attempt lock and expiry are unchanged.
CREATE OR REPLACE FUNCTION public.hms_v5_onboarding_confirm(p_code text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); o hms.staff_onboarding%ROWTYPE; sid uuid; fid uuid; factors uuid[]; tries integer;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 SELECT * INTO o FROM hms.staff_onboarding WHERE user_id=uid AND state='identity_verified' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','NOT_AWAITING_CODE'); END IF;
 SELECT count(*) INTO tries FROM hms.security_events WHERE target_user_id=uid AND event_type IN ('onboarding.code_failed','onboarding.code_locked','onboarding.code_expired') AND occurred_at>now()-interval '1 hour';
 IF tries>=15 THEN
  PERFORM hms_private.sec_event('onboarding.confirm_rate_limited',NULL,uid,o.organization_id,o.branch_id,'denied',p_correlation);
  RETURN jsonb_build_object('ok',false,'reason','RATE_LIMITED');
 END IF;
 sid:=hms_private.current_session_id();
 SELECT s.factor_id INTO fid FROM auth.sessions s WHERE s.id=sid AND s.user_id=uid AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now());
 IF fid IS NULL OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.id=fid AND f.user_id=uid AND f.status='verified') THEN RETURN jsonb_build_object('ok',false,'reason','AAL2_REQUIRED'); END IF;
 IF o.invite_expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'reason','INVITATION_EXPIRED'); END IF;
 IF o.code_expires_at<=now() THEN
  UPDATE hms.staff_onboarding SET state='invited',code_hash=NULL,code_expires_at=NULL,code_failures=0,updated_at=now() WHERE id=o.id;
  PERFORM hms_private.sec_event('onboarding.code_expired',NULL,uid,o.organization_id,o.branch_id,'failed',p_correlation);
  RETURN jsonb_build_object('ok',false,'reason','CODE_EXPIRED');
 END IF;
 factors:=hms_private.verified_factor_ids(uid);
 IF cardinality(factors)<>1 THEN RETURN jsonb_build_object('ok',false,'reason','FACTOR_COUNT'); END IF;
 IF p_code IS NULL OR p_code !~ '^[0-9]{8}$' OR encode(sha256(convert_to(p_code||':'||o.id::text,'UTF8')),'hex')<>o.code_hash THEN
  IF o.code_failures+1>=5 THEN
   UPDATE hms.staff_onboarding SET state='invited',code_hash=NULL,code_expires_at=NULL,code_failures=0,updated_at=now() WHERE id=o.id;
   PERFORM hms_private.sec_event('onboarding.code_locked',NULL,uid,o.organization_id,o.branch_id,'failed',p_correlation);
   RETURN jsonb_build_object('ok',false,'reason','CODE_LOCKED');
  END IF;
  UPDATE hms.staff_onboarding SET code_failures=code_failures+1,updated_at=now() WHERE id=o.id;
  PERFORM hms_private.sec_event('onboarding.code_failed',NULL,uid,o.organization_id,o.branch_id,'failed',p_correlation,jsonb_build_object('remaining',5-(o.code_failures+1)));
  RETURN jsonb_build_object('ok',false,'reason','CODE_INVALID','remaining',5-(o.code_failures+1));
 END IF;
 UPDATE hms.staff_onboarding SET state='confirmed',confirmed_at=now(),confirmed_factor_ids=factors,code_hash=NULL,code_expires_at=NULL,code_failures=0,updated_at=now() WHERE id=o.id;
 PERFORM hms_private.sec_event('onboarding.confirmed',uid,uid,o.organization_id,o.branch_id,'success',p_correlation);
 RETURN jsonb_build_object('ok',true);
END; $$;

-- --------------------------------------------------------------------------------------------- grants
REVOKE ALL ON FUNCTION public.hms_v3_document_add(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hms_v4_paper_add(uuid,uuid,text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
  AND p.proname IN ('hms_v5_document_grant','hms_v5_document_add','hms_v5_paper_grant','hms_v5_paper_add','hms_v5_invite_grant','hms_v5_invite_staff','hms_v5_staff_deactivate','hms_v5_staff_reonboard','hms_v5_onboarding_verify_identity','hms_v5_onboarding_confirm') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  IF r.proname IN ('hms_v5_document_add','hms_v5_paper_add','hms_v5_invite_staff') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',r.sig);
  ELSE EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.sig); END IF;
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.hms_v3_roles(uuid,uuid,uuid,text[]) FROM PUBLIC,anon,service_role; GRANT EXECUTE ON FUNCTION public.hms_v3_roles(uuid,uuid,uuid,text[]) TO authenticated;
COMMIT;
