BEGIN;
-- Phase 3 (part 3): billing dashboard and registers, daily cash closing, paid-visit transfer, patient billing view. Append-only.

-- ================================================================================================ search, registers, dashboard
CREATE FUNCTION public.hms_v6_find(p_org uuid,p_branch uuid,p_q text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q text:=trim(coalesce(p_q,''));
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF length(q) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) FROM (
  SELECT a.id AS "appointmentId",a.reference,a.status AS "appointmentStatus",a.source,i.invoice_number AS "invoiceNumber",i.status AS "invoiceStatus",p.full_name AS patient,p.mrn,d.display_name AS doctor,i.issued_at AS "issuedAt",hms_private.invoice_money(i.id) AS money
  FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.doctors d ON d.id=a.doctor_id
  WHERE i.organization_id=p_org AND i.branch_id=p_branch AND (upper(a.reference)=upper(q) OR upper(i.invoice_number)=upper(q) OR upper(p.mrn)=upper(q) OR p.name_key LIKE '%'||hms_private.name_key(q)||'%'
    OR EXISTS(SELECT 1 FROM hms.receipts r WHERE r.invoice_id=i.id AND upper(r.receipt_number)=upper(q)))
  ORDER BY i.issued_at DESC LIMIT 25) x);
END; $$;

CREATE FUNCTION public.hms_v6_dashboard(p_org uuid,p_branch uuid,p_date date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text; day date;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org; IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 day:=coalesce(p_date,(now() AT TIME ZONE tz)::date);
 RETURN (
  WITH pay AS (SELECT p.method,p.amount_paise FROM hms.payments p JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND p.applied AND p.method<>'transfer'
     AND p.status IN ('captured','partially_refunded','refunded') AND (p.captured_at AT TIME ZONE tz)::date=day),
  rf AS (SELECT r.amount_paise,r.payout_method,p.method FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND r.status='processed' AND (coalesce(r.completed_at,r.created_at) AT TIME ZONE tz)::date=day),
  due AS (SELECT (hms_private.invoice_money(i.id)->>'balancePaise')::bigint AS bal FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND i.status='issued' AND a.status IN ('confirmed','checked_in','in_consultation','completed'))
  SELECT jsonb_build_object('date',day,
   'collectionsPaise',(SELECT coalesce(sum(amount_paise),0) FROM pay),
   'cashPaise',(SELECT coalesce(sum(amount_paise) FILTER (WHERE method='cash'),0) FROM pay),
   'onlinePaise',(SELECT coalesce(sum(amount_paise) FILTER (WHERE method='razorpay'),0) FROM pay),
   'offlineDigitalPaise',(SELECT coalesce(sum(amount_paise) FILTER (WHERE method IN ('upi_offline','card_offline','bank_transfer','other_offline')),0) FROM pay),
   'refundsPaise',(SELECT coalesce(sum(amount_paise),0) FROM rf),
   'netPaise',(SELECT coalesce(sum(amount_paise),0) FROM pay)-(SELECT coalesce(sum(amount_paise),0) FROM rf),
   'discountsPaise',(SELECT coalesce(sum(x.amount_paise),0) FROM hms.invoice_adjustments x WHERE x.organization_id=p_org AND x.branch_id=p_branch AND x.kind='discount' AND (x.created_at AT TIME ZONE tz)::date=day),
   'outstandingPaise',(SELECT coalesce(sum(bal),0) FROM due),'outstandingCount',(SELECT count(*) FROM due WHERE bal>0),
   'pendingReconciliation',(SELECT count(*) FROM hms.reconciliation_issues WHERE organization_id=p_org AND branch_id=p_branch AND status IN ('open','refund_requested')),
   'duplicatePayments',(SELECT count(*) FROM hms.reconciliation_issues WHERE organization_id=p_org AND branch_id=p_branch AND kind='duplicate_capture' AND status IN ('open','refund_requested')),
   'failedPayments',(SELECT count(*) FROM hms.payments p JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND p.status='failed' AND (p.created_at AT TIME ZONE tz)::date=day),
   'pendingRefunds',(SELECT count(*) FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND r.status IN ('requested','approved','processing','failed')),
   'pendingReversals',(SELECT count(*) FROM hms.payment_reversals WHERE organization_id=p_org AND branch_id=p_branch AND status='requested'),
   'pendingTransfers',(SELECT count(*) FROM hms.paid_transfers WHERE organization_id=p_org AND branch_id=p_branch AND status='requested'),
   'dayClosed',EXISTS(SELECT 1 FROM hms.cash_closings WHERE branch_id=p_branch AND business_date=day)));
END; $$;

CREATE FUNCTION public.hms_v6_register(p_org uuid,p_branch uuid,p_kind text,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>400 OR p_kind NOT IN ('invoice','receipt','credit_note','payment') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org; IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_kind='invoice' THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."issuedAt" DESC),'[]'::jsonb) FROM (
   SELECT i.id,i.invoice_number AS number,i.status,i.issued_at AS "issuedAt",a.reference,p.full_name AS patient,p.mrn,d.display_name AS doctor,a.source,
    (hms_private.invoice_money(i.id)->>'netPaise')::bigint AS "netPaise",(hms_private.invoice_money(i.id)->>'receivedPaise')::bigint AS "receivedPaise",(hms_private.invoice_money(i.id)->>'balancePaise')::bigint AS "balancePaise",
    (hms_private.invoice_money(i.id)->>'discountsPaise')::bigint AS "discountsPaise"
   FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.doctors d ON d.id=a.doctor_id
   WHERE i.organization_id=p_org AND i.branch_id=p_branch AND (i.issued_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to ORDER BY i.issued_at DESC LIMIT 1000) x);
 ELSIF p_kind='receipt' THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."issuedAt" DESC),'[]'::jsonb) FROM (
   SELECT r.id,r.receipt_number AS number,r.issued_at AS "issuedAt",r.amount_paise AS "amountPaise",pm.method,pm.status,pm.reference,i.invoice_number AS "invoiceNumber",p.full_name AS patient,(SELECT display_name FROM hms.profiles WHERE user_id=pm.received_by) AS "collectedBy"
   FROM hms.receipts r JOIN hms.payments pm ON pm.id=r.payment_id JOIN hms.invoices i ON i.id=r.invoice_id JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients p ON p.id=a.patient_id
   WHERE r.organization_id=p_org AND r.branch_id=p_branch AND (r.issued_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to ORDER BY r.issued_at DESC LIMIT 1000) x);
 ELSIF p_kind='credit_note' THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."issuedAt" DESC),'[]'::jsonb) FROM (
   SELECT c.id,c.credit_note_number AS number,c.issued_at AS "issuedAt",c.amount_paise AS "amountPaise",c.kind,c.reason,i.invoice_number AS "invoiceNumber",p.full_name AS patient
   FROM hms.credit_notes c JOIN hms.invoices i ON i.id=c.invoice_id JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients p ON p.id=a.patient_id
   WHERE c.organization_id=p_org AND c.branch_id=p_branch AND (c.issued_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to ORDER BY c.issued_at DESC LIMIT 1000) x);
 END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."at" DESC),'[]'::jsonb) FROM (
  SELECT pm.id,pm.captured_at AS "at",pm.amount_paise AS "amountPaise",pm.method,pm.method_label AS label,pm.reference,pm.status,pm.applied,i.invoice_number AS "invoiceNumber",p.full_name AS patient,(SELECT display_name FROM hms.profiles WHERE user_id=pm.received_by) AS "collectedBy"
  FROM hms.payments pm JOIN hms.invoices i ON i.id=pm.invoice_id JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients p ON p.id=a.patient_id
  WHERE i.organization_id=p_org AND i.branch_id=p_branch AND (coalesce(pm.captured_at,pm.created_at) AT TIME ZONE tz)::date BETWEEN p_from AND p_to ORDER BY coalesce(pm.captured_at,pm.created_at) DESC LIMIT 1000) x);
END; $$;

CREATE FUNCTION public.hms_v6_outstanding(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."issuedAt"),'[]'::jsonb) FROM (
  SELECT a.id AS "appointmentId",a.reference,i.invoice_number AS "invoiceNumber",i.issued_at AS "issuedAt",p.full_name AS patient,p.mrn,d.display_name AS doctor,a.status AS "appointmentStatus",(hms_private.invoice_money(i.id)->>'balancePaise')::bigint AS "balancePaise",(hms_private.invoice_money(i.id)->>'receivedPaise')::bigint AS "receivedPaise"
  FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.doctors d ON d.id=a.doctor_id
  WHERE i.organization_id=p_org AND i.branch_id=p_branch AND i.status='issued' AND a.status IN ('confirmed','checked_in','in_consultation','completed') AND (hms_private.invoice_money(i.id)->>'balancePaise')::bigint>0 LIMIT 500) x);
END; $$;

-- ================================================================================================ daily cash closing
CREATE FUNCTION hms_private.cash_figures(p_org uuid,p_branch uuid,p_day date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text; opening bigint; receipts bigint; refunds bigint; reversals bigint; prior boolean;
BEGIN
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org;
 SELECT c.counted_paise INTO opening FROM hms.cash_closings c WHERE c.branch_id=p_branch AND c.business_date<p_day ORDER BY c.business_date DESC LIMIT 1;
 prior:=opening IS NOT NULL; opening:=coalesce(opening,0);
 SELECT coalesce(sum(p.amount_paise),0) INTO receipts FROM hms.payments p JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.branch_id=p_branch AND p.method='cash' AND p.applied AND p.status IN ('captured','partially_refunded','refunded','reversed') AND (p.captured_at AT TIME ZONE tz)::date=p_day;
 SELECT coalesce(sum(r.amount_paise),0) INTO refunds FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.branch_id=p_branch AND r.status='processed' AND r.payout_method='cash' AND (r.completed_at AT TIME ZONE tz)::date=p_day;
 SELECT coalesce(sum(v.amount_paise),0) INTO reversals FROM hms.payment_reversals v JOIN hms.payments p ON p.id=v.payment_id WHERE v.branch_id=p_branch AND v.status='approved' AND p.method='cash' AND (v.decided_at AT TIME ZONE tz)::date=p_day;
 RETURN jsonb_build_object('date',p_day,'openingPaise',opening,'hasPrior',prior,'receiptsPaise',receipts,'refundsPaise',refunds,'reversalsPaise',reversals,'expectedPaise',opening+receipts-refunds-reversals);
END; $$;
CREATE FUNCTION public.hms_v6_cash_preview(p_org uuid,p_branch uuid,p_date date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text; day date;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org; IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 day:=coalesce(p_date,(now() AT TIME ZONE tz)::date);
 RETURN hms_private.cash_figures(p_org,p_branch,day)||jsonb_build_object('closed',EXISTS(SELECT 1 FROM hms.cash_closings WHERE branch_id=p_branch AND business_date=day));
END; $$;
CREATE FUNCTION public.hms_v6_cash_close(p_org uuid,p_branch uuid,p_date date,p_counted bigint,p_opening bigint,p_explanation text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text; f jsonb; opening bigint; expected bigint; why text:=nullif(trim(coalesce(p_explanation,'')),''); cid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.close') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org; IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_date IS NULL OR p_date>(now() AT TIME ZONE tz)::date OR p_counted IS NULL OR p_counted<0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('close:'||p_branch::text,0));
 IF EXISTS(SELECT 1 FROM hms.cash_closings WHERE branch_id=p_branch AND business_date=p_date) THEN RAISE EXCEPTION 'ALREADY_CLOSED'; END IF;
 IF EXISTS(SELECT 1 FROM hms.cash_closings WHERE branch_id=p_branch AND business_date>p_date) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 f:=hms_private.cash_figures(p_org,p_branch,p_date);
 opening:=(f->>'openingPaise')::bigint;
 IF NOT (f->>'hasPrior')::boolean AND p_opening IS NOT NULL THEN
  IF p_opening<0 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  opening:=p_opening;
 END IF;
 expected:=opening+(f->>'receiptsPaise')::bigint-(f->>'refundsPaise')::bigint-(f->>'reversalsPaise')::bigint;
 IF p_counted<>expected AND (why IS NULL OR length(why)<3) THEN RAISE EXCEPTION 'EXPLANATION_REQUIRED'; END IF;
 INSERT INTO hms.cash_closings(organization_id,branch_id,business_date,opening_paise,receipts_paise,refunds_paise,reversals_paise,expected_paise,counted_paise,explanation,closed_by)
 VALUES(p_org,p_branch,p_date,opening,(f->>'receiptsPaise')::bigint,(f->>'refundsPaise')::bigint,(f->>'reversalsPaise')::bigint,expected,p_counted,why,auth.uid()) RETURNING id INTO cid;
 PERFORM hms_private.v3_audit(p_org,p_branch,'cash.close','branch',p_branch);
 RETURN jsonb_build_object('id',cid,'expectedPaise',expected,'countedPaise',p_counted,'differencePaise',p_counted-expected);
END; $$;
CREATE FUNCTION public.hms_v6_cash_history(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."businessDate" DESC),'[]'::jsonb) FROM (
  SELECT c.id,c.business_date AS "businessDate",c.opening_paise AS "openingPaise",c.receipts_paise AS "receiptsPaise",c.refunds_paise AS "refundsPaise",c.reversals_paise AS "reversalsPaise",c.expected_paise AS "expectedPaise",
   c.counted_paise AS "countedPaise",c.difference_paise AS "differencePaise",c.explanation,c.closed_at AS "closedAt",(SELECT display_name FROM hms.profiles WHERE user_id=c.closed_by) AS "closedBy"
  FROM hms.cash_closings c WHERE c.organization_id=p_org AND c.branch_id=p_branch ORDER BY c.business_date DESC LIMIT 90) x);
END; $$;

-- ================================================================================================ paid-visit transfer
CREATE TABLE hms.paid_transfers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, from_appointment uuid NOT NULL REFERENCES hms.appointments(id), to_appointment uuid REFERENCES hms.appointments(id),
 target_doctor uuid NOT NULL, patient_id uuid NOT NULL, received_paise bigint NOT NULL CHECK(received_paise>0), new_fee_paise bigint NOT NULL CHECK(new_fee_paise>=0), carried_paise bigint NOT NULL CHECK(carried_paise>=0),
 additional_due_paise bigint NOT NULL CHECK(additional_due_paise>=0), refund_due_paise bigint NOT NULL CHECK(refund_due_paise>=0), notice text NOT NULL,
 reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 300), status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','completed','rejected')),
 requested_by uuid NOT NULL REFERENCES auth.users(id), requested_at timestamptz NOT NULL DEFAULT now(), decided_by uuid REFERENCES auth.users(id), decided_at timestamptz, decision_note text CHECK(decision_note IS NULL OR length(decision_note)<=300),
 FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
CREATE UNIQUE INDEX paid_transfers_one_open ON hms.paid_transfers(from_appointment) WHERE status='requested';
ALTER TABLE hms.paid_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.paid_transfers FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION hms_private.guard_transfers() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on paid_transfers'; END IF;
 IF OLD.status<>'requested' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a decided transfer is final'; END IF;
 IF (to_jsonb(NEW)-'status'-'to_appointment'-'decided_by'-'decided_at'-'decision_note') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'to_appointment'-'decided_by'-'decided_at'-'decision_note') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: transfer facts cannot change'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_paid_transfers BEFORE UPDATE OR DELETE ON hms.paid_transfers FOR EACH ROW EXECUTE FUNCTION hms_private.guard_transfers();
CREATE TRIGGER no_truncate_paid_transfers BEFORE TRUNCATE ON hms.paid_transfers FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

-- The visit is cancelled and its history kept; the invoice and payments are NOT touched (a credit note records what moves on).
CREATE FUNCTION hms_private.cancel_for_transfer(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; old text;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_id FOR UPDATE; old:=a.status;
 IF old NOT IN ('confirmed','checked_in') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 UPDATE hms.appointments SET status='cancelled',updated_at=now() WHERE id=a.id;
 UPDATE hms.care_assignments ca SET revoked_at=now() WHERE ca.organization_id=a.organization_id AND ca.branch_id=a.branch_id AND ca.patient_id=a.patient_id AND ca.doctor_id=a.doctor_id AND ca.revoked_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM hms.appointments a2 WHERE a2.id<>a.id AND a2.organization_id=a.organization_id AND a2.branch_id=a.branch_id AND a2.patient_id=a.patient_id AND a2.doctor_id=a.doctor_id AND a2.status IN ('confirmed','checked_in','in_consultation','completed'));
 INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,actor_user_id,reason_code) VALUES(a.organization_id,a.id,old,'cancelled',auth.uid(),'paid_transfer');
END; $$;

CREATE FUNCTION hms_private.transfer_quote(p_appointment uuid,p_target uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; i hms.invoices%ROWTYPE; d hms.doctors%ROWTYPE; db hms.doctor_branches%ROWTYPE; hs hms.hospital_settings%ROWTYPE; received bigint; fee bigint; carried bigint; today date; tz text; full_day boolean; full_walk boolean;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_appointment; SELECT * INTO i FROM hms.invoices WHERE appointment_id=p_appointment;
 SELECT * INTO d FROM hms.doctors WHERE id=p_target AND active; SELECT * INTO db FROM hms.doctor_branches WHERE organization_id=a.organization_id AND branch_id=a.branch_id AND doctor_id=p_target AND active;
 SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=a.organization_id AND branch_id=a.branch_id;
 IF a.id IS NULL OR i.id IS NULL OR d.id IS NULL OR db.doctor_id IS NULL THEN RETURN jsonb_build_object('eligible',false,'reason','not_found'); END IF;
 received:=(hms_private.invoice_money(i.id)->>'netReceivedPaise')::bigint; fee:=d.fee_paise; carried:=least(received,fee);
 SELECT timezone INTO tz FROM hms.branches WHERE id=a.branch_id; today:=(now() AT TIME ZONE tz)::date;
 full_walk:=hms_private.doctor_day_load(a.organization_id,a.branch_id,p_target,today,true)>=coalesce(db.walkin_limit,hs.walkin_daily_limit);
 full_day:=db.daily_limit IS NOT NULL AND hms_private.doctor_day_load(a.organization_id,a.branch_id,p_target,today,false)>=db.daily_limit;
 RETURN jsonb_build_object('eligible',(a.status IN ('confirmed','checked_in') AND a.doctor_id<>p_target AND received>0 AND (hms_private.invoice_money(i.id)->>'balancePaise')::bigint=0 AND hs.walkin_enabled AND NOT full_walk AND NOT full_day AND hms_private.doctor_available_now(a.organization_id,a.branch_id,p_target)),
  'reason',(CASE WHEN a.status NOT IN ('confirmed','checked_in') THEN 'visit_started' WHEN received<=0 THEN 'unpaid' WHEN (hms_private.invoice_money(i.id)->>'balancePaise')::bigint>0 THEN 'balance_due' WHEN NOT hms_private.doctor_available_now(a.organization_id,a.branch_id,p_target) THEN 'doctor_unavailable' WHEN full_walk OR full_day THEN 'capacity' WHEN a.doctor_id=p_target THEN 'same_doctor' ELSE NULL END),
  'receivedPaise',received,'newFeePaise',fee,'carriedPaise',carried,'additionalDuePaise',greatest(fee-carried,0),'refundDuePaise',greatest(received-fee,0),'doctor',d.display_name,'doctorId',d.id,'patientId',a.patient_id,'organizationId',a.organization_id,'branchId',a.branch_id);
END; $$;
CREATE FUNCTION public.hms_v6_transfer_quote(p_org uuid,p_branch uuid,p_appointment uuid,p_target uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q jsonb;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'appointments.checkin') OR hms_private.staff_permission(p_org,p_branch,'transfers.approve')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.appointments WHERE id=p_appointment AND organization_id=p_org AND branch_id=p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 q:=hms_private.transfer_quote(p_appointment,p_target);
 RETURN q-'organizationId'-'branchId'-'patientId';
END; $$;
CREATE FUNCTION public.hms_v6_transfer_request(p_org uuid,p_branch uuid,p_appointment uuid,p_target uuid,p_reason text,p_notice text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q jsonb; tid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.checkin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.appointments WHERE id=p_appointment AND organization_id=p_org AND branch_id=p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300 OR p_notice IS NULL OR length(p_notice) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 q:=hms_private.transfer_quote(p_appointment,p_target);
 IF (q->>'eligible')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'NOT_TRANSFERABLE'; END IF;
 INSERT INTO hms.paid_transfers(organization_id,branch_id,from_appointment,target_doctor,patient_id,received_paise,new_fee_paise,carried_paise,additional_due_paise,refund_due_paise,notice,reason,requested_by)
 VALUES(p_org,p_branch,p_appointment,p_target,(q->>'patientId')::uuid,(q->>'receivedPaise')::bigint,(q->>'newFeePaise')::bigint,(q->>'carriedPaise')::bigint,(q->>'additionalDuePaise')::bigint,(q->>'refundDuePaise')::bigint,p_notice,trim(p_reason),auth.uid()) RETURNING id INTO tid;
 PERFORM hms_private.v3_audit(p_org,p_branch,'transfer.request','appointment',p_appointment);
 RETURN tid;
END; $$;
CREATE FUNCTION public.hms_v6_transfer_decide(p_org uuid,p_branch uuid,p_id uuid,p_approve boolean,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t hms.paid_transfers%ROWTYPE; q jsonb; oi hms.invoices%ROWTYPE; oa hms.appointments%ROWTYPE; naid uuid; ni hms.invoices%ROWTYPE; src hms.payments%ROWTYPE; left_to_carry bigint; part bigint; rid uuid; was_in boolean;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'transfers.approve') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO t FROM hms.paid_transfers WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND OR t.status<>'requested' OR p_approve IS NULL OR (NOT p_approve AND (p_note IS NULL OR length(trim(p_note))<3)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF NOT p_approve THEN
  UPDATE hms.paid_transfers SET status='rejected',decided_by=auth.uid(),decided_at=now(),decision_note=trim(p_note) WHERE id=t.id;
  RETURN jsonb_build_object('ok',true,'status','rejected');
 END IF;
 SELECT * INTO oi FROM hms.invoices WHERE appointment_id=t.from_appointment;
 PERFORM hms_private.lock_visit(oi.id);
 SELECT * INTO oa FROM hms.appointments WHERE id=t.from_appointment;
 q:=hms_private.transfer_quote(t.from_appointment,t.target_doctor);
 IF (q->>'eligible')::boolean IS NOT TRUE OR (q->>'receivedPaise')::bigint<>t.received_paise OR (q->>'newFeePaise')::bigint<>t.new_fee_paise THEN RAISE EXCEPTION 'QUOTE_CHANGED'; END IF;
 was_in:=oa.status='checked_in';
 PERFORM hms_private.cancel_for_transfer(oa.id);
 naid:=hms_private.create_walkin(p_org,p_branch,t.patient_id,t.target_doctor,auth.uid(),gen_random_uuid(),t.notice,0::smallint);
 SELECT * INTO ni FROM hms.invoices WHERE appointment_id=naid;
 -- Money moves only between THESE two invoices of the same patient, as recorded rows on both sides.
 left_to_carry:=t.carried_paise;
 FOR src IN SELECT * FROM hms.payments WHERE invoice_id=oi.id AND applied AND status IN ('captured','partially_refunded') AND method<>'transfer' ORDER BY captured_at,created_at LOOP
  EXIT WHEN left_to_carry<=0;
  part:=least(left_to_carry,src.amount_paise-hms_private.refund_reserved(src.id));
  CONTINUE WHEN part<=0;
  INSERT INTO hms.payments(organization_id,invoice_id,method,amount_paise,status,captured_at,received_by,source_payment_id,method_label) VALUES(p_org,ni.id,'transfer',part,'captured',now(),auth.uid(),src.id,'Transferred credit');
  left_to_carry:=left_to_carry-part;
 END LOOP;
 IF left_to_carry<>0 THEN RAISE EXCEPTION 'QUOTE_CHANGED'; END IF;
 IF t.carried_paise>0 THEN PERFORM hms_private.issue_credit_note(oi.id,'transfer_out',t.carried_paise,'Moved to the invoice of the replacement visit '||ni.invoice_number,NULL,auth.uid()); END IF;
 PERFORM hms_private.settle_if_paid(ni.id);
 IF t.refund_due_paise>0 THEN
  SELECT * INTO src FROM hms.payments WHERE invoice_id=oi.id AND applied AND status IN ('captured','partially_refunded') AND method<>'transfer' AND amount_paise-hms_private.refund_reserved(id)>=t.refund_due_paise ORDER BY captured_at LIMIT 1;
  IF src.id IS NULL THEN RAISE EXCEPTION 'QUOTE_CHANGED'; END IF;
  rid:=hms_private.refund_create(src.id,t.refund_due_paise,'transfer_difference','Fee difference after a doctor transfer',gen_random_uuid(),t.requested_by);
 END IF;
 IF was_in THEN
  UPDATE hms.appointments SET status='checked_in',updated_at=now() WHERE id=naid;
  INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,actor_user_id,reason_code) VALUES(p_org,naid,'confirmed','checked_in',auth.uid(),'paid_transfer');
 END IF;
 UPDATE hms.paid_transfers SET status='completed',to_appointment=naid,decided_by=auth.uid(),decided_at=now(),decision_note=nullif(trim(coalesce(p_note,'')),'') WHERE id=t.id;
 PERFORM hms_private.v3_audit(p_org,p_branch,'transfer.approve','appointment',naid);
 RETURN jsonb_build_object('ok',true,'status','completed','appointmentId',naid,'additionalDuePaise',t.additional_due_paise,'refundDuePaise',t.refund_due_paise,'refundId',rid);
END; $$;
CREATE FUNCTION public.hms_v6_transfers(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'billing.read') OR hms_private.staff_permission(p_org,p_branch,'appointments.read')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."requestedAt" DESC),'[]'::jsonb) FROM (
  SELECT t.id,t.status,t.reason,t.received_paise AS "receivedPaise",t.new_fee_paise AS "newFeePaise",t.carried_paise AS "carriedPaise",t.additional_due_paise AS "additionalDuePaise",t.refund_due_paise AS "refundDuePaise",t.requested_at AS "requestedAt",t.decided_at AS "decidedAt",t.decision_note AS "decisionNote",
   a.reference,p.full_name AS patient,(SELECT display_name FROM hms.doctors WHERE id=a.doctor_id) AS "fromDoctor",(SELECT display_name FROM hms.doctors WHERE id=t.target_doctor) AS "toDoctor",(t.requested_by=auth.uid()) AS mine
  FROM hms.paid_transfers t JOIN hms.appointments a ON a.id=t.from_appointment JOIN hms.patients p ON p.id=t.patient_id WHERE t.organization_id=p_org AND t.branch_id=p_branch ORDER BY t.requested_at DESC LIMIT 100) x);
END; $$;

-- ================================================================================================ patient: my billing
CREATE FUNCTION public.hms_v6_my_billing(p_slug text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 SELECT id INTO org FROM hms.organizations WHERE slug=p_slug AND active;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."issuedAt" DESC),'[]'::jsonb) FROM (
  SELECT i.id,i.invoice_number AS number,i.status,i.issued_at AS "issuedAt",a.reference,d.display_name AS doctor,hms_private.invoice_money(i.id) AS money,
   (SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',r.receipt_number,'amountPaise',r.amount_paise)),'[]'::jsonb) FROM hms.receipts r JOIN hms.payments p ON p.id=r.payment_id AND p.status<>'reversed' WHERE r.invoice_id=i.id) AS receipts,
   (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'number',c.credit_note_number,'amountPaise',c.amount_paise)),'[]'::jsonb) FROM hms.credit_notes c WHERE c.invoice_id=i.id) AS "creditNotes",
   (SELECT coalesce(jsonb_agg(jsonb_build_object('id',rf.id,'status',rf.status,'amountPaise',rf.amount_paise)),'[]'::jsonb) FROM hms.refunds rf JOIN hms.payments p ON p.id=rf.payment_id WHERE p.invoice_id=i.id AND p.applied) AS refunds
  FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id JOIN hms.doctors d ON d.id=a.doctor_id
  WHERE i.organization_id=org AND EXISTS(SELECT 1 FROM hms.patient_owners po WHERE po.organization_id=org AND po.patient_id=a.patient_id AND po.user_id=auth.uid()) ORDER BY i.issued_at DESC LIMIT 100) x);
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_v6_find(uuid,uuid,text),public.hms_v6_dashboard(uuid,uuid,date),public.hms_v6_register(uuid,uuid,text,date,date),public.hms_v6_outstanding(uuid,uuid),
 public.hms_v6_cash_preview(uuid,uuid,date),public.hms_v6_cash_close(uuid,uuid,date,bigint,bigint,text),public.hms_v6_cash_history(uuid,uuid),
 public.hms_v6_transfer_quote(uuid,uuid,uuid,uuid),public.hms_v6_transfer_request(uuid,uuid,uuid,uuid,text,text),public.hms_v6_transfer_decide(uuid,uuid,uuid,boolean,text),public.hms_v6_transfers(uuid,uuid),public.hms_v6_my_billing(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_find(uuid,uuid,text),public.hms_v6_dashboard(uuid,uuid,date),public.hms_v6_register(uuid,uuid,text,date,date),public.hms_v6_outstanding(uuid,uuid),
 public.hms_v6_cash_preview(uuid,uuid,date),public.hms_v6_cash_close(uuid,uuid,date,bigint,bigint,text),public.hms_v6_cash_history(uuid,uuid),
 public.hms_v6_transfer_quote(uuid,uuid,uuid,uuid),public.hms_v6_transfer_request(uuid,uuid,uuid,uuid,text,text),public.hms_v6_transfer_decide(uuid,uuid,uuid,boolean,text),public.hms_v6_transfers(uuid,uuid),public.hms_v6_my_billing(text) TO authenticated;
COMMIT;
