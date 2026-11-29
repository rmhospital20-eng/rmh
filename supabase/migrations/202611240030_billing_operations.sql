BEGIN;
-- Phase 3 (part 2): billing operations. Append-only; 001-029 untouched.
-- Collection (partial, no overpayment), charges and discounts, credit notes, offline reversals (two people), refunds with approval,
-- rejection, failure and retry, reconciliation issues, webhook helpers and the document data for printing.

-- ================================================================================================ settings and catalogue
CREATE FUNCTION hms_private.finance_row(p_org uuid,p_branch uuid) RETURNS hms.finance_settings LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.finance_settings%ROWTYPE;
BEGIN
 SELECT * INTO f FROM hms.finance_settings WHERE organization_id=p_org AND branch_id=p_branch;
 IF NOT FOUND THEN f.organization_id:=p_org; f.branch_id:=p_branch; f.fy_start_month:=4; f.number_scope:='organization'; f.invoice_prefix:='INV'; f.receipt_prefix:='RCP'; f.credit_note_prefix:='CN';
  f.gst_registered:=false; f.refund_eta_min_days:=3; f.refund_eta_max_days:=5; f.discount_approval_paise:=50000; f.offline_methods:=ARRAY['cash','upi_offline','card_offline','bank_transfer']; END IF;
 RETURN f;
END; $$;
CREATE FUNCTION public.hms_v6_finance_get(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.finance_settings%ROWTYPE;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'billing.read') OR hms_private.staff_permission(p_org,p_branch,'finance.settings')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 f:=hms_private.finance_row(p_org,p_branch);
 RETURN jsonb_build_object('fyStartMonth',f.fy_start_month,'numberScope',f.number_scope,'invoicePrefix',f.invoice_prefix,'receiptPrefix',f.receipt_prefix,'creditNotePrefix',f.credit_note_prefix,
  'gstRegistered',f.gst_registered,'gstin',f.gstin,'taxNote',f.tax_note,'refundEtaMinDays',f.refund_eta_min_days,'refundEtaMaxDays',f.refund_eta_max_days,'discountApprovalPaise',f.discount_approval_paise,
  'offlineMethods',to_jsonb(f.offline_methods),'legalName',f.legal_name,'addressText',f.address_text,'phone',f.phone,'email',f.email,
  'services',coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'code',s.code,'name',s.name,'pricePaise',s.price_paise,'active',s.active) ORDER BY s.code) FROM hms.service_catalog s WHERE s.organization_id=p_org),'[]'::jsonb));
END; $$;
CREATE FUNCTION public.hms_v6_finance_set(p_org uuid,p_branch uuid,p_args jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.finance_settings%ROWTYPE; m text[];
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'finance.settings') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_typeof(p_args)<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 f:=hms_private.finance_row(p_org,p_branch);
 IF p_args ? 'offlineMethods' THEN
  SELECT array_agg(x) INTO m FROM jsonb_array_elements_text(p_args->'offlineMethods') x;
  IF m IS NULL OR EXISTS(SELECT 1 FROM unnest(m) v WHERE v NOT IN ('cash','upi_offline','card_offline','bank_transfer','other_offline')) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  f.offline_methods:=m;
 END IF;
 INSERT INTO hms.finance_settings(organization_id,branch_id,fy_start_month,number_scope,invoice_prefix,receipt_prefix,credit_note_prefix,gst_registered,gstin,tax_note,refund_eta_min_days,refund_eta_max_days,discount_approval_paise,offline_methods,legal_name,address_text,phone,email)
 VALUES(p_org,p_branch,coalesce((p_args->>'fyStartMonth')::smallint,f.fy_start_month),coalesce(nullif(p_args->>'numberScope',''),f.number_scope),coalesce(nullif(p_args->>'invoicePrefix',''),f.invoice_prefix),coalesce(nullif(p_args->>'receiptPrefix',''),f.receipt_prefix),coalesce(nullif(p_args->>'creditNotePrefix',''),f.credit_note_prefix),
  coalesce((p_args->>'gstRegistered')::boolean,f.gst_registered),(CASE WHEN p_args ? 'gstin' THEN nullif(p_args->>'gstin','') ELSE f.gstin END),(CASE WHEN p_args ? 'taxNote' THEN nullif(p_args->>'taxNote','') ELSE f.tax_note END),
  coalesce((p_args->>'refundEtaMinDays')::smallint,f.refund_eta_min_days),coalesce((p_args->>'refundEtaMaxDays')::smallint,f.refund_eta_max_days),coalesce((p_args->>'discountApprovalPaise')::bigint,f.discount_approval_paise),f.offline_methods,
  (CASE WHEN p_args ? 'legalName' THEN nullif(p_args->>'legalName','') ELSE f.legal_name END),(CASE WHEN p_args ? 'addressText' THEN nullif(p_args->>'addressText','') ELSE f.address_text END),(CASE WHEN p_args ? 'phone' THEN nullif(p_args->>'phone','') ELSE f.phone END),(CASE WHEN p_args ? 'email' THEN nullif(p_args->>'email','') ELSE f.email END))
 ON CONFLICT(organization_id,branch_id) DO UPDATE SET fy_start_month=EXCLUDED.fy_start_month,number_scope=EXCLUDED.number_scope,invoice_prefix=EXCLUDED.invoice_prefix,receipt_prefix=EXCLUDED.receipt_prefix,credit_note_prefix=EXCLUDED.credit_note_prefix,
  gst_registered=EXCLUDED.gst_registered,gstin=EXCLUDED.gstin,tax_note=EXCLUDED.tax_note,refund_eta_min_days=EXCLUDED.refund_eta_min_days,refund_eta_max_days=EXCLUDED.refund_eta_max_days,discount_approval_paise=EXCLUDED.discount_approval_paise,
  offline_methods=EXCLUDED.offline_methods,legal_name=EXCLUDED.legal_name,address_text=EXCLUDED.address_text,phone=EXCLUDED.phone,email=EXCLUDED.email,updated_at=now();
 PERFORM hms_private.v3_audit(p_org,p_branch,'finance.settings.update','branch',p_branch);
END; $$;
CREATE FUNCTION public.hms_v6_service_save(p_org uuid,p_branch uuid,p_id uuid,p_code text,p_name text,p_price bigint,p_active boolean) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE sid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'finance.settings') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_price IS NULL OR p_price<0 OR p_active IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_id IS NULL THEN INSERT INTO hms.service_catalog(organization_id,code,name,price_paise,active) VALUES(p_org,upper(trim(p_code)),trim(p_name),p_price,p_active) RETURNING id INTO sid;
 ELSE UPDATE hms.service_catalog SET name=trim(p_name),price_paise=p_price,active=p_active WHERE id=p_id AND organization_id=p_org RETURNING id INTO sid; IF sid IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'finance.service.save','branch',p_branch);
 RETURN sid;
END; $$;
-- Public (patient-facing) refund information: configurable estimate, never a settlement guarantee.
CREATE FUNCTION public.hms_v6_refund_info(p_slug text,p_branch text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('etaMinDays',coalesce(f.refund_eta_min_days,3),'etaMaxDays',coalesce(f.refund_eta_max_days,5),'method','Original payment method','estimate',true)
 FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.code=p_branch LEFT JOIN hms.finance_settings f ON f.organization_id=o.id AND f.branch_id=b.id WHERE o.slug=p_slug; $$;

-- ================================================================================================ collection
CREATE FUNCTION hms_private.lock_visit(p_invoice uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE slot uuid; aid uuid;
BEGIN
 SELECT a.slot_id,a.id INTO slot,aid FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE i.id=p_invoice;
 IF aid IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 PERFORM 1 FROM hms.appointment_slots WHERE id=slot FOR UPDATE;
 PERFORM 1 FROM hms.appointments WHERE id=aid FOR UPDATE;
 PERFORM 1 FROM hms.invoices WHERE id=p_invoice FOR UPDATE;
END; $$;
CREATE TABLE hms.cash_closings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, business_date date NOT NULL,
 opening_paise bigint NOT NULL CHECK(opening_paise>=0), receipts_paise bigint NOT NULL CHECK(receipts_paise>=0), refunds_paise bigint NOT NULL CHECK(refunds_paise>=0), reversals_paise bigint NOT NULL CHECK(reversals_paise>=0),
 expected_paise bigint NOT NULL, counted_paise bigint NOT NULL CHECK(counted_paise>=0), difference_paise bigint GENERATED ALWAYS AS (counted_paise-expected_paise) STORED,
 explanation text CHECK(explanation IS NULL OR length(explanation) BETWEEN 3 AND 300), closed_by uuid NOT NULL REFERENCES auth.users(id), closed_at timestamptz NOT NULL DEFAULT now(),
 CHECK(counted_paise=expected_paise OR explanation IS NOT NULL), UNIQUE(organization_id,branch_id,business_date), FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
ALTER TABLE hms.cash_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.cash_closings FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_cash_closings BEFORE UPDATE OR DELETE ON hms.cash_closings FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only();
CREATE TRIGGER no_truncate_cash_closings BEFORE TRUNCATE ON hms.cash_closings FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

CREATE FUNCTION hms_private.business_day_closed(p_branch uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM hms.cash_closings c JOIN hms.branches b ON b.id=c.branch_id WHERE c.branch_id=p_branch AND c.business_date=(now() AT TIME ZONE b.timezone)::date); $$;

CREATE FUNCTION hms_private.record_payment(p_invoice uuid,p_amount bigint,p_method text,p_label text,p_reference text,p_actor uuid,p_request uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE; a hms.appointments%ROWTYPE; fs hms.finance_settings%ROWTYPE; bal bigint; pid uuid;
BEGIN
 SELECT * INTO i FROM hms.invoices WHERE id=p_invoice;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF p_request IS NOT NULL THEN SELECT id INTO pid FROM hms.payments WHERE organization_id=i.organization_id AND request_id=p_request; IF pid IS NOT NULL THEN RETURN pid; END IF; END IF;
 PERFORM hms_private.lock_visit(p_invoice);
 SELECT * INTO i FROM hms.invoices WHERE id=p_invoice; SELECT * INTO a FROM hms.appointments WHERE id=i.appointment_id;
 fs:=hms_private.finance_row(i.organization_id,i.branch_id);
 IF a.status NOT IN ('confirmed','checked_in','in_consultation','completed') OR i.status<>'issued' THEN RAISE EXCEPTION 'NOT_PAYABLE'; END IF;
 IF p_method IS NULL OR NOT (p_method=ANY(fs.offline_methods)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_method='other_offline' AND (p_label IS NULL OR length(trim(p_label)) NOT BETWEEN 2 AND 40) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_amount IS NULL OR p_amount<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 bal:=hms_private.invoice_balance(i.id);
 IF p_amount>bal THEN RAISE EXCEPTION 'OVERPAYMENT'; END IF;
 IF p_method='cash' AND hms_private.business_day_closed(i.branch_id) THEN RAISE EXCEPTION 'DAY_CLOSED'; END IF;
 INSERT INTO hms.payments(organization_id,invoice_id,method,amount_paise,status,captured_at,received_by,reference,method_label,request_id)
 VALUES(i.organization_id,i.id,p_method,p_amount,'captured',now(),p_actor,nullif(trim(coalesce(p_reference,'')),''),nullif(trim(coalesce(p_label,'')),''),p_request) RETURNING id INTO pid;
 PERFORM hms_private.settle_if_paid(i.id);
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(i.organization_id,i.branch_id,p_actor,'payment.offline_collect','payment',pid,'success');
 RETURN pid;
END; $$;

-- Billing staff record what was actually collected. A reference is required for non-cash methods; it is a record, not proof.
CREATE FUNCTION public.hms_v6_collect(p_org uuid,p_branch uuid,p_appointment uuid,p_amount bigint,p_method text,p_label text,p_reference text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE; pid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'payments.collect') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO i FROM hms.invoices WHERE appointment_id=p_appointment AND organization_id=p_org AND branch_id=p_branch;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_request IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_method IN ('upi_offline','card_offline','bank_transfer') AND (p_reference IS NULL OR length(trim(p_reference)) NOT BETWEEN 3 AND 60) THEN RAISE EXCEPTION 'REFERENCE_REQUIRED'; END IF;
 pid:=hms_private.record_payment(i.id,p_amount,p_method,p_label,p_reference,auth.uid(),p_request);
 RETURN jsonb_build_object('paymentId',pid,'receiptNumber',(SELECT receipt_number FROM hms.receipts WHERE payment_id=pid),'money',hms_private.invoice_money(i.id));
END; $$;
-- Legacy full-balance collection keeps its signature and error codes; it now respects discounts, charges and part payments.
CREATE OR REPLACE FUNCTION public.hms_collect_offline(p_id uuid,p_method text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; i hms.invoices%ROWTYPE;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_id;
 IF NOT FOUND OR NOT hms_private.staff_permission(a.organization_id,a.branch_id,'payments.collect') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_method IS NULL OR p_method NOT IN ('cash','upi_offline','card_offline','bank_transfer') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO i FROM hms.invoices WHERE appointment_id=a.id;
 IF a.payment_choice<>'hospital' OR a.status NOT IN ('confirmed','checked_in','in_consultation','completed') OR i.status<>'issued' OR hms_private.invoice_balance(i.id)<=0 THEN RAISE EXCEPTION 'NOT_PAYABLE'; END IF;
 PERFORM hms_private.record_payment(i.id,hms_private.invoice_balance(i.id),p_method,NULL,NULL,auth.uid(),NULL);
END; $$;

-- ================================================================================================ charges and discounts
CREATE FUNCTION public.hms_v6_adjust(p_org uuid,p_branch uuid,p_appointment uuid,p_kind text,p_service uuid,p_quantity integer,p_amount bigint,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE; a hms.appointments%ROWTYPE; sv hms.service_catalog%ROWTYPE; fs hms.finance_settings%ROWTYPE; bal bigint; amt bigint; approver uuid; desc_text text; why text:=nullif(trim(coalesce(p_reason,'')),'');
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'invoices.adjust') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO i FROM hms.invoices WHERE appointment_id=p_appointment AND organization_id=p_org AND branch_id=p_branch;
 IF NOT FOUND OR p_kind IS NULL OR p_kind NOT IN ('service_charge','discount') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.lock_visit(i.id);
 SELECT * INTO i FROM hms.invoices WHERE id=i.id; SELECT * INTO a FROM hms.appointments WHERE id=i.appointment_id;
 IF a.status NOT IN ('confirmed','checked_in','in_consultation','completed') OR i.status NOT IN ('issued','settled') OR EXISTS(SELECT 1 FROM hms.payment_orders po WHERE po.invoice_id=i.id AND po.status='created') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 fs:=hms_private.finance_row(p_org,p_branch);
 IF p_kind='service_charge' THEN
  IF p_quantity IS NULL OR p_quantity NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  SELECT * INTO sv FROM hms.service_catalog WHERE id=p_service AND organization_id=p_org AND active;
  IF NOT FOUND OR sv.price_paise<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  amt:=sv.price_paise*p_quantity; desc_text:=sv.name;
  INSERT INTO hms.invoice_adjustments(organization_id,branch_id,invoice_id,kind,service_id,description,quantity,amount_paise,reason,created_by) VALUES(p_org,p_branch,i.id,'service_charge',sv.id,desc_text,p_quantity,amt,why,auth.uid());
  IF i.status='settled' THEN UPDATE hms.invoices SET status='issued' WHERE id=i.id; END IF;
 ELSE
  IF i.status<>'issued' OR why IS NULL OR length(why) NOT BETWEEN 3 AND 200 OR p_amount IS NULL OR p_amount<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  bal:=hms_private.invoice_balance(i.id);
  IF p_amount>bal THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  IF p_amount>fs.discount_approval_paise THEN
   IF NOT hms_private.staff_permission(p_org,p_branch,'discounts.approve') THEN RAISE EXCEPTION 'APPROVAL_REQUIRED'; END IF;
   approver:=auth.uid();
  END IF;
  INSERT INTO hms.invoice_adjustments(organization_id,branch_id,invoice_id,kind,description,quantity,amount_paise,reason,created_by,approved_by) VALUES(p_org,p_branch,i.id,'discount','Discount',1,p_amount,why,auth.uid(),approver);
  PERFORM hms_private.settle_if_paid(i.id);
 END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'invoice.'||p_kind,'invoice',i.id);
 RETURN hms_private.invoice_money(i.id);
END; $$;
-- A correction after payment: the invoice value is reduced by a credit note; any resulting overpayment is then refunded through the refund workflow.
CREATE FUNCTION public.hms_v6_credit_note(p_org uuid,p_branch uuid,p_appointment uuid,p_amount bigint,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE; m jsonb; cid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'refunds.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO i FROM hms.invoices WHERE appointment_id=p_appointment AND organization_id=p_org AND branch_id=p_branch;
 IF NOT FOUND OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 OR p_amount IS NULL OR p_amount<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 PERFORM hms_private.lock_visit(i.id);
 m:=hms_private.invoice_money(i.id);
 IF i.status NOT IN ('issued','settled') OR p_amount>(m->>'netPaise')::bigint THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 cid:=hms_private.issue_credit_note(i.id,'correction',p_amount,trim(p_reason),NULL,auth.uid());
 PERFORM hms_private.settle_if_paid(i.id);
 PERFORM hms_private.v3_audit(p_org,p_branch,'invoice.credit_note','invoice',i.id);
 RETURN jsonb_build_object('creditNoteId',cid,'number',(SELECT credit_note_number FROM hms.credit_notes WHERE id=cid),'money',hms_private.invoice_money(i.id));
END; $$;

-- ================================================================================================ offline payment reversal (two people)
CREATE FUNCTION public.hms_v6_reversal_request(p_org uuid,p_branch uuid,p_payment uuid,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p hms.payments%ROWTYPE; i hms.invoices%ROWTYPE; rid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'payments.reverse.request') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO p FROM hms.payments WHERE id=p_payment AND organization_id=p_org; SELECT * INTO i FROM hms.invoices WHERE id=p.invoice_id AND branch_id=p_branch;
 IF p.id IS NULL OR i.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p.method IN ('razorpay','transfer') OR p.status<>'captured' OR NOT p.applied OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300 OR EXISTS(SELECT 1 FROM hms.refunds r WHERE r.payment_id=p.id) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 INSERT INTO hms.payment_reversals(organization_id,branch_id,payment_id,invoice_id,amount_paise,reason,requested_by) VALUES(p_org,p_branch,p.id,i.id,p.amount_paise,trim(p_reason),auth.uid()) RETURNING id INTO rid;
 PERFORM hms_private.v3_audit(p_org,p_branch,'payment.reversal.request','payment',p.id);
 RETURN rid;
END; $$;
CREATE FUNCTION public.hms_v6_reversal_decide(p_org uuid,p_branch uuid,p_id uuid,p_approve boolean,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.payment_reversals%ROWTYPE; i hms.invoices%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'payments.reverse.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO r FROM hms.payment_reversals WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND OR r.status<>'requested' OR p_approve IS NULL OR (NOT p_approve AND (p_note IS NULL OR length(trim(p_note))<3)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF r.requested_by=auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL'; END IF;
 PERFORM hms_private.lock_visit(r.invoice_id);
 IF p_approve THEN
  IF NOT EXISTS(SELECT 1 FROM hms.payments WHERE id=r.payment_id AND status='captured' AND applied) OR EXISTS(SELECT 1 FROM hms.refunds WHERE payment_id=r.payment_id) THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE hms.payment_reversals SET status='approved',decided_by=auth.uid(),decided_at=now(),decision_note=nullif(trim(coalesce(p_note,'')),'') WHERE id=r.id;
  UPDATE hms.payments SET status='reversed' WHERE id=r.payment_id;
  SELECT * INTO i FROM hms.invoices WHERE id=r.invoice_id;
  IF i.status='settled' AND hms_private.invoice_balance(i.id)>0 THEN UPDATE hms.invoices SET status='issued' WHERE id=i.id; END IF;
 ELSE
  UPDATE hms.payment_reversals SET status='rejected',decided_by=auth.uid(),decided_at=now(),decision_note=trim(p_note) WHERE id=r.id;
 END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'payment.reversal.'||(CASE WHEN p_approve THEN 'approve' ELSE 'reject' END),'payment',r.payment_id);
 RETURN jsonb_build_object('ok',true,'money',hms_private.invoice_money(r.invoice_id));
END; $$;
CREATE FUNCTION public.hms_v6_reversals(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'billing.read')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."requestedAt" DESC),'[]'::jsonb) FROM (
  SELECT r.id,r.status,r.reason,r.amount_paise AS "amountPaise",r.requested_at AS "requestedAt",r.decided_at AS "decidedAt",r.decision_note AS "decisionNote",p.method,p.reference,i.invoice_number AS "invoiceNumber",
   (SELECT display_name FROM hms.profiles WHERE user_id=r.requested_by) AS "requestedBy",(r.requested_by=auth.uid()) AS "mine"
  FROM hms.payment_reversals r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=r.invoice_id WHERE r.organization_id=p_org AND r.branch_id=p_branch ORDER BY r.requested_at DESC LIMIT 100) q);
END; $$;

-- ================================================================================================ refunds
CREATE FUNCTION hms_private.refund_reserved(p_payment uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(sum(amount_paise),0) FROM hms.refunds WHERE payment_id=p_payment AND status<>'rejected'; $$;
CREATE FUNCTION hms_private.refund_create(p_payment uuid,p_amount bigint,p_kind text,p_note text,p_request uuid,p_actor uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p hms.payments%ROWTYPE; i hms.invoices%ROWTYPE; rid uuid; remaining bigint;
BEGIN
 SELECT * INTO p FROM hms.payments WHERE id=p_payment;
 SELECT * INTO i FROM hms.invoices WHERE id=p.invoice_id;
 IF p.id IS NULL OR p_request IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT id INTO rid FROM hms.refunds WHERE organization_id=p.organization_id AND idempotency_key=p_request::text; IF rid IS NOT NULL THEN RETURN rid; END IF;
 PERFORM hms_private.lock_visit(i.id);
 SELECT * INTO p FROM hms.payments WHERE id=p_payment FOR UPDATE;
 IF p.status NOT IN ('captured','partially_refunded','reconciliation_required') OR p.method='transfer' THEN RAISE EXCEPTION 'NOT_REFUNDABLE'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('cancellation','full','partial','duplicate_payment','transfer_difference','other') OR p_amount IS NULL OR p_amount<=0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 remaining:=p.amount_paise-hms_private.refund_reserved(p.id);
 IF p_amount>remaining THEN RAISE EXCEPTION 'REFUND_EXCEEDS_COLLECTED'; END IF;
 IF NOT p.applied THEN
  IF p_kind NOT IN ('duplicate_payment','other') OR p_amount<>remaining THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 ELSE
  IF p_kind='duplicate_payment' OR (p_kind='full' AND p_amount<>remaining) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  IF p_amount>(hms_private.invoice_money(i.id)->>'netReceivedPaise')::bigint THEN RAISE EXCEPTION 'REFUND_EXCEEDS_COLLECTED'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM hms.refunds WHERE payment_id=p.id AND status IN ('requested','approved','processing')) THEN RAISE EXCEPTION 'REFUND_IN_PROGRESS'; END IF;
 rid:=gen_random_uuid();
 INSERT INTO hms.refunds(id,organization_id,payment_id,amount_paise,status,reason_code,idempotency_key,kind,note,requested_by) VALUES(rid,p.organization_id,p.id,p_amount,'requested',p_kind,p_request::text,p_kind,nullif(trim(coalesce(p_note,'')),''),p_actor);
 RETURN rid;
END; $$;
CREATE FUNCTION public.hms_v6_refund_request(p_org uuid,p_branch uuid,p_payment uuid,p_amount bigint,p_kind text,p_note text,p_request uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rid uuid;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'payments.collect') OR hms_private.staff_permission(p_org,p_branch,'refunds.approve')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.payments p JOIN hms.invoices i ON i.id=p.invoice_id WHERE p.id=p_payment AND p.organization_id=p_org AND i.branch_id=p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 rid:=hms_private.refund_create(p_payment,p_amount,p_kind,p_note,p_request,auth.uid());
 PERFORM hms_private.v3_audit(p_org,p_branch,'refund.request','refund',rid);
 RETURN rid;
END; $$;
CREATE FUNCTION public.hms_v6_refund_decide(p_org uuid,p_branch uuid,p_refund uuid,p_approve boolean,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'refunds.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT r2.* INTO r FROM hms.refunds r2 JOIN hms.payments p ON p.id=r2.payment_id JOIN hms.invoices i ON i.id=p.invoice_id WHERE r2.id=p_refund AND r2.organization_id=p_org AND i.branch_id=p_branch FOR UPDATE OF r2;
 IF NOT FOUND OR r.status<>'requested' OR p_approve IS NULL OR (NOT p_approve AND (p_note IS NULL OR length(trim(p_note))<3)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF r.requested_by IS NOT NULL AND r.requested_by=auth.uid() THEN RAISE EXCEPTION 'SELF_APPROVAL'; END IF;
 IF p_approve THEN UPDATE hms.refunds SET status='approved',approved_by=auth.uid(),decided_at=now(),decision_note=nullif(trim(coalesce(p_note,'')),'') WHERE id=r.id;
 ELSE
  UPDATE hms.refunds SET status='rejected',decided_at=now(),decision_note=trim(p_note) WHERE id=r.id;
  UPDATE hms.reconciliation_issues SET status='open',refund_id=NULL WHERE refund_id=r.id AND status='refund_requested';
 END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'refund.'||(CASE WHEN p_approve THEN 'approve' ELSE 'reject' END),'refund',r.id);
 RETURN jsonb_build_object('ok',true,'status',(SELECT status FROM hms.refunds WHERE id=r.id));
END; $$;
-- Moves an approved (or failed) refund into processing exactly once and tells the caller how to pay it out.
CREATE FUNCTION public.hms_v6_refund_dispatch(p_org uuid,p_branch uuid,p_refund uuid,p_provider_ready boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE; p hms.payments%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'refunds.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT r2.* INTO r FROM hms.refunds r2 JOIN hms.payments p2 ON p2.id=r2.payment_id JOIN hms.invoices i ON i.id=p2.invoice_id WHERE r2.id=p_refund AND r2.organization_id=p_org AND i.branch_id=p_branch FOR UPDATE OF r2;
 IF NOT FOUND OR r.status NOT IN ('approved','failed') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 SELECT * INTO p FROM hms.payments WHERE id=r.payment_id;
 IF r.status='failed' AND r.provider_refund_id IS NOT NULL THEN RAISE EXCEPTION 'REFUND_REVIEW'; END IF;
 -- A provider refund is not started while the provider is not configured; the refund simply stays approved.
 IF p.method='razorpay' AND p_provider_ready IS NOT TRUE THEN RAISE EXCEPTION 'CONFIGURATION_REQUIRED'; END IF;
 UPDATE hms.refunds SET status='processing',attempts=attempts+1 WHERE id=r.id;
 PERFORM hms_private.v3_audit(p_org,p_branch,'refund.dispatch','refund',r.id);
 RETURN jsonb_build_object('mode',(CASE WHEN p.method='razorpay' THEN 'provider' ELSE 'manual' END),'refundId',r.id,'paymentId',p.provider_payment_id,'amount',r.amount_paise,'providerRefundId',r.provider_refund_id,'receipt','RF-'||replace(r.id::text,'-',''));
END; $$;
-- Shared by provider confirmations and manual payouts: payment status, credit note, order status, issue closure.
CREATE FUNCTION hms_private.finish_refund(p_refund uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE; p hms.payments%ROWTYPE; i hms.invoices%ROWTYPE; a hms.appointments%ROWTYPE; total bigint; k text; cnkind text;
BEGIN
 SELECT * INTO r FROM hms.refunds WHERE id=p_refund; SELECT * INTO p FROM hms.payments WHERE id=r.payment_id; SELECT * INTO i FROM hms.invoices WHERE id=p.invoice_id; SELECT * INTO a FROM hms.appointments WHERE id=i.appointment_id;
 SELECT coalesce(sum(amount_paise),0) INTO total FROM hms.refunds WHERE payment_id=p.id AND status='processed';
 IF total>=p.amount_paise THEN UPDATE hms.payments SET status='refunded' WHERE id=p.id AND status<>'refunded'; ELSE UPDATE hms.payments SET status='partially_refunded' WHERE id=p.id AND status IN ('captured','partially_refunded','reconciliation_required'); END IF;
 k:=r.kind;
 IF k IS NULL THEN
  IF r.reason_code='cancelled_visit' THEN k:='cancellation'; ELSIF r.reason_code='duplicate_capture' THEN k:='duplicate_payment'; ELSIF r.reason_code='late_capture' THEN k:='other'; ELSE k:='full'; END IF;
 END IF;
 IF p.applied AND NOT EXISTS(SELECT 1 FROM hms.credit_notes WHERE refund_id=r.id) THEN
  cnkind:='refund'; IF k='cancellation' THEN cnkind:='cancellation'; END IF;
  PERFORM hms_private.issue_credit_note(i.id,cnkind,r.amount_paise,coalesce(nullif(r.note,''),'Refund of '||k),r.id,r.approved_by);
 END IF;
 IF a.status IN ('cancelled','expired') AND i.status='issued' AND NOT EXISTS(SELECT 1 FROM hms.payments p2 WHERE p2.invoice_id=i.id AND p2.applied AND p2.status IN ('captured','partially_refunded','pending')) THEN UPDATE hms.invoices SET status='void' WHERE id=i.id; END IF;
 IF p.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM hms.payments p2 WHERE p2.order_id=p.order_id AND p2.status='reconciliation_required') THEN
  UPDATE hms.payment_orders SET status=(CASE WHEN EXISTS(SELECT 1 FROM hms.payments p2 WHERE p2.order_id=p.order_id AND p2.applied AND p2.status IN ('captured','partially_refunded','refunded')) THEN 'paid' ELSE 'expired' END) WHERE id=p.order_id;
 END IF;
 UPDATE hms.reconciliation_issues SET status='resolved',resolution='Refunded',resolved_at=now(),resolved_by=r.approved_by WHERE refund_id=r.id AND status IN ('open','refund_requested');
END; $$;
-- The provider confirmation path (service role): supports partial refunds recorded by the ledger.
CREATE OR REPLACE FUNCTION public.hms_apply_refund(p_id uuid,p_provider text,p_payment text,p_amount bigint,p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE; p hms.payments%ROWTYPE; i hms.invoices%ROWTYPE; a hms.appointments%ROWTYPE;
BEGIN
 SELECT * INTO r FROM hms.refunds WHERE id=p_id; SELECT * INTO p FROM hms.payments WHERE id=r.payment_id; SELECT * INTO i FROM hms.invoices WHERE id=p.invoice_id; SELECT * INTO a FROM hms.appointments WHERE id=i.appointment_id;
 IF a.id IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 PERFORM hms_private.lock_visit(i.id);
 SELECT * INTO p FROM hms.payments WHERE id=p.id FOR UPDATE; SELECT * INTO r FROM hms.refunds WHERE id=p_id FOR UPDATE;
 IF p.provider_payment_id IS DISTINCT FROM p_payment OR r.amount_paise IS DISTINCT FROM p_amount OR p_amount<=0 OR p_amount>p.amount_paise OR p_provider !~ '^rfnd_[A-Za-z0-9]+$' OR p_status NOT IN ('pending','processed','failed') OR (r.provider_refund_id IS NOT NULL AND r.provider_refund_id<>p_provider) THEN RAISE EXCEPTION 'REFUND_MISMATCH'; END IF;
 IF r.status='processed' THEN RETURN; END IF;
 IF r.status IN ('requested','approved') AND p_status IN ('processed','failed') THEN UPDATE hms.refunds SET status='processing' WHERE id=r.id; END IF;
 UPDATE hms.refunds SET provider_refund_id=coalesce(provider_refund_id,p_provider),status=(CASE WHEN p_status='pending' THEN 'processing' ELSE p_status END),completed_at=(CASE WHEN p_status='processed' THEN now() ELSE completed_at END) WHERE id=r.id;
 IF p_status='processed' THEN PERFORM hms_private.finish_refund(r.id); END IF;
 INSERT INTO hms.audit_logs(organization_id,branch_id,action,resource_type,resource_id,result) VALUES(a.organization_id,a.branch_id,'refund.'||p_status,'refund',r.id,'success');
END; $$;
-- Offline payments are paid back by staff (cash, bank transfer...). Same guards, no provider.
CREATE FUNCTION public.hms_v6_refund_complete_manual(p_org uuid,p_branch uuid,p_refund uuid,p_method text,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE; p hms.payments%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'payments.collect') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT r2.* INTO r FROM hms.refunds r2 JOIN hms.payments p2 ON p2.id=r2.payment_id JOIN hms.invoices i ON i.id=p2.invoice_id WHERE r2.id=p_refund AND r2.organization_id=p_org AND i.branch_id=p_branch FOR UPDATE OF r2;
 IF NOT FOUND OR r.status<>'processing' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 SELECT * INTO p FROM hms.payments WHERE id=r.payment_id;
 IF p.method='razorpay' OR p_method IS NULL OR p_method NOT IN ('cash','upi_offline','card_offline','bank_transfer','other_offline') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_method<>'cash' AND (p_reference IS NULL OR length(trim(p_reference)) NOT BETWEEN 3 AND 60) THEN RAISE EXCEPTION 'REFERENCE_REQUIRED'; END IF;
 IF p_method='cash' AND hms_private.business_day_closed(p_branch) THEN RAISE EXCEPTION 'DAY_CLOSED'; END IF;
 PERFORM hms_private.lock_visit(p.invoice_id);
 UPDATE hms.refunds SET status='processed',payout_method=p_method,payout_reference=nullif(trim(coalesce(p_reference,'')),''),completed_at=now() WHERE id=r.id;
 PERFORM hms_private.finish_refund(r.id);
 PERFORM hms_private.v3_audit(p_org,p_branch,'refund.manual_complete','refund',r.id);
 RETURN jsonb_build_object('ok',true);
END; $$;
CREATE FUNCTION public.hms_v6_refund_fail(p_org uuid,p_branch uuid,p_refund uuid,p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'payments.collect') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT r2.* INTO r FROM hms.refunds r2 JOIN hms.payments p2 ON p2.id=r2.payment_id JOIN hms.invoices i ON i.id=p2.invoice_id WHERE r2.id=p_refund AND r2.organization_id=p_org AND i.branch_id=p_branch FOR UPDATE OF r2;
 IF NOT FOUND OR r.status<>'processing' OR p_note IS NULL OR length(trim(p_note))<3 THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 UPDATE hms.refunds SET status='failed',decision_note=trim(p_note) WHERE id=r.id;
 PERFORM hms_private.v3_audit(p_org,p_branch,'refund.failed','refund',r.id);
END; $$;
CREATE FUNCTION public.hms_v6_refunds(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."createdAt" DESC),'[]'::jsonb) FROM (
  SELECT r.id,r.status,coalesce(r.kind,r.reason_code) AS kind,r.amount_paise AS "amountPaise",r.created_at AS "createdAt",r.note,r.decision_note AS "decisionNote",r.attempts,r.payout_method AS "payoutMethod",r.completed_at AS "completedAt",
   p.id AS "paymentId",p.method,p.amount_paise AS "paymentPaise",p.applied,i.invoice_number AS "invoiceNumber",a.reference,r.provider_refund_id IS NOT NULL AS "hasProviderId",
   (r.requested_by=auth.uid()) AS "mine",(SELECT credit_note_number FROM hms.credit_notes c WHERE c.refund_id=r.id) AS "creditNote"
  FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id JOIN hms.appointments a ON a.id=i.appointment_id
  WHERE r.organization_id=p_org AND i.branch_id=p_branch ORDER BY r.created_at DESC LIMIT 200) q);
END; $$;

-- ================================================================================================ reconciliation issues
CREATE FUNCTION public.hms_v6_issues(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."createdAt" DESC),'[]'::jsonb) FROM (
  SELECT x.id,x.kind,x.status,x.amount_paise AS "amountPaise",x.detail,x.resolution,x.created_at AS "createdAt",x.resolved_at AS "resolvedAt",x.payment_id AS "paymentId",x.refund_id AS "refundId",
   i.invoice_number AS "invoiceNumber",a.reference,(SELECT status FROM hms.refunds r WHERE r.id=x.refund_id) AS "refundStatus",p.provider_payment_id AS "providerPaymentId"
  FROM hms.reconciliation_issues x LEFT JOIN hms.invoices i ON i.id=x.invoice_id LEFT JOIN hms.appointments a ON a.id=i.appointment_id LEFT JOIN hms.payments p ON p.id=x.payment_id
  WHERE x.organization_id=p_org AND x.branch_id=p_branch ORDER BY x.created_at DESC LIMIT 200) q);
END; $$;
CREATE FUNCTION public.hms_v6_issue_refund(p_org uuid,p_branch uuid,p_issue uuid,p_request uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE x hms.reconciliation_issues%ROWTYPE; rid uuid; p hms.payments%ROWTYPE;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'payments.collect') OR hms_private.staff_permission(p_org,p_branch,'refunds.approve')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO x FROM hms.reconciliation_issues WHERE id=p_issue AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND OR x.status<>'open' OR x.payment_id IS NULL THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 SELECT * INTO p FROM hms.payments WHERE id=x.payment_id;
 rid:=hms_private.refund_create(p.id,p.amount_paise-hms_private.refund_reserved(p.id),'duplicate_payment',coalesce(x.detail,'Reconciliation issue'),p_request,auth.uid());
 UPDATE hms.reconciliation_issues SET status='refund_requested',refund_id=rid WHERE id=x.id;
 PERFORM hms_private.v3_audit(p_org,p_branch,'reconciliation.refund','refund',rid);
 RETURN rid;
END; $$;
CREATE FUNCTION public.hms_v6_issue_resolve(p_org uuid,p_branch uuid,p_issue uuid,p_resolution text,p_dismiss boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'payments.collect') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_resolution IS NULL OR length(trim(p_resolution)) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.reconciliation_issues SET status=(CASE WHEN p_dismiss THEN 'dismissed' ELSE 'resolved' END),resolution=trim(p_resolution),resolved_by=auth.uid(),resolved_at=now()
  WHERE id=p_issue AND organization_id=p_org AND branch_id=p_branch AND status='open';
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'reconciliation.resolve','branch',p_branch);
END; $$;

-- ================================================================================================ webhooks (service role)
-- Events the engine does not act on are still recorded once (idempotent), so a replay changes nothing.
CREATE FUNCTION public.hms_v6_webhook_note(p_event text,p_type text,p_digest text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 INSERT INTO hms.webhook_events(provider,provider_event_id,event_type,payload_digest,state,processed_at) VALUES('razorpay',p_event,left(p_type,60),p_digest,'processed',now()) ON CONFLICT(provider,provider_event_id) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT; RETURN jsonb_build_object('duplicate',n=0);
END; $$;
CREATE FUNCTION public.hms_v6_webhook_refund(p_event text,p_digest text,p_provider_refund text,p_provider_payment text,p_amount bigint,p_status text,p_receipt text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r hms.refunds%ROWTYPE; n integer; rid uuid; p hms.payments%ROWTYPE; branch uuid;
BEGIN
 INSERT INTO hms.webhook_events(provider,provider_event_id,event_type,payload_digest) VALUES('razorpay',p_event,'refund.'||left(p_status,20),p_digest) ON CONFLICT(provider,provider_event_id) DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n=0 AND EXISTS(SELECT 1 FROM hms.webhook_events WHERE provider='razorpay' AND provider_event_id=p_event AND state='processed') THEN RETURN jsonb_build_object('duplicate',true); END IF;
 SELECT * INTO r FROM hms.refunds WHERE provider_refund_id=p_provider_refund;
 IF NOT FOUND AND p_receipt ~ '^RF-[0-9a-f]{32}$' THEN
  rid:=(substr(p_receipt,4,8)||'-'||substr(p_receipt,12,4)||'-'||substr(p_receipt,16,4)||'-'||substr(p_receipt,20,4)||'-'||substr(p_receipt,24,12))::uuid;
  SELECT * INTO r FROM hms.refunds WHERE id=rid;
 END IF;
 IF r.id IS NULL THEN
  SELECT p2.* INTO p FROM hms.payments p2 WHERE p2.provider_payment_id=p_provider_payment;
  IF p.id IS NOT NULL THEN SELECT i.branch_id INTO branch FROM hms.invoices i WHERE i.id=p.invoice_id;
   INSERT INTO hms.reconciliation_issues(organization_id,branch_id,kind,payment_id,invoice_id,amount_paise,detail) VALUES(p.organization_id,branch,'webhook_unmatched',NULL,p.invoice_id,p_amount,'A refund event arrived that matches no recorded refund.');
  END IF;
  UPDATE hms.webhook_events SET state='needs_review' WHERE provider='razorpay' AND provider_event_id=p_event AND state='received';
  RETURN jsonb_build_object('matched',false);
 END IF;
 BEGIN
  PERFORM public.hms_apply_refund(r.id,p_provider_refund,p_provider_payment,p_amount,p_status);
 EXCEPTION WHEN OTHERS THEN
  SELECT p2.* INTO p FROM hms.payments p2 WHERE p2.id=r.payment_id; SELECT i.branch_id INTO branch FROM hms.invoices i WHERE i.id=p.invoice_id;
  INSERT INTO hms.reconciliation_issues(organization_id,branch_id,kind,payment_id,invoice_id,refund_id,amount_paise,detail) VALUES(p.organization_id,branch,'refund_mismatch',NULL,p.invoice_id,r.id,p_amount,'The refund event does not agree with the recorded refund ('||left(SQLERRM,80)||').');
  UPDATE hms.webhook_events SET state='needs_review' WHERE provider='razorpay' AND provider_event_id=p_event AND state='received';
  RETURN jsonb_build_object('matched',true,'applied',false);
 END;
 UPDATE hms.webhook_events SET state='processed',processed_at=now() WHERE provider='razorpay' AND provider_event_id=p_event;
 RETURN jsonb_build_object('matched',true,'applied',true);
END; $$;
-- A captured amount that disagrees with the order is recorded for review instead of being retried for ever.
CREATE FUNCTION public.hms_v6_webhook_mismatch(p_event text,p_digest text,p_order text,p_amount bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE po hms.payment_orders%ROWTYPE; i hms.invoices%ROWTYPE;
BEGIN
 INSERT INTO hms.webhook_events(provider,provider_event_id,event_type,payload_digest,state) VALUES('razorpay',p_event,'payment.captured',p_digest,'needs_review') ON CONFLICT(provider,provider_event_id) DO NOTHING;
 SELECT * INTO po FROM hms.payment_orders WHERE provider_order_id=p_order; IF po.id IS NULL THEN RETURN; END IF;
 SELECT * INTO i FROM hms.invoices WHERE id=po.invoice_id;
 INSERT INTO hms.reconciliation_issues(organization_id,branch_id,kind,invoice_id,order_id,amount_paise,detail) VALUES(po.organization_id,i.branch_id,'amount_mismatch',i.id,po.id,p_amount,'The provider reported an amount that differs from the order.');
END; $$;

-- ================================================================================================ money and documents
CREATE FUNCTION hms_private.can_see_invoice(p_invoice uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE i.id=p_invoice AND (
   hms_private.staff_permission(i.organization_id,i.branch_id,'billing.read')
   OR EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.organization_id=a.organization_id AND po.patient_id=a.patient_id AND po.user_id=auth.uid()))); $$;
CREATE FUNCTION hms_private.doc_header(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('legalName',coalesce(f.legal_name,o.name),'branch',b.name,'address',f.address_text,'phone',f.phone,'email',f.email,'gstRegistered',coalesce(f.gst_registered,false),
  'gstin',(CASE WHEN f.gst_registered THEN f.gstin ELSE NULL END),'taxNote',f.tax_note)
 FROM hms.organizations o JOIN hms.branches b ON b.id=p_branch AND b.organization_id=o.id LEFT JOIN hms.finance_settings f ON f.organization_id=o.id AND f.branch_id=b.id WHERE o.id=p_org; $$;

CREATE FUNCTION public.hms_v6_invoice_detail(p_org uuid,p_branch uuid,p_appointment uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE; a hms.appointments%ROWTYPE;
BEGIN
 SELECT * INTO i FROM hms.invoices WHERE appointment_id=p_appointment AND organization_id=p_org AND branch_id=p_branch;
 IF NOT FOUND OR NOT hms_private.can_see_invoice(i.id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO a FROM hms.appointments WHERE id=p_appointment;
 RETURN jsonb_build_object('header',hms_private.doc_header(p_org,p_branch),'invoice',jsonb_build_object('id',i.id,'number',i.invoice_number,'status',i.status,'issuedAt',i.issued_at,'appointmentId',a.id,'reference',a.reference,'appointmentStatus',a.status,'source',a.source),
  'patient',(SELECT jsonb_build_object('name',p.full_name,'mrn',p.mrn) FROM hms.patients p WHERE p.id=a.patient_id),'doctor',(SELECT display_name FROM hms.doctors WHERE id=a.doctor_id),
  'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('description',description,'quantity',quantity,'unitPaise',unit_paise,'totalPaise',total_paise)),'[]'::jsonb) FROM hms.invoice_items WHERE invoice_id=i.id),
  'adjustments',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',kind,'description',description,'quantity',quantity,'amountPaise',amount_paise,'reason',reason,'at',created_at) ORDER BY created_at),'[]'::jsonb) FROM hms.invoice_adjustments WHERE invoice_id=i.id),
  'payments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'method',p.method,'label',p.method_label,'reference',p.reference,'amountPaise',p.amount_paise,'status',p.status,'applied',p.applied,'at',p.captured_at,
      'receiptId',r.id,'receiptNumber',r.receipt_number,'by',(SELECT display_name FROM hms.profiles WHERE user_id=p.received_by),'providerPaymentId',p.provider_payment_id) ORDER BY p.created_at),'[]'::jsonb)
      FROM hms.payments p LEFT JOIN hms.receipts r ON r.payment_id=p.id WHERE p.invoice_id=i.id),
  'refunds',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',rf.id,'status',rf.status,'kind',coalesce(rf.kind,rf.reason_code),'amountPaise',rf.amount_paise,'at',rf.created_at,'paymentId',rf.payment_id) ORDER BY rf.created_at),'[]'::jsonb)
      FROM hms.refunds rf JOIN hms.payments p ON p.id=rf.payment_id WHERE p.invoice_id=i.id),
  'creditNotes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'number',c.credit_note_number,'kind',c.kind,'amountPaise',c.amount_paise,'reason',c.reason,'at',c.issued_at) ORDER BY c.issued_at),'[]'::jsonb) FROM hms.credit_notes c WHERE c.invoice_id=i.id),
  'reversals',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',rv.id,'status',rv.status,'paymentId',rv.payment_id,'reason',rv.reason)),'[]'::jsonb) FROM hms.payment_reversals rv WHERE rv.invoice_id=i.id),
  'money',hms_private.invoice_money(i.id));
END; $$;

-- One entry point for everything printable. Staff need billing access to the branch; patients see only their own.
CREATE FUNCTION public.hms_v6_document(p_kind text,p_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE inv uuid; org uuid; br uuid; rec record;
BEGIN
 IF p_kind='receipt' THEN SELECT invoice_id INTO inv FROM hms.receipts WHERE id=p_id;
 ELSIF p_kind='credit_note' THEN SELECT invoice_id INTO inv FROM hms.credit_notes WHERE id=p_id;
 ELSIF p_kind='refund' THEN SELECT p.invoice_id INTO inv FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id WHERE r.id=p_id;
 ELSIF p_kind='invoice' THEN SELECT id INTO inv FROM hms.invoices WHERE id=p_id;
 ELSE RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF inv IS NULL OR NOT hms_private.can_see_invoice(inv) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT organization_id,branch_id INTO org,br FROM hms.invoices WHERE id=inv;
 IF p_kind='invoice' THEN RETURN public.hms_v6_invoice_detail(org,br,(SELECT appointment_id FROM hms.invoices WHERE id=inv))||jsonb_build_object('kind','invoice'); END IF;
 IF p_kind='receipt' THEN
  SELECT r.*,p.method,p.method_label,p.reference,p.status AS pstatus,p.provider_payment_id INTO rec FROM hms.receipts r JOIN hms.payments p ON p.id=r.payment_id WHERE r.id=p_id;
  RETURN jsonb_build_object('kind','receipt','header',hms_private.doc_header(org,br),'number',rec.receipt_number,'issuedAt',rec.issued_at,'amountPaise',rec.amount_paise,'method',rec.method,'label',rec.method_label,'reference',rec.reference,'reversed',rec.pstatus='reversed',
   'invoiceNumber',(SELECT invoice_number FROM hms.invoices WHERE id=inv),'patient',(SELECT jsonb_build_object('name',pt.full_name,'mrn',pt.mrn) FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients pt ON pt.id=a.patient_id WHERE i.id=inv),
   'money',hms_private.invoice_money(inv));
 END IF;
 IF p_kind='credit_note' THEN
  SELECT c.* INTO rec FROM hms.credit_notes c WHERE c.id=p_id;
  RETURN jsonb_build_object('kind','credit_note','header',hms_private.doc_header(org,br),'number',rec.credit_note_number,'issuedAt',rec.issued_at,'amountPaise',rec.amount_paise,'creditKind',rec.kind,'reason',rec.reason,
   'invoiceNumber',(SELECT invoice_number FROM hms.invoices WHERE id=inv),'patient',(SELECT jsonb_build_object('name',pt.full_name,'mrn',pt.mrn) FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients pt ON pt.id=a.patient_id WHERE i.id=inv),
   'money',hms_private.invoice_money(inv));
 END IF;
 SELECT r.*,p.method,p.provider_payment_id INTO rec FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id WHERE r.id=p_id;
 RETURN jsonb_build_object('kind','refund','header',hms_private.doc_header(org,br),'refundId',rec.id,'status',rec.status,'refundKind',coalesce(rec.kind,rec.reason_code),'amountPaise',rec.amount_paise,'requestedAt',rec.created_at,'completedAt',rec.completed_at,'method',(CASE WHEN rec.method='razorpay' THEN 'Original payment method' ELSE 'As paid at the hospital' END),
  'invoiceNumber',(SELECT invoice_number FROM hms.invoices WHERE id=inv),'patient',(SELECT jsonb_build_object('name',pt.full_name,'mrn',pt.mrn) FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients pt ON pt.id=a.patient_id WHERE i.id=inv),
  'eta',jsonb_build_object('minDays',(hms_private.finance_row(org,br)).refund_eta_min_days,'maxDays',(hms_private.finance_row(org,br)).refund_eta_max_days,'estimate',true));
END; $$;

-- Patient or staff statement for one patient over a date range.
CREATE FUNCTION public.hms_v6_statement(p_org uuid,p_branch uuid,p_patient uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE ok boolean;
BEGIN
 ok:=hms_private.staff_permission(p_org,p_branch,'billing.read') OR EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.organization_id=p_org AND po.patient_id=p_patient AND po.user_id=auth.uid());
 IF NOT ok OR p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>731 THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN jsonb_build_object('kind','statement','header',hms_private.doc_header(p_org,p_branch),'from',p_from,'to',p_to,
  'patient',(SELECT jsonb_build_object('name',full_name,'mrn',mrn) FROM hms.patients WHERE id=p_patient AND organization_id=p_org),
  'invoices',(SELECT coalesce(jsonb_agg(jsonb_build_object('invoiceId',i.id,'number',i.invoice_number,'reference',a.reference,'issuedAt',i.issued_at,'status',i.status,'money',hms_private.invoice_money(i.id)) ORDER BY i.issued_at),'[]'::jsonb)
    FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE a.patient_id=p_patient AND i.organization_id=p_org AND i.issued_at::date BETWEEN p_from AND p_to));
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_v6_finance_get(uuid,uuid),public.hms_v6_finance_set(uuid,uuid,jsonb),public.hms_v6_service_save(uuid,uuid,uuid,text,text,bigint,boolean),public.hms_v6_refund_info(text,text),
 public.hms_v6_collect(uuid,uuid,uuid,bigint,text,text,text,uuid),public.hms_v6_adjust(uuid,uuid,uuid,text,uuid,integer,bigint,text),public.hms_v6_credit_note(uuid,uuid,uuid,bigint,text),
 public.hms_v6_reversal_request(uuid,uuid,uuid,text),public.hms_v6_reversal_decide(uuid,uuid,uuid,boolean,text),public.hms_v6_reversals(uuid,uuid),
 public.hms_v6_refund_request(uuid,uuid,uuid,bigint,text,text,uuid),public.hms_v6_refund_decide(uuid,uuid,uuid,boolean,text),public.hms_v6_refund_dispatch(uuid,uuid,uuid,boolean),
 public.hms_v6_refund_complete_manual(uuid,uuid,uuid,text,text),public.hms_v6_refund_fail(uuid,uuid,uuid,text),public.hms_v6_refunds(uuid,uuid),
 public.hms_v6_issues(uuid,uuid),public.hms_v6_issue_refund(uuid,uuid,uuid,uuid),public.hms_v6_issue_resolve(uuid,uuid,uuid,text,boolean),
 public.hms_v6_webhook_note(text,text,text),public.hms_v6_webhook_refund(text,text,text,text,bigint,text,text),public.hms_v6_webhook_mismatch(text,text,text,bigint),
 public.hms_v6_invoice_detail(uuid,uuid,uuid),public.hms_v6_document(text,uuid),public.hms_v6_statement(uuid,uuid,uuid,date,date),public.hms_apply_refund(uuid,text,text,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_finance_get(uuid,uuid),public.hms_v6_finance_set(uuid,uuid,jsonb),public.hms_v6_service_save(uuid,uuid,uuid,text,text,bigint,boolean),
 public.hms_v6_collect(uuid,uuid,uuid,bigint,text,text,text,uuid),public.hms_v6_adjust(uuid,uuid,uuid,text,uuid,integer,bigint,text),public.hms_v6_credit_note(uuid,uuid,uuid,bigint,text),
 public.hms_v6_reversal_request(uuid,uuid,uuid,text),public.hms_v6_reversal_decide(uuid,uuid,uuid,boolean,text),public.hms_v6_reversals(uuid,uuid),
 public.hms_v6_refund_request(uuid,uuid,uuid,bigint,text,text,uuid),public.hms_v6_refund_decide(uuid,uuid,uuid,boolean,text),public.hms_v6_refund_dispatch(uuid,uuid,uuid,boolean),
 public.hms_v6_refund_complete_manual(uuid,uuid,uuid,text,text),public.hms_v6_refund_fail(uuid,uuid,uuid,text),public.hms_v6_refunds(uuid,uuid),
 public.hms_v6_issues(uuid,uuid),public.hms_v6_issue_refund(uuid,uuid,uuid,uuid),public.hms_v6_issue_resolve(uuid,uuid,uuid,text,boolean),
 public.hms_v6_invoice_detail(uuid,uuid,uuid),public.hms_v6_document(text,uuid),public.hms_v6_statement(uuid,uuid,uuid,date,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_refund_info(text,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_webhook_note(text,text,text),public.hms_v6_webhook_refund(text,text,text,text,bigint,text,text),public.hms_v6_webhook_mismatch(text,text,text,bigint),public.hms_apply_refund(uuid,text,text,bigint,text) TO service_role;
COMMIT;
