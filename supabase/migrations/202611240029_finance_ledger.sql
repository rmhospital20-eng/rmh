BEGIN;
-- Phase 3 (part 1): finance ledger foundation. Append-only; 001-028 untouched.
--  * D-12: financial-year invoice, receipt and credit-note numbers from an atomic sequence (format provisional, accountant to approve).
--  * D-8: an additional capture on an already-paid order is recorded as its own payment with a reconciliation issue; the order, the
--    invoice and what the patient sees stay "paid". Appointment, invoice, payment, refund and reconciliation states are separate.
--  * Issued financial records are never edited: charges, discounts, credit notes, reversals and refunds are separate rows.
--  * Nothing here assumes GST registration; tax fields are configuration only.

-- ================================================================================================ permissions
INSERT INTO hms.permissions(key,description) VALUES
 ('invoices.adjust','Add service charges and discounts to an open invoice'),
 ('discounts.approve','Approve discounts above the branch limit'),
 ('payments.reverse.request','Request reversal of an incorrectly recorded offline payment'),
 ('payments.reverse.approve','Approve reversal of an offline payment'),
 ('billing.close','Close the daily cash register'),
 ('transfers.approve','Approve the transfer of a paid visit to another doctor'),
 ('finance.settings','Change finance numbering, tax and refund settings')
ON CONFLICT DO NOTHING;
INSERT INTO hms.role_permissions(role_key,permission_key) VALUES
 ('billing','invoices.adjust'),('billing','payments.reverse.request'),('billing','billing.close'),('billing','transfers.approve'),
 ('super_admin','invoices.adjust'),('super_admin','discounts.approve'),('super_admin','payments.reverse.request'),('super_admin','payments.reverse.approve'),
 ('super_admin','billing.close'),('super_admin','transfers.approve'),('super_admin','finance.settings')
ON CONFLICT DO NOTHING;
-- These need a recent authenticator check in addition to the normal session rules.
CREATE OR REPLACE FUNCTION hms_private.sensitive_permission(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT p = ANY(ARRAY['refunds.approve','roles.manage','users.manage','settings.manage','records.custodian','discounts.approve','payments.reverse.approve','billing.close','transfers.approve','finance.settings']); $$;

-- ================================================================================================ settings
CREATE TABLE hms.finance_settings (
 organization_id uuid NOT NULL, branch_id uuid NOT NULL,
 fy_start_month smallint NOT NULL DEFAULT 4 CHECK(fy_start_month BETWEEN 1 AND 12),
 number_scope text NOT NULL DEFAULT 'organization' CHECK(number_scope IN ('organization','branch')),
 invoice_prefix text NOT NULL DEFAULT 'INV' CHECK(invoice_prefix ~ '^[A-Z]{2,6}$'),
 receipt_prefix text NOT NULL DEFAULT 'RCP' CHECK(receipt_prefix ~ '^[A-Z]{2,6}$'),
 credit_note_prefix text NOT NULL DEFAULT 'CN' CHECK(credit_note_prefix ~ '^[A-Z]{2,6}$'),
 gst_registered boolean NOT NULL DEFAULT false, gstin text CHECK(gstin IS NULL OR length(gstin) BETWEEN 5 AND 20), tax_note text CHECK(tax_note IS NULL OR length(tax_note)<=300),
 refund_eta_min_days smallint NOT NULL DEFAULT 3 CHECK(refund_eta_min_days BETWEEN 0 AND 60), refund_eta_max_days smallint NOT NULL DEFAULT 5 CHECK(refund_eta_max_days BETWEEN 0 AND 60),
 discount_approval_paise bigint NOT NULL DEFAULT 50000 CHECK(discount_approval_paise>=0),
 offline_methods text[] NOT NULL DEFAULT ARRAY['cash','upi_offline','card_offline','bank_transfer'],
 legal_name text CHECK(legal_name IS NULL OR length(legal_name)<=150), address_text text CHECK(address_text IS NULL OR length(address_text)<=300),
 phone text CHECK(phone IS NULL OR length(phone)<=30), email text CHECK(email IS NULL OR length(email)<=120),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,branch_id), FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id),
 CHECK(refund_eta_min_days<=refund_eta_max_days)
);
ALTER TABLE hms.finance_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.finance_settings FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE hms.service_catalog (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id), code text NOT NULL CHECK(code ~ '^[A-Z0-9_-]{2,20}$'),
 name text NOT NULL CHECK(length(name) BETWEEN 2 AND 100), price_paise bigint NOT NULL CHECK(price_paise>=0 AND price_paise<=100000000), active boolean NOT NULL DEFAULT true,
 UNIQUE(organization_id,code), UNIQUE(organization_id,id)
);
ALTER TABLE hms.service_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.service_catalog FROM PUBLIC,anon,authenticated,service_role;

-- ================================================================================================ numbering
CREATE TABLE hms.number_sequences (
 organization_id uuid NOT NULL, scope_key text NOT NULL, kind text NOT NULL CHECK(kind IN ('invoice','receipt','credit_note')), fy text NOT NULL, last_value bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(organization_id,scope_key,kind,fy)
);
ALTER TABLE hms.number_sequences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.number_sequences FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION hms_private.next_number(p_org uuid,p_branch uuid,p_kind text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE fs hms.finance_settings%ROWTYPE; tz text; code text; local_at timestamptz:=now(); d date; y integer; fyc text; scope text; n bigint; prefix text; mid text:='';
BEGIN
 SELECT * INTO fs FROM hms.finance_settings WHERE organization_id=p_org AND branch_id=p_branch;
 IF NOT FOUND THEN fs.fy_start_month:=4; fs.number_scope:='organization'; fs.invoice_prefix:='INV'; fs.receipt_prefix:='RCP'; fs.credit_note_prefix:='CN'; END IF;
 SELECT timezone,b.code INTO tz,code FROM hms.branches b WHERE b.id=p_branch;
 d:=(local_at AT TIME ZONE coalesce(tz,'Asia/Kolkata'))::date;
 y:=extract(year FROM d)::integer;
 IF extract(month FROM d)<fs.fy_start_month THEN y:=y-1; END IF;
 IF fs.fy_start_month=1 THEN fyc:=lpad(y::text,4,'0'); ELSE fyc:=lpad((y%100)::text,2,'0')||lpad(((y+1)%100)::text,2,'0'); END IF;
 scope:='org'; IF fs.number_scope='branch' THEN scope:=p_branch::text; mid:=upper(code)||'-'; END IF;
 INSERT INTO hms.number_sequences(organization_id,scope_key,kind,fy,last_value) VALUES(p_org,scope,p_kind,fyc,1)
  ON CONFLICT(organization_id,scope_key,kind,fy) DO UPDATE SET last_value=hms.number_sequences.last_value+1 RETURNING last_value INTO n;
 prefix:=fs.invoice_prefix; IF p_kind='receipt' THEN prefix:=fs.receipt_prefix; ELSIF p_kind='credit_note' THEN prefix:=fs.credit_note_prefix; END IF;
 RETURN prefix||'-'||mid||fyc||'-'||lpad(n::text,6,'0');
END; $$;

-- Every new invoice gets its number from the sequence, whatever the caller supplied. Existing invoices are never renumbered.
CREATE FUNCTION hms_private.assign_invoice_number() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN NEW.invoice_number:=hms_private.next_number(NEW.organization_id,NEW.branch_id,'invoice'); RETURN NEW; END; $$;
CREATE TRIGGER assign_invoice_number BEFORE INSERT ON hms.invoices FOR EACH ROW EXECUTE FUNCTION hms_private.assign_invoice_number();

-- ================================================================================================ ledger tables
CREATE TABLE hms.invoice_adjustments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, invoice_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('service_charge','discount')), service_id uuid, description text NOT NULL CHECK(length(description) BETWEEN 2 AND 120),
 quantity integer NOT NULL DEFAULT 1 CHECK(quantity BETWEEN 1 AND 100), amount_paise bigint NOT NULL CHECK(amount_paise>0),
 reason text CHECK(reason IS NULL OR length(reason) BETWEEN 3 AND 200), created_by uuid NOT NULL REFERENCES auth.users(id), approved_by uuid REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(kind<>'discount' OR reason IS NOT NULL), FOREIGN KEY(organization_id,invoice_id) REFERENCES hms.invoices(organization_id,id)
);
CREATE INDEX invoice_adjustments_invoice_idx ON hms.invoice_adjustments(invoice_id);
CREATE TABLE hms.credit_notes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, invoice_id uuid NOT NULL, credit_note_number text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('cancellation','refund','correction','transfer_out','duplicate_payment')), amount_paise bigint NOT NULL CHECK(amount_paise>0),
 reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 200), refund_id uuid UNIQUE REFERENCES hms.refunds(id), issued_by uuid REFERENCES auth.users(id), issued_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,credit_note_number), FOREIGN KEY(organization_id,invoice_id) REFERENCES hms.invoices(organization_id,id)
);
CREATE INDEX credit_notes_invoice_idx ON hms.credit_notes(invoice_id);
CREATE TABLE hms.receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, invoice_id uuid NOT NULL, payment_id uuid NOT NULL UNIQUE REFERENCES hms.payments(id),
 receipt_number text NOT NULL, amount_paise bigint NOT NULL CHECK(amount_paise>0), issued_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,receipt_number), FOREIGN KEY(organization_id,invoice_id) REFERENCES hms.invoices(organization_id,id)
);
CREATE INDEX receipts_invoice_idx ON hms.receipts(invoice_id);

CREATE FUNCTION hms_private.guard_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_RECORD: % on % is not allowed (append-only)',TG_OP,TG_TABLE_NAME; END; $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['invoice_adjustments','credit_notes','receipts'] LOOP
  EXECUTE format('ALTER TABLE hms.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON hms.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON hms.%I FOR EACH ROW EXECUTE FUNCTION hms_private.guard_append_only()','immutable_'||t,t);
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON hms.%I FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate()','no_truncate_'||t,t);
 END LOOP;
END $$;

-- ================================================================================================ payments (extended, still immutable facts)
DO $$
DECLARE c record;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='hms.payments'::regclass AND contype='c'
   AND (pg_get_constraintdef(oid) ILIKE '%''cash''%' OR pg_get_constraintdef(oid) ILIKE '%''partially_refunded''%') LOOP
  EXECUTE format('ALTER TABLE hms.payments DROP CONSTRAINT %I',c.conname);
 END LOOP;
END $$;
ALTER TABLE hms.payments
 ADD CONSTRAINT payments_method_check CHECK(method IN ('razorpay','cash','upi_offline','card_offline','bank_transfer','other_offline','transfer')),
 ADD CONSTRAINT payments_status_check CHECK(status IN ('pending','captured','failed','partially_refunded','refunded','reconciliation_required','reversed')),
 ADD COLUMN reference text CHECK(reference IS NULL OR length(reference) BETWEEN 1 AND 60),
 ADD COLUMN method_label text CHECK(method_label IS NULL OR length(method_label) BETWEEN 2 AND 40),
 ADD COLUMN request_id uuid,
 ADD COLUMN source_payment_id uuid REFERENCES hms.payments(id),
 ADD COLUMN applied boolean NOT NULL DEFAULT true,
 ADD CONSTRAINT payments_transfer_source CHECK(method<>'transfer' OR source_payment_id IS NOT NULL);
CREATE UNIQUE INDEX payments_request_unique ON hms.payments(organization_id,request_id) WHERE request_id IS NOT NULL;

-- A payment is a fact; only its status moves. 'reversed' is reachable only through an approved reversal (see 030).
CREATE OR REPLACE FUNCTION hms_private.guard_payments() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on payments'; END IF;
 IF (to_jsonb(NEW)-'status') IS DISTINCT FROM (to_jsonb(OLD)-'status') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: payment facts cannot change'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='pending' AND NEW.status IN ('captured','failed','reconciliation_required'))
   OR (OLD.status='reconciliation_required' AND NEW.status IN ('captured','failed','partially_refunded','refunded'))
   OR (OLD.status='captured' AND NEW.status IN ('partially_refunded','refunded'))
   OR (OLD.status='partially_refunded' AND NEW.status IN ('partially_refunded','refunded'))
   OR (OLD.status='captured' AND NEW.status='reversed' AND OLD.method NOT IN ('razorpay','transfer')
       AND EXISTS(SELECT 1 FROM hms.payment_reversals r WHERE r.payment_id=NEW.id AND r.status='approved' AND r.decided_at=now()))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: payment status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;

CREATE TABLE hms.payment_reversals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, payment_id uuid NOT NULL UNIQUE REFERENCES hms.payments(id), invoice_id uuid NOT NULL,
 amount_paise bigint NOT NULL CHECK(amount_paise>0), reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 300),
 requested_by uuid NOT NULL REFERENCES auth.users(id), requested_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected')), decided_by uuid REFERENCES auth.users(id), decided_at timestamptz, decision_note text CHECK(decision_note IS NULL OR length(decision_note)<=300),
 CHECK(status='requested' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)), CHECK(decided_by IS NULL OR decided_by<>requested_by),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES hms.invoices(organization_id,id)
);
ALTER TABLE hms.payment_reversals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.payment_reversals FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION hms_private.guard_reversals() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on payment_reversals'; END IF;
 IF (to_jsonb(NEW)-'status'-'decided_by'-'decided_at'-'decision_note') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'decided_by'-'decided_at'-'decision_note') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: reversal facts cannot change'; END IF;
 IF OLD.status<>'requested' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a decided reversal is final'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_payment_reversals BEFORE UPDATE OR DELETE ON hms.payment_reversals FOR EACH ROW EXECUTE FUNCTION hms_private.guard_reversals();
CREATE TRIGGER no_truncate_payment_reversals BEFORE TRUNCATE ON hms.payment_reversals FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

-- An invoice reopens (settled -> issued) only in the same transaction as a recorded additional charge or an approved reversal.
CREATE OR REPLACE FUNCTION hms_private.guard_invoices() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on invoices'; END IF;
 IF (to_jsonb(NEW)-'status'-'order_claim'-'order_claimed_at') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'order_claim'-'order_claimed_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: invoice facts cannot change'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='draft' AND NEW.status IN ('issued','void')) OR (OLD.status='issued' AND NEW.status IN ('settled','void'))
   OR (OLD.status='settled' AND NEW.status='issued' AND (
        EXISTS(SELECT 1 FROM hms.invoice_adjustments a WHERE a.invoice_id=NEW.id AND a.kind='service_charge' AND a.created_at=now())
     OR EXISTS(SELECT 1 FROM hms.payment_reversals r WHERE r.invoice_id=NEW.id AND r.status='approved' AND r.decided_at=now())))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: invoice status cannot move from % to %',OLD.status,NEW.status; END IF;
 RETURN NEW;
END; $$;

-- ================================================================================================ refunds (ledger-style: several partial refunds per payment)
ALTER TABLE hms.refunds
 ADD COLUMN kind text CHECK(kind IS NULL OR kind IN ('cancellation','full','partial','duplicate_payment','transfer_difference','other')),
 ADD COLUMN note text CHECK(note IS NULL OR length(note)<=300), ADD COLUMN requested_by uuid REFERENCES auth.users(id),
 ADD COLUMN decision_note text CHECK(decision_note IS NULL OR length(decision_note)<=300), ADD COLUMN decided_at timestamptz,
 ADD COLUMN attempts integer NOT NULL DEFAULT 0, ADD COLUMN payout_method text CHECK(payout_method IS NULL OR length(payout_method)<=30),
 ADD COLUMN payout_reference text CHECK(payout_reference IS NULL OR length(payout_reference)<=60), ADD COLUMN completed_at timestamptz;
DROP INDEX hms.full_refund_one_per_payment;
-- One OPEN refund per payment at a time (no duplicate submission); several completed partial refunds are allowed up to the collected amount.
CREATE UNIQUE INDEX refund_one_open_per_payment ON hms.refunds(organization_id,payment_id) WHERE status IN ('requested','approved','processing');
CREATE OR REPLACE FUNCTION hms_private.guard_refunds() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on refunds'; END IF;
 IF (to_jsonb(NEW)-'status'-'provider_refund_id'-'approved_by'-'decision_note'-'decided_at'-'attempts'-'payout_method'-'payout_reference'-'completed_at')
    IS DISTINCT FROM (to_jsonb(OLD)-'status'-'provider_refund_id'-'approved_by'-'decision_note'-'decided_at'-'attempts'-'payout_method'-'payout_reference'-'completed_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: refund facts cannot change'; END IF;
 IF NEW.provider_refund_id IS DISTINCT FROM OLD.provider_refund_id AND OLD.provider_refund_id IS NOT NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: provider refund reference is set once'; END IF;
 IF NEW.approved_by IS DISTINCT FROM OLD.approved_by AND OLD.approved_by IS NOT NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: the refund approver is set once'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
   (OLD.status='requested' AND NEW.status IN ('approved','processing','rejected','failed'))
   OR (OLD.status='approved' AND NEW.status IN ('processing','failed','rejected'))
   OR (OLD.status='processing' AND NEW.status IN ('processed','failed'))
   OR (OLD.status='failed' AND NEW.status IN ('processing','processed'))) THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: refund status cannot move from % to %',OLD.status,NEW.status; END IF;
 IF OLD.status IN ('processed','rejected') AND NEW.status IS DISTINCT FROM OLD.status THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a finished refund is final'; END IF;
 RETURN NEW;
END; $$;

-- ================================================================================================ reconciliation issues
CREATE TABLE hms.reconciliation_issues (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('duplicate_capture','late_capture','amount_mismatch','refund_mismatch','webhook_unmatched','other')),
 payment_id uuid REFERENCES hms.payments(id), invoice_id uuid, order_id uuid, refund_id uuid REFERENCES hms.refunds(id), amount_paise bigint CHECK(amount_paise IS NULL OR amount_paise>=0), detail text CHECK(detail IS NULL OR length(detail)<=300),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','refund_requested','resolved','dismissed')), resolution text CHECK(resolution IS NULL OR length(resolution)<=300),
 resolved_by uuid REFERENCES auth.users(id), resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX reconciliation_one_per_payment ON hms.reconciliation_issues(payment_id) WHERE payment_id IS NOT NULL AND kind IN ('duplicate_capture','late_capture');
ALTER TABLE hms.reconciliation_issues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.reconciliation_issues FROM PUBLIC,anon,authenticated,service_role;

-- ================================================================================================ money helpers
-- Everything is derived from ledger rows; nothing is stored twice. Only payments that were APPLIED to the invoice count as received.
CREATE FUNCTION hms_private.invoice_money(p_invoice uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH i AS (SELECT id,total_paise,status FROM hms.invoices WHERE id=p_invoice),
 ch AS (SELECT coalesce(sum(amount_paise) FILTER (WHERE kind='service_charge'),0) c, coalesce(sum(amount_paise) FILTER (WHERE kind='discount'),0) d FROM hms.invoice_adjustments WHERE invoice_id=p_invoice),
 cn AS (SELECT coalesce(sum(amount_paise) FILTER (WHERE kind<>'duplicate_payment'),0) v, coalesce(sum(amount_paise) FILTER (WHERE kind='transfer_out'),0) t FROM hms.credit_notes WHERE invoice_id=p_invoice),
 pay AS (SELECT coalesce(sum(amount_paise) FILTER (WHERE applied AND status IN ('captured','partially_refunded','refunded')),0) r FROM hms.payments WHERE invoice_id=p_invoice),
 rf AS (SELECT coalesce(sum(r.amount_paise),0) x FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id WHERE p.invoice_id=p_invoice AND p.applied AND r.status='processed')
 SELECT jsonb_build_object('invoiceStatus',i.status,'totalPaise',i.total_paise,'chargesPaise',ch.c,'discountsPaise',ch.d,'creditNotesPaise',cn.v,
  'netPaise',i.total_paise+ch.c-ch.d-cn.v,'receivedPaise',pay.r,'refundedPaise',rf.x,'transferredOutPaise',cn.t,
  'netReceivedPaise',pay.r-rf.x-cn.t,
  'balancePaise',greatest((i.total_paise+ch.c-ch.d-cn.v)-(pay.r-rf.x-cn.t),0),'overpaidPaise',greatest((pay.r-rf.x-cn.t)-(i.total_paise+ch.c-ch.d-cn.v),0))
 FROM i,ch,cn,pay,rf; $$;
CREATE FUNCTION hms_private.invoice_balance(p_invoice uuid) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (hms_private.invoice_money(p_invoice)->>'balancePaise')::bigint; $$;
CREATE FUNCTION hms_private.settle_if_paid(p_invoice uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF hms_private.invoice_balance(p_invoice)=0 THEN UPDATE hms.invoices SET status='settled' WHERE id=p_invoice AND status='issued'; END IF;
END; $$;

-- A receipt for every applied, captured payment (not for internal transfer credits).
CREATE FUNCTION hms_private.issue_receipt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE;
BEGIN
 IF NEW.status='captured' AND NEW.applied AND NEW.method<>'transfer' THEN
  SELECT * INTO i FROM hms.invoices WHERE id=NEW.invoice_id;
  INSERT INTO hms.receipts(organization_id,branch_id,invoice_id,payment_id,receipt_number,amount_paise,issued_at)
  VALUES(NEW.organization_id,i.branch_id,NEW.invoice_id,NEW.id,hms_private.next_number(NEW.organization_id,i.branch_id,'receipt'),NEW.amount_paise,coalesce(NEW.captured_at,now())) ON CONFLICT(payment_id) DO NOTHING;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER issue_receipt AFTER INSERT OR UPDATE OF status ON hms.payments FOR EACH ROW EXECUTE FUNCTION hms_private.issue_receipt();

CREATE FUNCTION hms_private.issue_credit_note(p_invoice uuid,p_kind text,p_amount bigint,p_reason text,p_refund uuid,p_actor uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i hms.invoices%ROWTYPE; cid uuid;
BEGIN
 SELECT * INTO i FROM hms.invoices WHERE id=p_invoice;
 INSERT INTO hms.credit_notes(organization_id,branch_id,invoice_id,credit_note_number,kind,amount_paise,reason,refund_id,issued_by)
 VALUES(i.organization_id,i.branch_id,i.id,hms_private.next_number(i.organization_id,i.branch_id,'credit_note'),p_kind,p_amount,p_reason,p_refund,p_actor) RETURNING id INTO cid;
 RETURN cid;
END; $$;

-- ================================================================================================ D-8: the capture engine
CREATE OR REPLACE FUNCTION public.hms_capture_payment(p_order text,p_payment text,p_amount bigint,p_currency text,p_event text,p_digest text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE po hms.payment_orders%ROWTYPE; i hms.invoices%ROWTYPE; a hms.appointments%ROWTYPE; pid uuid; final_state text; existing hms.payments%ROWTYPE; is_applied boolean:=true; issue_kind text;
BEGIN
 SELECT * INTO po FROM hms.payment_orders WHERE provider_order_id=p_order;
 IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
 SELECT * INTO i FROM hms.invoices WHERE id=po.invoice_id;
 SELECT * INTO a FROM hms.appointments WHERE id=i.appointment_id;
 -- Always lock slot, appointment, invoice, order in that order. Captures and reservations serialize.
 PERFORM 1 FROM hms.appointment_slots WHERE id=a.slot_id FOR UPDATE;
 SELECT * INTO a FROM hms.appointments WHERE id=a.id FOR UPDATE;
 SELECT * INTO i FROM hms.invoices WHERE id=i.id FOR UPDATE;
 SELECT * INTO po FROM hms.payment_orders WHERE id=po.id FOR UPDATE;
 IF p_currency<>'INR' OR po.amount_paise<>p_amount OR p_amount<=0 OR p_payment !~ '^pay_[A-Za-z0-9]+$' THEN RAISE EXCEPTION 'PAYMENT_MISMATCH'; END IF;
 IF p_event IS NOT NULL THEN
  INSERT INTO hms.webhook_events(provider,provider_event_id,event_type,payload_digest) VALUES('razorpay',p_event,'payment.captured',p_digest) ON CONFLICT(provider,provider_event_id) DO NOTHING;
 END IF;
 SELECT * INTO existing FROM hms.payments WHERE provider_payment_id=p_payment;
 IF existing.id IS NOT NULL THEN
  IF existing.order_id<>po.id OR existing.amount_paise<>p_amount THEN RAISE EXCEPTION 'PAYMENT_MISMATCH'; END IF;
 ELSE
  IF a.status='held' AND a.hold_expires_at>now() AND EXISTS(SELECT 1 FROM hms.appointment_slots s WHERE s.id=a.slot_id AND s.enabled AND s.starts_at>now()) AND NOT EXISTS(SELECT 1 FROM hms.doctor_leaves l JOIN hms.appointment_slots s ON s.id=a.slot_id WHERE l.organization_id=a.organization_id AND l.doctor_id=a.doctor_id AND tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')) AND i.status='issued' AND po.status='created' THEN
   final_state:='captured';
   UPDATE hms.appointments SET status='confirmed',updated_at=now() WHERE id=a.id;
   INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,reason_code) VALUES(a.organization_id,a.id,'held','confirmed','payment_captured');
   UPDATE hms.invoices SET status='settled' WHERE id=i.id;
   UPDATE hms.payment_orders SET status='paid' WHERE id=po.id;
   PERFORM hms_private.confirm_care(a.id);
  ELSIF po.status='paid' AND i.status='settled' THEN
   -- An ADDITIONAL capture on an order that is already paid. The original payment, the order and the invoice stay exactly as they are;
   -- the extra money is its own unapplied payment with a reconciliation issue and an authorised refund path.
   final_state:='reconciliation_required'; is_applied:=false; issue_kind:='duplicate_capture';
  ELSE
   -- Money arrived for a booking that can no longer take it (hold expired, slot gone, visit cancelled).
   final_state:='reconciliation_required'; is_applied:=false; issue_kind:='late_capture';
   UPDATE hms.payment_orders SET status='reconciliation_required' WHERE id=po.id;
   IF a.status='held' AND a.hold_expires_at<=now() THEN PERFORM hms_private.expire_slot_holds(a.organization_id,a.slot_id); END IF;
  END IF;
  INSERT INTO hms.payments(organization_id,invoice_id,order_id,method,provider_payment_id,amount_paise,status,captured_at,applied) VALUES(a.organization_id,i.id,po.id,'razorpay',p_payment,p_amount,final_state,now(),is_applied) RETURNING id INTO pid;
  IF issue_kind IS NOT NULL THEN
   INSERT INTO hms.reconciliation_issues(organization_id,branch_id,kind,payment_id,invoice_id,order_id,amount_paise,detail) VALUES(a.organization_id,a.branch_id,issue_kind,pid,i.id,po.id,p_amount,
    (CASE WHEN issue_kind='duplicate_capture' THEN 'A second capture arrived for an order that was already paid.' ELSE 'A capture arrived after the booking could no longer accept it.' END));
  END IF;
  INSERT INTO hms.audit_logs(organization_id,branch_id,action,resource_type,resource_id,result) VALUES(a.organization_id,a.branch_id,(CASE WHEN final_state='captured' THEN 'payment.capture' ELSE 'payment.review_required' END),'payment',pid,'success');
 END IF;
 IF p_event IS NOT NULL THEN UPDATE hms.webhook_events SET state='processed',processed_at=now() WHERE provider='razorpay' AND provider_event_id=p_event; END IF;
 RETURN hms_private.booking_view(a.id);
END; $$;

-- What the patient and reception see: the booking's payment status is derived from APPLIED payments only, so an extra capture
-- (or its refund) never changes it. Adds the amount still due for part-paid invoices.
CREATE OR REPLACE FUNCTION hms_private.booking_view(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('id',a.id,'reference',a.reference,'mrn',p.mrn,'status',(CASE WHEN a.status='held' AND a.hold_expires_at<=now() THEN 'expired' ELSE a.status END),'expiresAt',a.hold_expires_at,'feePaise',a.fee_paise,'paymentChoice',a.payment_choice,'invoiceNumber',i.invoice_number,'orderId',po.provider_order_id,
  'paymentStatus',(CASE WHEN po.status='reconciliation_required' THEN 'needs_review'
     WHEN EXISTS(SELECT 1 FROM hms.payments rp WHERE rp.invoice_id=i.id AND rp.applied AND rp.status='partially_refunded') THEN 'partially_refunded'
     WHEN EXISTS(SELECT 1 FROM hms.payments rp WHERE rp.invoice_id=i.id AND rp.applied AND rp.status='refunded') THEN 'refunded'
     WHEN i.status='settled' THEN 'paid'
     WHEN i.status='void' THEN 'void'
     WHEN i.status='issued' AND (hms_private.invoice_money(i.id)->>'receivedPaise')::bigint>0 THEN 'partially_paid'
     WHEN i.order_claim IS NOT NULL AND po.id IS NULL THEN 'order_pending_review'
     ELSE 'unpaid' END),
  'balancePaise',(hms_private.invoice_money(i.id)->>'balancePaise')::bigint,'doctor',d.display_name,'startsAt',s.starts_at,'patient',p.full_name)
 FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id JOIN hms.doctors d ON d.id=a.doctor_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.invoices i ON i.appointment_id=a.id LEFT JOIN hms.payment_orders po ON po.invoice_id=i.id WHERE a.id=p_id;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_capture_payment(text,text,bigint,text,text,text) FROM PUBLIC,anon,authenticated;
COMMIT;
