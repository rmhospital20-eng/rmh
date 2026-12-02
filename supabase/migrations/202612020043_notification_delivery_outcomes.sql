BEGIN;
-- Keep the existing queue, leases, preference/ownership gates and bounded retry policy.
-- Provider acceptance is not delivery. An unknown send outcome requires explicit staff confirmation to retry.
CREATE OR REPLACE FUNCTION public.hms_v3_finish_notification(p_id uuid,p_lease uuid,p_state text,p_provider text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_state NOT IN ('sent','dead_letter','retry') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_state='sent' AND coalesce(p_provider,'') !~ '^[A-Za-z0-9._=+/-]{1,200}$' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.notification_jobs SET state=CASE WHEN p_state='retry' AND attempts<4 THEN 'queued' WHEN p_state='sent' THEN 'sent' ELSE 'dead_letter' END,
  next_attempt_at=now()+make_interval(mins=>least(60,5*attempts)),provider_message_id=CASE WHEN p_state='sent' THEN p_provider ELSE NULL END,
  last_error_code=CASE WHEN p_state='sent' THEN NULL WHEN p_state='retry' THEN 'temporary_provider_failure' WHEN p_provider='delivery_unknown' THEN 'delivery_unknown' ELSE 'delivery_review' END,lease_token=NULL
  WHERE id=p_id AND state='processing' AND lease_token=p_lease;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
END; $$;
-- Amend only untouched built-in wording, never administrator-authored templates.
CREATE FUNCTION hms_private.refund_notice_wording() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.template_key='refund_processed' AND NEW.updated_by IS NULL THEN
  IF NEW.language='hi' THEN NEW.subject:='प्रदाता ने धनवापसी संसाधित की';NEW.body:='भुगतान प्रदाता ने धनवापसी संसाधित होने की सूचना दी है। खाते में राशि जमा होने की जानकारी मूल भुगतान माध्यम में देखें। विवरण के लिए अस्पताल पोर्टल में साइन इन करें।';
  ELSE NEW.subject:='Refund processed by provider';NEW.body:='The payment provider reports the refund as processed. Check your original payment method for bank-credit information. Sign in to the hospital portal for details.'; END IF;
 END IF;RETURN NEW;
END; $$;
CREATE TRIGGER refund_notice_wording BEFORE INSERT OR UPDATE ON hms.notification_templates FOR EACH ROW EXECUTE FUNCTION hms_private.refund_notice_wording();
UPDATE hms.notification_templates SET body=body WHERE template_key='refund_processed' AND updated_by IS NULL;
REVOKE ALL ON FUNCTION public.hms_v3_finish_notification(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v3_finish_notification(uuid,uuid,text,text) TO service_role;
REVOKE ALL ON FUNCTION hms_private.refund_notice_wording() FROM PUBLIC,anon,authenticated;
COMMIT;
