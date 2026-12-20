-- Staff onboarding without an authenticator while the hospital policy allows it (follow-up to migration 046).
--
-- 046 let ONBOARDED staff sign in with email and password when hms.security_policy.mfa_required is false, but left the
-- onboarding of NEW staff untouched: confirmation still demanded an AAL2 session on exactly one verified authenticator.
-- This migration relaxes only those two authenticator conditions, and only while the policy is off:
--   * hms_v5_onboarding_confirm: AAL2 session and "exactly one verified factor" are required only if mfa_required.
-- Everything else is unchanged: the independent identity check by a second administrator, the 8-digit one-time code and
-- its five-attempt lock and expiry, the hourly attempt limits, the separate approval step, and every role, branch,
-- permission and care-assignment check. Approval already compares the verified factor set with the confirmed one, which
-- is simply empty on both sides when no authenticator exists.
--
-- Default and failure mode stay "required": a hospital without a policy row requires the authenticator. If the policy is
-- later turned back on, an account approved without an authenticator has no verified factor and fails closed
-- (user_onboarding_active / staff_session_ok) until it is onboarded again WITH an authenticator.
--
-- Also adds hms_v5_onboarding_status(): lets the login screen of an invited person (signed in with a password only)
-- learn whether an authenticator is needed and where their onboarding stands, without exposing anything about anyone else.

CREATE OR REPLACE FUNCTION public.hms_v5_onboarding_confirm(p_code text,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); o hms.staff_onboarding%ROWTYPE; sid uuid; fid uuid; factors uuid[]; tries integer; need_mfa boolean;
BEGIN
 IF uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 SELECT * INTO o FROM hms.staff_onboarding WHERE user_id=uid AND state='identity_verified' ORDER BY updated_at DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','NOT_AWAITING_CODE'); END IF;
 need_mfa:=hms_private.mfa_required(o.organization_id);
 SELECT count(*) INTO tries FROM hms.security_events WHERE target_user_id=uid AND event_type IN ('onboarding.code_failed','onboarding.code_locked','onboarding.code_expired') AND occurred_at>now()-interval '1 hour';
 IF tries>=15 THEN
  PERFORM hms_private.sec_event('onboarding.confirm_rate_limited',NULL,uid,o.organization_id,o.branch_id,'denied',p_correlation);
  RETURN jsonb_build_object('ok',false,'reason','RATE_LIMITED');
 END IF;
 IF need_mfa THEN
  sid:=hms_private.current_session_id();
  SELECT s.factor_id INTO fid FROM auth.sessions s WHERE s.id=sid AND s.user_id=uid AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now());
  IF fid IS NULL OR NOT EXISTS(SELECT 1 FROM auth.mfa_factors f WHERE f.id=fid AND f.user_id=uid AND f.status='verified') THEN RETURN jsonb_build_object('ok',false,'reason','AAL2_REQUIRED'); END IF;
 END IF;
 IF o.invite_expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'reason','INVITATION_EXPIRED'); END IF;
 IF o.code_expires_at<=now() THEN
  UPDATE hms.staff_onboarding SET state='invited',code_hash=NULL,code_expires_at=NULL,code_failures=0,updated_at=now() WHERE id=o.id;
  PERFORM hms_private.sec_event('onboarding.code_expired',NULL,uid,o.organization_id,o.branch_id,'failed',p_correlation);
  RETURN jsonb_build_object('ok',false,'reason','CODE_EXPIRED');
 END IF;
 factors:=hms_private.verified_factor_ids(uid);
 IF need_mfa AND cardinality(factors)<>1 THEN RETURN jsonb_build_object('ok',false,'reason','FACTOR_COUNT'); END IF;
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
 PERFORM hms_private.sec_event('onboarding.confirmed',uid,uid,o.organization_id,o.branch_id,'success',p_correlation,jsonb_build_object('authenticator_required',need_mfa));
 RETURN jsonb_build_object('ok',true);
END; $$;

-- The caller's own onboarding only: its state and whether the hospital requires an authenticator. NULL when there is none.
CREATE FUNCTION public.hms_v5_onboarding_status() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('state',o.state,'mfaRequired',hms_private.mfa_required(o.organization_id))
 FROM hms.staff_onboarding o WHERE o.user_id=auth.uid() ORDER BY o.updated_at DESC LIMIT 1; $$;
REVOKE ALL ON FUNCTION public.hms_v5_onboarding_status() FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v5_onboarding_status() TO authenticated;
