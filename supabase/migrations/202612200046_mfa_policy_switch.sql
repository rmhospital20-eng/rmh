-- Authenticator (TOTP / AAL2) becomes a per-hospital security-policy setting.
--
-- Default is REQUIRED, so every existing and new hospital behaves exactly as before. The setting is not reachable
-- from the browser or the portal API: only the database owner can change it (hms.security_policy has no grants).
-- Turning it off lets existing, onboarded staff sign in with email and password alone; it does NOT remove the
-- organisation, membership, role, permission or care-assignment checks. Each change is written to hms.security_events.
--
-- Not changed here: onboarding of NEW staff (hms_v5_onboarding_confirm, approval) still enrols and approves an
-- authenticator, so inviting new staff still requires it.

ALTER TABLE hms.security_policy ADD COLUMN mfa_required boolean NOT NULL DEFAULT true;

-- Fails closed: a hospital without a policy row, or an unknown organisation, requires the authenticator.
CREATE FUNCTION hms_private.mfa_required(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT mfa_required FROM hms.security_policy WHERE organization_id=p_org),true); $$;

CREATE FUNCTION hms_private.log_mfa_policy_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.mfa_required IS DISTINCT FROM OLD.mfa_required THEN
  PERFORM hms_private.sec_event('policy.mfa_required_changed',auth.uid(),NULL,NEW.organization_id,NULL,'success',NULL,
   jsonb_build_object('mfa_required',NEW.mfa_required));
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER security_policy_mfa_audit AFTER INSERT OR UPDATE OF mfa_required ON hms.security_policy
 FOR EACH ROW EXECUTE FUNCTION hms_private.log_mfa_policy_change();

-- Onboarded and active (no authenticator conditions when the policy is off).
CREATE OR REPLACE FUNCTION hms_private.user_onboarding_active(p_user uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS (
  SELECT 1 FROM hms.staff_onboarding o JOIN hms.memberships m ON m.id=o.membership_id AND m.active
  WHERE o.user_id=p_user AND o.organization_id=p_org AND o.state='active'
   AND (NOT hms_private.mfa_required(p_org) OR (
    EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=p_user AND f.status='verified')
    AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=p_user AND f.status='verified' AND NOT (f.id=ANY(o.approved_factor_ids)))))); $$;

-- Every staff call. Required: live AAL2 session on an approved factor. Off: a live session of an active onboarded member.
CREATE OR REPLACE FUNCTION hms_private.staff_session_ok(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (
  SELECT 1 FROM auth.sessions s JOIN hms.staff_onboarding o ON o.user_id=s.user_id AND o.organization_id=p_org AND o.state='active'
  JOIN hms.memberships m ON m.id=o.membership_id AND m.active
  WHERE s.id=hms_private.current_session_id() AND s.user_id=auth.uid() AND (s.not_after IS NULL OR s.not_after>now())
   AND (NOT hms_private.mfa_required(p_org) OR (
    coalesce((auth.jwt()->>'aal')='aal2',false) AND s.aal='aal2'
    AND s.factor_id=ANY(o.approved_factor_ids)
    AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified')
    AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified' AND NOT (f.id=ANY(o.approved_factor_ids)))))); $$;

-- Same checks for an explicit user and session (service-mediated calls have no JWT of their own).
CREATE OR REPLACE FUNCTION hms_private.session_ok_for(p_user uuid,p_session uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_user IS NOT NULL AND p_session IS NOT NULL AND EXISTS (
  SELECT 1 FROM auth.sessions s JOIN hms.staff_onboarding o ON o.user_id=s.user_id AND o.organization_id=p_org AND o.state='active'
  JOIN hms.memberships m ON m.id=o.membership_id AND m.active
  WHERE s.id=p_session AND s.user_id=p_user AND (s.not_after IS NULL OR s.not_after>now())
   AND (NOT hms_private.mfa_required(p_org) OR (
    s.aal='aal2'
    AND s.factor_id=ANY(o.approved_factor_ids)
    AND EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified')
    AND NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=s.user_id AND f.status='verified' AND NOT (f.id=ANY(o.approved_factor_ids)))))); $$;

-- Step-up for sensitive permissions: a recent authenticator check, or nothing when the policy is off.
CREATE OR REPLACE FUNCTION hms_private.recent_mfa(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT hms_private.mfa_required(p_org) OR EXISTS(SELECT 1 FROM auth.mfa_amr_claims c WHERE c.session_id=hms_private.current_session_id() AND c.authentication_method='totp'
  AND c.updated_at>now()-make_interval(secs=>hms_private.policy_value(p_org,'recent_mfa_seconds'))); $$;
CREATE OR REPLACE FUNCTION hms_private.actor_recent_mfa(p_user uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT hms_private.mfa_required(p_org) OR EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.mfa_amr_claims c ON c.session_id=s.id AND c.authentication_method='totp'
  WHERE s.user_id=p_user AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now())
   AND c.updated_at>now()-make_interval(secs=>hms_private.policy_value(p_org,'recent_mfa_seconds'))); $$;
CREATE OR REPLACE FUNCTION hms_private.session_recent_mfa(p_session uuid,p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT hms_private.mfa_required(p_org) OR EXISTS(SELECT 1 FROM auth.mfa_amr_claims c WHERE c.session_id=p_session AND c.authentication_method='totp'
  AND c.updated_at>now()-make_interval(secs=>hms_private.policy_value(p_org,'recent_mfa_seconds'))); $$;

-- Staff context: the AAL2 claim is only demanded while the policy requires it (staff_session_ok decides the rest).
CREATE OR REPLACE FUNCTION public.hms_staff_context(p_slug text,p_branch text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('organizationId',o.id,'branchId',b.id,'name',p.display_name,'roles',jsonb_agg(DISTINCT ur.role_key),'permissions',(SELECT coalesce(jsonb_agg(DISTINCT rp.permission_key),'[]'::jsonb) FROM hms.user_roles u2 JOIN hms.role_permissions rp ON rp.role_key=u2.role_key WHERE u2.organization_id=o.id AND u2.branch_id=b.id AND u2.membership_id=m.id))
 FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.active JOIN hms.memberships m ON m.organization_id=o.id AND m.active AND m.user_id=auth.uid() JOIN hms.profiles p ON p.user_id=m.user_id JOIN hms.user_roles ur ON ur.organization_id=o.id AND ur.branch_id=b.id AND ur.membership_id=m.id
 WHERE o.slug=p_slug AND o.active AND b.code=p_branch AND (coalesce((auth.jwt()->>'aal')='aal2',false) OR NOT hms_private.mfa_required(o.id)) AND hms_private.staff_session_ok(o.id) GROUP BY o.id,b.id,p.display_name,m.id;
$$;

REVOKE ALL ON FUNCTION hms_private.mfa_required(uuid),hms_private.log_mfa_policy_change() FROM PUBLIC,anon,authenticated,service_role;
