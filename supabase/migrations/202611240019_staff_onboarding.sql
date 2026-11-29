BEGIN;
-- Phase 1A (D-11): staff access is bound to an approved onboarding record and an approved MFA factor, and
-- sensitive operations need a recent TOTP verification on the calling session.
-- Design and threat model: docs/audits/2026-11-28-phase-1a/04-staff-onboarding-architecture-and-threat-model.md
-- Append-only and backward compatible: no existing row, table or grant is changed except
--   * hms_private.staff_permission / public.hms_staff_context gain the new checks (same signatures), and
--   * hms_v3_link_invite loses its service_role grant (it attached a role before any verification).
-- FAIL-CLOSED UPGRADE: existing staff have no onboarding row and are DENIED until the owner runs
-- supabase/setup/02_attest_staff.sql. Patient (phone OTP) paths are not affected.

-- ---------------------------------------------------------------------------------------------- tables
CREATE TABLE hms.security_policy (
 organization_id uuid PRIMARY KEY REFERENCES hms.organizations(id),
 recent_mfa_seconds integer NOT NULL DEFAULT 600 CHECK(recent_mfa_seconds BETWEEN 60 AND 3600),
 invite_ttl_hours integer NOT NULL DEFAULT 72 CHECK(invite_ttl_hours BETWEEN 1 AND 336),
 confirm_code_ttl_minutes integer NOT NULL DEFAULT 15 CHECK(confirm_code_ttl_minutes BETWEEN 5 AND 60),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hms.staff_onboarding (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, membership_id uuid NOT NULL UNIQUE, user_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('invited','identity_verified','confirmed','active','suspended')),
 source text NOT NULL DEFAULT 'invitation' CHECK(source IN ('invitation','owner_attestation')),
 planned_role text REFERENCES hms.roles(key),
 invited_by uuid, invited_at timestamptz NOT NULL DEFAULT now(), invite_expires_at timestamptz,
 verified_by uuid, verified_at timestamptz,
 verification_method text CHECK(verification_method IN ('in_person','second_channel')),
 verification_note text CHECK(verification_note IS NULL OR length(verification_note) BETWEEN 3 AND 200),
 code_hash text, code_expires_at timestamptz, code_failures integer NOT NULL DEFAULT 0,
 confirmed_at timestamptz, confirmed_factor_ids uuid[] NOT NULL DEFAULT '{}',
 approved_by uuid, approved_at timestamptz, approved_factor_ids uuid[] NOT NULL DEFAULT '{}',
 suspended_at timestamptz, suspended_by uuid, suspend_reason text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,user_id),
 FOREIGN KEY(organization_id,membership_id) REFERENCES hms.memberships(organization_id,id),
 FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
CREATE TABLE hms.security_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 event_type text NOT NULL CHECK(event_type ~ '^[a-z_]+(\.[a-z_]+)+$'),
 actor_user_id uuid, target_user_id uuid, organization_id uuid, branch_id uuid,
 result text NOT NULL CHECK(result IN ('success','failed','denied')),
 correlation_id uuid,
 detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(detail)='object' AND pg_column_size(detail)<2048
   AND NOT (detail ?| ARRAY['password','secret','token','code','otp','totp','session','jwt']))
);
CREATE INDEX security_events_target ON hms.security_events(target_user_id,id);
CREATE INDEX security_events_org_time ON hms.security_events(organization_id,occurred_at);
-- Append-only at the row level. A database owner can still disable the trigger or truncate: Phase 1B (audit
-- chain with external checkpoints) is the answer to that actor; this only stops accidental/application edits.
CREATE FUNCTION hms_private.deny_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'append-only table: % is not allowed',TG_OP; END; $$;
CREATE TRIGGER security_events_append_only BEFORE UPDATE OR DELETE ON hms.security_events FOR EACH ROW EXECUTE FUNCTION hms_private.deny_mutation();
ALTER TABLE hms.security_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE hms.staff_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE hms.security_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.security_policy,hms.staff_onboarding,hms.security_events FROM PUBLIC,anon,authenticated,service_role;

-- ------------------------------------------------------------------------------------ private helpers
CREATE FUNCTION hms_private.policy_value(p_org uuid,p_key text) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE p_key
  WHEN 'recent_mfa_seconds' THEN coalesce((SELECT recent_mfa_seconds FROM hms.security_policy WHERE organization_id=p_org),600)
  WHEN 'invite_ttl_hours' THEN coalesce((SELECT invite_ttl_hours FROM hms.security_policy WHERE organization_id=p_org),72)
  WHEN 'confirm_code_ttl_minutes' THEN coalesce((SELECT confirm_code_ttl_minutes FROM hms.security_policy WHERE organization_id=p_org),15)
 END; $$;
CREATE FUNCTION hms_private.current_session_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN auth.jwt()->>'session_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (auth.jwt()->>'session_id')::uuid END; $$;
CREATE FUNCTION hms_private.sensitive_permission(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT p = ANY(ARRAY['refunds.approve','roles.manage','users.manage','settings.manage']); $$;
-- Same permission test as has_permission but for an explicit user (service-mediated paths have no auth.uid()).
CREATE FUNCTION hms_private.user_has_permission(p_user uuid,p_org uuid,p_branch uuid,p_perm text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_user IS NOT NULL AND EXISTS (
  SELECT 1 FROM hms.memberships m JOIN hms.organizations o ON o.id=m.organization_id AND o.active
  JOIN hms.user_roles ur ON ur.organization_id=m.organization_id AND ur.membership_id=m.id
  JOIN hms.branches b ON b.organization_id=ur.organization_id AND b.id=ur.branch_id AND b.active
  JOIN hms.role_permissions rp ON rp.role_key=ur.role_key
  WHERE m.user_id=p_user AND m.active AND m.organization_id=p_org AND ur.branch_id=p_branch AND rp.permission_key=p_perm); $$;
-- The account is onboarded: active record, active membership, at least one verified factor and none unapproved.
CREATE FUNCTION hms_private.user_onboarding_active(p_user uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (
  SELECT 1 FROM hms.staff_onboarding o JOIN hms.memberships m ON m.id=o.membership_id AND m.active
  WHERE o.user_id=p_user AND o.organization_id=p_org AND o.state='active'
   AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=p_user AND f.status='verified')
   AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=p_user AND f.status='verified' AND NOT (f.id=ANY(o.approved_factor_ids)))); $$;
-- Every staff call: live AAL2 session reached with an APPROVED factor, onboarding active, no unapproved factor.
CREATE FUNCTION hms_private.staff_session_ok(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((auth.jwt()->>'aal')='aal2',false) AND auth.uid() IS NOT NULL AND EXISTS (
  SELECT 1 FROM auth.sessions s JOIN hms.staff_onboarding o ON o.user_id=s.user_id AND o.organization_id=p_org AND o.state='active'
  JOIN hms.memberships m ON m.id=o.membership_id AND m.active
  WHERE s.id=hms_private.current_session_id() AND s.user_id=auth.uid() AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now())
   AND s.factor_id=ANY(o.approved_factor_ids)
   AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified')
   AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified' AND NOT (f.id=ANY(o.approved_factor_ids)))); $$;
-- A TOTP verification on THIS session within the window. Evidence is auth.mfa_amr_claims, which a token refresh does not renew.
CREATE FUNCTION hms_private.recent_mfa(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM auth.mfa_amr_claims c WHERE c.session_id=hms_private.current_session_id() AND c.authentication_method='totp'
  AND c.updated_at>now()-make_interval(secs=>hms_private.policy_value(p_org,'recent_mfa_seconds'))); $$;
-- Service-mediated actions cannot name a session, so they require ANY live AAL2 session of the actor with a recent TOTP.
CREATE FUNCTION hms_private.actor_recent_mfa(p_user uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.mfa_amr_claims c ON c.session_id=s.id AND c.authentication_method='totp'
  WHERE s.user_id=p_user AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now())
   AND c.updated_at>now()-make_interval(secs=>hms_private.policy_value(p_org,'recent_mfa_seconds'))); $$;
CREATE FUNCTION hms_private.sec_event(p_type text,p_actor uuid,p_target uuid,p_org uuid,p_branch uuid,p_result text,p_corr uuid,p_detail jsonb DEFAULT '{}'::jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO hms.security_events(event_type,actor_user_id,target_user_id,organization_id,branch_id,result,correlation_id,detail)
 VALUES(p_type,p_actor,p_target,p_org,p_branch,p_result,p_corr,coalesce(p_detail,'{}'::jsonb)); $$;
CREATE FUNCTION hms_private.verified_factor_ids(p_user uuid) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(array_agg(f.id ORDER BY f.id),'{}'::uuid[]) FROM auth.mfa_factors f WHERE f.user_id=p_user AND f.status='verified'; $$;

-- ------------------------------------------------------------------ the central gate (same signatures)
CREATE OR REPLACE FUNCTION hms_private.staff_permission(p_org uuid,p_branch uuid,p_permission text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_session_ok(p_org) THEN RETURN false; END IF;
 IF NOT hms_private.has_permission(p_org,p_branch,p_permission) THEN RETURN false; END IF;
 -- Revealed only to callers who hold the permission, so it is not a permission oracle.
 IF hms_private.sensitive_permission(p_permission) AND NOT hms_private.recent_mfa(p_org) THEN RAISE EXCEPTION 'STEP_UP_REQUIRED'; END IF;
 RETURN true;
END; $$;
CREATE OR REPLACE FUNCTION public.hms_staff_context(p_slug text,p_branch text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('organizationId',o.id,'branchId',b.id,'name',p.display_name,'roles',jsonb_agg(DISTINCT ur.role_key),'permissions',(SELECT coalesce(jsonb_agg(DISTINCT rp.permission_key),'[]'::jsonb) FROM hms.user_roles u2 JOIN hms.role_permissions rp ON rp.role_key=u2.role_key WHERE u2.organization_id=o.id AND u2.branch_id=b.id AND u2.membership_id=m.id))
 FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.active JOIN hms.memberships m ON m.organization_id=o.id AND m.active AND m.user_id=auth.uid() JOIN hms.profiles p ON p.user_id=m.user_id JOIN hms.user_roles ur ON ur.organization_id=o.id AND ur.branch_id=b.id AND ur.membership_id=m.id
 WHERE o.slug=p_slug AND o.active AND b.code=p_branch AND coalesce((auth.jwt()->>'aal')='aal2',false) AND hms_private.staff_session_ok(o.id) GROUP BY o.id,b.id,p.display_name,m.id;
$$;

-- --------------------------------------------------------------------------- onboarding RPCs (public)
-- Retire the old invitation path: it attached a role and an active membership before any verification.
REVOKE ALL ON FUNCTION public.hms_v3_link_invite(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

-- Service role only (the Auth user is created by the portal with Auth's own invite e-mail). Re-checks the ACTOR in SQL.
CREATE FUNCTION public.hms_v5_invite_staff(p_org uuid,p_branch uuid,p_actor uuid,p_user uuid,p_name text,p_role text,p_correlation uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE mid uuid; oid uuid;
BEGIN
 IF p_actor IS NULL OR p_user IS NULL OR p_actor=p_user OR p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 100
  OR p_role IS NULL OR p_role NOT IN ('receptionist','billing','nurse','content_manager') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF NOT hms_private.user_has_permission(p_actor,p_org,p_branch,'users.manage') OR NOT hms_private.user_onboarding_active(p_actor,p_org) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT hms_private.actor_recent_mfa(p_actor,p_org) THEN RAISE EXCEPTION 'STEP_UP_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM hms.memberships WHERE user_id=p_user) THEN RAISE EXCEPTION 'EXISTING_MEMBERSHIP'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.branches WHERE id=p_branch AND organization_id=p_org AND active) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.profiles(user_id,display_name) VALUES(p_user,trim(p_name)) ON CONFLICT(user_id) DO NOTHING;
 -- Inactive membership and NO user_roles row: nothing is attached before approval.
 INSERT INTO hms.memberships(organization_id,user_id,active) VALUES(p_org,p_user,false) RETURNING id INTO mid;
 INSERT INTO hms.membership_branches VALUES(p_org,mid,p_branch);
 INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,planned_role,invited_by,invite_expires_at)
  VALUES(p_org,p_branch,mid,p_user,'invited',p_role,p_actor,now()+make_interval(hours=>hms_private.policy_value(p_org,'invite_ttl_hours'))) RETURNING id INTO oid;
 PERFORM hms_private.sec_event('onboarding.invited',p_actor,p_user,p_org,p_branch,'success',p_correlation,jsonb_build_object('role',p_role));
 RETURN oid;
END; $$;

-- Portal precheck (before it creates an Auth user): permission, AAL2, approved factor and recent TOTP, all from the caller's session.
CREATE FUNCTION public.hms_v5_admin_gate(p_org uuid,p_branch uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
END; $$;

CREATE FUNCTION public.hms_v5_onboarding_list(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."invitedAt" DESC),'[]'::jsonb) FROM (
  SELECT o.id,o.membership_id AS "membershipId",p.display_name AS name,o.state,o.source,o.planned_role AS "plannedRole",
   ib.display_name AS "invitedBy",o.invited_at AS "invitedAt",o.invite_expires_at AS "inviteExpiresAt",
   vb.display_name AS "verifiedBy",o.verification_method AS "verificationMethod",o.code_expires_at AS "codeExpiresAt",
   o.approved_at AS "approvedAt"
  FROM hms.staff_onboarding o JOIN hms.profiles p ON p.user_id=o.user_id
  LEFT JOIN hms.profiles ib ON ib.user_id=o.invited_by LEFT JOIN hms.profiles vb ON vb.user_id=o.verified_by
  WHERE o.organization_id=p_org AND o.branch_id=p_branch ORDER BY o.invited_at DESC LIMIT 200) q);
END; $$;

CREATE FUNCTION public.hms_v5_onboarding_verify_identity(p_id uuid,p_method text,p_note text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o hms.staff_onboarding%ROWTYPE; code text; ttl integer;
BEGIN
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id;
 IF NOT FOUND OR NOT hms_private.staff_permission(o.organization_id,o.branch_id,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF auth.uid() IN (o.invited_by,o.user_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; -- independent verifier
 IF p_method IS NULL OR p_method NOT IN ('in_person','second_channel') OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id FOR UPDATE;
 IF o.state<>'invited' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF o.invite_expires_at<=now() THEN RAISE EXCEPTION 'INVITATION_EXPIRED'; END IF;
 ttl:=hms_private.policy_value(o.organization_id,'confirm_code_ttl_minutes');
 code:=lpad((('x'||substr(replace(gen_random_uuid()::text,'-',''),1,8))::bit(32)::bigint % 100000000)::text,8,'0');
 UPDATE hms.staff_onboarding SET state='identity_verified',verified_by=auth.uid(),verified_at=now(),verification_method=p_method,verification_note=trim(p_note),
  code_hash=encode(sha256(convert_to(code||':'||o.id::text,'UTF8')),'hex'),code_expires_at=now()+make_interval(mins=>ttl),code_failures=0,updated_at=now() WHERE id=o.id;
 PERFORM hms_private.sec_event('onboarding.identity_verified',auth.uid(),o.user_id,o.organization_id,o.branch_id,'success',p_correlation,jsonb_build_object('method',p_method));
 -- The code leaves the database only here, once, to the verifier. Only its salted hash is stored.
 RETURN jsonb_build_object('ok',true,'code',code,'expiresAt',now()+make_interval(mins=>ttl));
END; $$;

-- Called by the INVITEE from their own AAL2 session. Failures return a result (not an exception) so the failure counter commits.
CREATE FUNCTION public.hms_v5_onboarding_confirm(p_code text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); o hms.staff_onboarding%ROWTYPE; sid uuid; fid uuid; factors uuid[];
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 SELECT * INTO o FROM hms.staff_onboarding WHERE user_id=uid AND state='identity_verified' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','NOT_AWAITING_CODE'); END IF;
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

CREATE FUNCTION public.hms_v5_onboarding_approve(p_id uuid,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o hms.staff_onboarding%ROWTYPE;
BEGIN
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id;
 IF NOT FOUND OR NOT hms_private.staff_permission(o.organization_id,o.branch_id,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF auth.uid() IN (o.invited_by,o.user_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; -- no self-approval, inviter cannot approve
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id FOR UPDATE;
 IF o.state<>'confirmed' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF o.invite_expires_at<=now() THEN RAISE EXCEPTION 'INVITATION_EXPIRED'; END IF;
 IF hms_private.verified_factor_ids(o.user_id)<>o.confirmed_factor_ids THEN RAISE EXCEPTION 'FACTOR_CHANGED'; END IF;
 UPDATE hms.staff_onboarding SET state='active',approved_by=auth.uid(),approved_at=now(),approved_factor_ids=o.confirmed_factor_ids,updated_at=now() WHERE id=o.id;
 UPDATE hms.memberships SET active=true WHERE id=o.membership_id;
 IF o.planned_role IS NOT NULL THEN INSERT INTO hms.user_roles VALUES(o.organization_id,o.membership_id,o.branch_id,o.planned_role) ON CONFLICT DO NOTHING; END IF;
 DELETE FROM auth.sessions WHERE user_id=o.user_id; -- every earlier session (including any held by an attacker) is gone; a clean sign-in is required
 PERFORM hms_private.sec_event('onboarding.approved',auth.uid(),o.user_id,o.organization_id,o.branch_id,'success',p_correlation,jsonb_build_object('role',o.planned_role));
 RETURN jsonb_build_object('ok',true,'userId',o.user_id);
END; $$;

CREATE FUNCTION public.hms_v5_staff_deactivate(p_org uuid,p_branch uuid,p_membership uuid,p_reason text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target hms.memberships%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT m.* INTO target FROM hms.memberships m WHERE m.organization_id=p_org AND m.id=p_membership
  AND EXISTS(SELECT 1 FROM hms.membership_branches mb WHERE mb.organization_id=p_org AND mb.membership_id=m.id AND mb.branch_id=p_branch) FOR UPDATE;
 IF NOT FOUND OR target.user_id=auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.memberships SET active=false WHERE id=target.id;
 UPDATE hms.staff_onboarding SET state='suspended',suspended_at=now(),suspended_by=auth.uid(),suspend_reason=trim(p_reason),updated_at=now() WHERE membership_id=target.id;
 DELETE FROM auth.sessions WHERE user_id=target.user_id; -- refresh tokens go with their sessions; the portal also bans the Auth user
 PERFORM hms_private.sec_event('staff.deactivated',auth.uid(),target.user_id,p_org,p_branch,'success',p_correlation);
 RETURN jsonb_build_object('ok',true,'userId',target.user_id);
END; $$;

-- Recovery and factor replacement: wipe factors and sessions, then the full verify -> confirm -> approve sequence repeats.
CREATE FUNCTION public.hms_v5_staff_reonboard(p_org uuid,p_branch uuid,p_membership uuid,p_reason text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target hms.memberships%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT m.* INTO target FROM hms.memberships m WHERE m.organization_id=p_org AND m.id=p_membership
  AND EXISTS(SELECT 1 FROM hms.membership_branches mb WHERE mb.organization_id=p_org AND mb.membership_id=m.id AND mb.branch_id=p_branch) FOR UPDATE;
 IF NOT FOUND OR target.user_id=auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.memberships SET active=false WHERE id=target.id;
 DELETE FROM auth.mfa_factors WHERE user_id=target.user_id;
 DELETE FROM auth.sessions WHERE user_id=target.user_id;
 INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,invited_by,invite_expires_at)
  VALUES(p_org,p_branch,target.id,target.user_id,'invited',auth.uid(),now()+make_interval(hours=>hms_private.policy_value(p_org,'invite_ttl_hours')))
 ON CONFLICT(membership_id) DO UPDATE SET state='invited',invited_by=auth.uid(),invited_at=now(),invite_expires_at=excluded.invite_expires_at,
  verified_by=NULL,verified_at=NULL,verification_method=NULL,verification_note=NULL,code_hash=NULL,code_expires_at=NULL,code_failures=0,
  confirmed_at=NULL,confirmed_factor_ids='{}',approved_by=NULL,approved_at=NULL,approved_factor_ids='{}',suspended_at=NULL,suspended_by=NULL,suspend_reason=NULL,updated_at=now();
 PERFORM hms_private.sec_event('staff.reonboard_started',auth.uid(),target.user_id,p_org,p_branch,'success',p_correlation);
 RETURN jsonb_build_object('ok',true,'userId',target.user_id);
END; $$;

-- ------------------------------------------------------------------------- owner-only attestation
-- NOT callable through the API (no grant). Run by the database owner for the first administrators and for the
-- fail-closed transition of existing staff, after confirming IN PERSON that the account's factor(s) are theirs.
CREATE FUNCTION hms_private.attest_staff(p_org_slug text,p_email text,p_method text,p_note text,p_confirm text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; uid uuid; m hms.memberships%ROWTYPE; br uuid; factors uuid[]; oid uuid;
BEGIN
 IF p_confirm IS DISTINCT FROM 'CONFIRMED_IN_PERSON' THEN RAISE EXCEPTION 'CONFIRMATION_REQUIRED'; END IF;
 IF p_method NOT IN ('in_person','second_channel') OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 3 AND 200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT id INTO org FROM hms.organizations WHERE slug=p_org_slug AND active;
 IF org IS NULL THEN RAISE EXCEPTION 'NO_SUCH_ORGANIZATION'; END IF;
 SELECT id INTO uid FROM auth.users WHERE lower(email)=lower(p_email);
 IF uid IS NULL THEN RAISE EXCEPTION 'NO_SUCH_USER'; END IF;
 SELECT * INTO m FROM hms.memberships WHERE organization_id=org AND user_id=uid;
 IF NOT FOUND THEN RAISE EXCEPTION 'NO_SUCH_MEMBERSHIP'; END IF;
 IF NOT m.active THEN RAISE EXCEPTION 'MEMBERSHIP_INACTIVE'; END IF; -- reactivation is an explicit separate decision
 SELECT branch_id INTO br FROM hms.membership_branches WHERE organization_id=org AND membership_id=m.id ORDER BY branch_id LIMIT 1;
 IF br IS NULL THEN RAISE EXCEPTION 'NO_SUCH_MEMBERSHIP'; END IF;
 factors:=hms_private.verified_factor_ids(uid);
 IF cardinality(factors)=0 THEN RAISE EXCEPTION 'NO_VERIFIED_FACTOR'; END IF;
 INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,source,verified_at,verification_method,verification_note,approved_at,approved_factor_ids,confirmed_at,confirmed_factor_ids)
  VALUES(org,br,m.id,uid,'active','owner_attestation',now(),p_method,trim(p_note),now(),factors,now(),factors)
 ON CONFLICT(membership_id) DO UPDATE SET state='active',source='owner_attestation',verified_at=now(),verification_method=p_method,verification_note=trim(p_note),
  approved_at=now(),approved_factor_ids=factors,confirmed_at=now(),confirmed_factor_ids=factors,code_hash=NULL,code_expires_at=NULL,code_failures=0,suspended_at=NULL,suspended_by=NULL,suspend_reason=NULL,updated_at=now()
 RETURNING id INTO oid;
 PERFORM hms_private.sec_event('onboarding.attested',NULL,uid,org,br,'success',NULL,jsonb_build_object('method',p_method,'factors',cardinality(factors)));
 RETURN oid;
END; $$;

-- --------------------------------------------------------------------------------------------- grants
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT p.oid::regprocedure sig,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'hms\_v5\_%' LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  IF r.proname='hms_v5_invite_staff' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',r.sig);
  ELSE EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.sig); END IF;
 END LOOP;
END $$;
COMMIT;
