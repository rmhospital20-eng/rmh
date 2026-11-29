BEGIN;
-- Phase 1B.3 (defect D-2): database-level immutability of clinical, financial and audit records.
-- Specification: docs/audits/2026-11-28-phase-1b/06-database-immutability-specification-and-migration-inventory.md
--
-- Design rules
--  * Rules are CONTENT-BASED. A trigger decides from OLD and NEW alone; no session variable, setting or caller
--    identity can authorise a change (so nothing a client can set re-opens a row).
--  * They apply to every role that reaches the table, including service_role and the SECURITY DEFINER functions
--    that run as the table owner. Existing legitimate flows were mapped first (see the specification): every current
--    function only INSERTs clinical/audit rows (so those tables are fully append-only today), and only advances
--    status on the finance rows (so those keep a status graph and immutable facts).
--  * What this does NOT do: a database owner or superuser can still DISABLE a trigger, ALTER the table or restore a
--    backup. Tamper EVIDENCE for that actor is the audit hash chain with external checkpoints (Phase 1B.4).
--  * Existing rows are not modified. Historical encounters are NOT marked signed.
--  * Clinical finalisation (note signed_at, encounter status) and prescription void / supersede have NO function yet,
--    so nothing may change those rows now - not even a status the future function will need. Phase 1C ships its
--    controlled transition functions together with a migration that relaxes exactly those triggers, and tests them.

-- ------------------------------------------------------------------------------------------ append-only tables
-- No UPDATE, DELETE or TRUNCATE ever. Corrections are new rows (new note version, amendment, superseding prescription).
CREATE FUNCTION hms_private.deny_truncate() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_RECORD: TRUNCATE is not allowed on %',TG_TABLE_NAME; END; $$;
CREATE FUNCTION hms_private.deny_change() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_RECORD: % is not allowed on %',TG_OP,TG_TABLE_NAME; END; $$;

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['audit_logs','appointment_status_history','vitals','diagnoses','prescription_items','invoice_items','clinical_notes','encounters','prescriptions'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON hms.%I FOR EACH ROW EXECUTE FUNCTION hms_private.deny_change()','immutable_'||t,t);
 END LOOP;
 -- TRUNCATE is blocked on every protected table (append-only and constrained alike) and on the security stream.
 FOREACH t IN ARRAY ARRAY['audit_logs','appointment_status_history','vitals','diagnoses','prescription_items','invoice_items',
  'clinical_notes','encounters','prescriptions','payments','refunds','webhook_events','invoices','payment_orders','security_events','patient_documents','paper_prescription_archive','prescription_handover'] LOOP
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON hms.%I FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate()','no_truncate_'||t,t);
 END LOOP;
END $$;

-- ----------------------------------------------------------------------------------------------- finance
-- Financial FACTS (amounts, currency, provider references, owners, numbers) never change; STATUS follows a graph.
CREATE FUNCTION hms_private.guard_payments() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on payments'; END IF;
 IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: payment facts cannot change'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='pending' AND NEW.status IN ('captured','failed','reconciliation_required'))
   OR (OLD.status='reconciliation_required' AND NEW.status IN ('captured','failed','partially_refunded','refunded'))
   OR (OLD.status='captured' AND NEW.status IN ('partially_refunded','refunded'))
   OR (OLD.status='partially_refunded' AND NEW.status IN ('partially_refunded','refunded'))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: payment status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_payments BEFORE UPDATE OR DELETE ON hms.payments FOR EACH ROW EXECUTE FUNCTION hms_private.guard_payments();

-- A provider reference or approver may be filled once (NULL -> value); amount, payment, reason and key never change.
CREATE FUNCTION hms_private.guard_refunds() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on refunds'; END IF;
 IF (to_jsonb(NEW)-'status'-'provider_refund_id'-'approved_by') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'provider_refund_id'-'approved_by') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: refund facts cannot change'; END IF;
 IF NEW.provider_refund_id IS DISTINCT FROM OLD.provider_refund_id AND OLD.provider_refund_id IS NOT NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: provider refund reference is set once'; END IF;
 IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND OLD.approved_by IS NOT NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: the refund approver is set once'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='requested' AND NEW.status IN ('approved','processing','rejected','failed'))
   OR (OLD.status='approved' AND NEW.status IN ('processing','failed','rejected'))
   OR (OLD.status='processing' AND NEW.status IN ('processed','failed'))
   OR (OLD.status='failed' AND NEW.status IN ('processing','processed'))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: refund status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_refunds BEFORE UPDATE OR DELETE ON hms.refunds FOR EACH ROW EXECUTE FUNCTION hms_private.guard_refunds();

CREATE FUNCTION hms_private.guard_webhook_events() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on webhook_events'; END IF;
 IF (to_jsonb(NEW)-'state'-'processed_at') IS DISTINCT FROM (to_jsonb(OLD)-'state'-'processed_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: webhook event facts cannot change'; END IF;
 -- A processed event is final. A duplicate delivery re-stamping it is harmless and idempotent: the FIRST processing time is kept.
 IF OLD.state='processed' THEN
  IF NEW.state<>'processed' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a processed webhook event is final'; END IF;
  NEW.processed_at:=OLD.processed_at;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_webhook_events BEFORE UPDATE OR DELETE ON hms.webhook_events FOR EACH ROW EXECUTE FUNCTION hms_private.guard_webhook_events();

-- Invoice number, owner, amount, currency and dates are facts. The order claim (a payment-order handle) and status may move.
CREATE FUNCTION hms_private.guard_invoices() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on invoices'; END IF;
 IF (to_jsonb(NEW)-'status'-'order_claim'-'order_claimed_at') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'order_claim'-'order_claimed_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: invoice facts cannot change'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='draft' AND NEW.status IN ('issued','void')) OR (OLD.status='issued' AND NEW.status IN ('settled','void'))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: invoice status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_invoices BEFORE UPDATE OR DELETE ON hms.invoices FOR EACH ROW EXECUTE FUNCTION hms_private.guard_invoices();

CREATE FUNCTION hms_private.guard_payment_orders() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on payment_orders'; END IF;
 IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: payment order facts cannot change'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='created' AND NEW.status IN ('paid','failed','expired','reconciliation_required'))
   -- a second capture on a paid order, or a refund of the only capture, are real flows (migrations 007, 010, 018)
   OR (OLD.status='paid' AND NEW.status IN ('reconciliation_required','expired'))
   OR (OLD.status='reconciliation_required' AND NEW.status IN ('paid','failed','expired'))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: payment order status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_payment_orders BEFORE UPDATE OR DELETE ON hms.payment_orders FOR EACH ROW EXECUTE FUNCTION hms_private.guard_payment_orders();

-- ------------------------------------------------------------------------------------------------ documents
-- A document row's identity and storage reference never change; verification of a paper prescription is set once.
CREATE FUNCTION hms_private.guard_paper_archive() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on paper_prescription_archive'; END IF;
 IF (to_jsonb(NEW)-'verified_by'-'verified_at') IS DISTINCT FROM (to_jsonb(OLD)-'verified_by'-'verified_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: archive facts cannot change'; END IF;
 IF OLD.verified_at IS NOT NULL AND (NEW.verified_at IS DISTINCT FROM OLD.verified_at OR NEW.verified_by IS DISTINCT FROM OLD.verified_by) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: verification is set once'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_paper_archive BEFORE UPDATE OR DELETE ON hms.paper_prescription_archive FOR EACH ROW EXECUTE FUNCTION hms_private.guard_paper_archive();
CREATE TRIGGER immutable_prescription_handover BEFORE UPDATE OR DELETE ON hms.prescription_handover FOR EACH ROW EXECUTE FUNCTION hms_private.deny_change();

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
