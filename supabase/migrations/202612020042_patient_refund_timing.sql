BEGIN;
-- Timing is an independently approved policy reference, not an implicit 3-5 day default.
-- No existing fee, deduction, refund amount or financial transaction is changed.
ALTER TABLE hms.finance_settings ADD COLUMN refund_timing_policy uuid REFERENCES hms.policy_versions(id),
 ADD COLUMN refund_timing_reference text CHECK(length(refund_timing_reference) BETWEEN 5 AND 300),
 ADD COLUMN refund_timing_by uuid REFERENCES auth.users(id), ADD COLUMN refund_timing_at timestamptz;
CREATE FUNCTION hms_private.refund_timing_invalidate() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.refund_eta_min_days IS DISTINCT FROM OLD.refund_eta_min_days OR NEW.refund_eta_max_days IS DISTINCT FROM OLD.refund_eta_max_days THEN
  NEW.refund_timing_policy:=NULL;NEW.refund_timing_reference:=NULL;NEW.refund_timing_by:=NULL;NEW.refund_timing_at:=NULL;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER refund_timing_invalidate BEFORE UPDATE ON hms.finance_settings FOR EACH ROW EXECUTE FUNCTION hms_private.refund_timing_invalidate();
CREATE FUNCTION public.hms_v8_refund_timing(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.finance_settings; p hms.policy_versions;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'finance.settings') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO f FROM hms.finance_settings WHERE organization_id=p_org AND branch_id=p_branch;
 p:=hms_private.policy_current(p_org,'refund');
 RETURN jsonb_build_object('version',f.updated_at,'minDays',f.refund_eta_min_days,'maxDays',f.refund_eta_max_days,'policyId',p.id,'policyVersion',p.version,
  'approved',f.refund_timing_policy=p.id AND f.refund_timing_at IS NOT NULL,'reference',f.refund_timing_reference,'approvedAt',f.refund_timing_at);
END; $$;
CREATE FUNCTION public.hms_v8_refund_timing_set(p_org uuid,p_branch uuid,p_expected timestamptz,p_policy uuid,p_reference text,p_confirm boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.finance_settings; p hms.policy_versions;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'finance.settings') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT hms_private.recent_mfa(p_org) THEN RAISE EXCEPTION 'STEP_UP_REQUIRED'; END IF;
 SELECT * INTO f FROM hms.finance_settings WHERE organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND OR f.updated_at IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF p_policy IS NOT NULL THEN
  p:=hms_private.policy_current(p_org,'refund');
  IF p.id IS DISTINCT FROM p_policy OR p_confirm IS NOT TRUE OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'LEGAL_APPROVAL_REQUIRED'; END IF;
 END IF;
 UPDATE hms.finance_settings SET refund_timing_policy=p_policy,refund_timing_reference=CASE WHEN p_policy IS NOT NULL THEN trim(p_reference) END,
  refund_timing_by=CASE WHEN p_policy IS NOT NULL THEN auth.uid() END,refund_timing_at=CASE WHEN p_policy IS NOT NULL THEN now() END,updated_at=clock_timestamp() WHERE organization_id=p_org AND branch_id=p_branch;
 PERFORM hms_private.v3_audit(p_org,p_branch,CASE WHEN p_policy IS NULL THEN 'finance.refund_timing.withdraw' ELSE 'finance.refund_timing.approve' END,'branch',p_branch);
END; $$;
CREATE OR REPLACE FUNCTION public.hms_v6_refund_info(p_slug text,p_branch text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN f.refund_timing_at IS NOT NULL AND f.refund_timing_policy=(hms_private.policy_current(o.id,'refund')).id THEN
  jsonb_build_object('etaMinDays',f.refund_eta_min_days,'etaMaxDays',f.refund_eta_max_days,'method','Original payment method','estimate',true,'approved',true,'basis','published_policy','workingDays',true,'startsFrom','refund_initiation','policyVersion',(hms_private.policy_current(o.id,'refund')).version)
 ELSE jsonb_build_object('method','Original payment method','estimate',false,'approved',false) END
 FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.code=p_branch AND b.active LEFT JOIN hms.finance_settings f ON f.organization_id=o.id AND f.branch_id=b.id WHERE o.slug=p_slug AND o.active;
$$;
REVOKE ALL ON FUNCTION public.hms_v8_refund_timing(uuid,uuid),public.hms_v8_refund_timing_set(uuid,uuid,timestamptz,uuid,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v8_refund_timing(uuid,uuid),public.hms_v8_refund_timing_set(uuid,uuid,timestamptz,uuid,text,boolean) TO authenticated;
REVOKE ALL ON FUNCTION hms_private.refund_timing_invalidate() FROM PUBLIC,anon,authenticated;
COMMIT;
