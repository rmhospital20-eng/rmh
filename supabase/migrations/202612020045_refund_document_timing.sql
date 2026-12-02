BEGIN;
-- Preserve existing document ownership/finance logic; attach only the current policy-backed timing projection.
ALTER FUNCTION public.hms_v6_document(text,uuid) RENAME TO hms_v8_financial_document_base;
REVOKE ALL ON FUNCTION public.hms_v8_financial_document_base(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.hms_v6_document(p_kind text,p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb; org_slug text; branch_code text;
BEGIN
 d:=public.hms_v8_financial_document_base(p_kind,p_id);
 IF p_kind='refund' THEN
  SELECT o.slug,b.code INTO org_slug,branch_code FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id JOIN hms.organizations o ON o.id=i.organization_id JOIN hms.branches b ON b.id=i.branch_id WHERE r.id=p_id;
  d:=(d-'eta')||jsonb_build_object('refundInfo',public.hms_v6_refund_info(org_slug,branch_code));
 END IF;RETURN d;
END; $$;
REVOKE ALL ON FUNCTION public.hms_v6_document(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v6_document(text,uuid) TO authenticated;
COMMIT;
