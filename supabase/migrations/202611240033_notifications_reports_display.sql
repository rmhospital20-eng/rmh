BEGIN;
-- Phase 3 (part 5): notification templates and history, operational reports, waiting-room display data. Append-only.
-- Real SMS, WhatsApp and e-mail stay disabled in the portal (no provider is activated by anything here). Messages carry no
-- diagnosis, medicine or document names: they only say that something is available in the portal.

-- ================================================================================================ templates
CREATE TABLE hms.notification_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id),
 template_key text NOT NULL CHECK(template_key IN ('appointment_confirmed','reminder_24h','reminder_1h','appointment_changed','appointment_cancelled','payment_received','refund_initiated','refund_processed','refund_failed','record_available','prescription_corrected','followup_reminder')),
 language text NOT NULL CHECK(language IN ('en','hi')), subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 120), body text NOT NULL CHECK(length(body) BETWEEN 10 AND 500), active boolean NOT NULL DEFAULT true,
 updated_by uuid REFERENCES auth.users(id), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,template_key,language)
);
ALTER TABLE hms.notification_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.notification_templates FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION hms_private.seed_templates(p_org uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO hms.notification_templates(organization_id,template_key,language,subject,body) VALUES
 (p_org,'appointment_confirmed','en','Appointment confirmed','Your appointment has been confirmed. Sign in to the hospital portal for the time and doctor.'),
 (p_org,'appointment_confirmed','hi','अपॉइंटमेंट की पुष्टि','आपकी अपॉइंटमेंट की पुष्टि हो गई है। समय और डॉक्टर की जानकारी के लिए अस्पताल पोर्टल में साइन इन करें।'),
 (p_org,'reminder_24h','en','Appointment reminder','You have an appointment tomorrow. Sign in to the hospital portal for details.'),
 (p_org,'reminder_24h','hi','अपॉइंटमेंट की याद','कल आपकी अपॉइंटमेंट है। विवरण के लिए अस्पताल पोर्टल में साइन इन करें।'),
 (p_org,'reminder_1h','en','Appointment reminder','Your appointment is in about one hour. Sign in to the hospital portal for details.'),
 (p_org,'reminder_1h','hi','अपॉइंटमेंट की याद','लगभग एक घंटे में आपकी अपॉइंटमेंट है। विवरण के लिए अस्पताल पोर्टल में साइन इन करें।'),
 (p_org,'appointment_changed','en','Appointment changed','Your appointment details have changed. Sign in to the hospital portal to see the new time.'),
 (p_org,'appointment_changed','hi','अपॉइंटमेंट बदली गई','आपकी अपॉइंटमेंट का विवरण बदल गया है। नया समय देखने के लिए अस्पताल पोर्टल में साइन इन करें।'),
 (p_org,'appointment_cancelled','en','Appointment cancelled','Your appointment has been cancelled. Sign in to the hospital portal or contact reception.'),
 (p_org,'appointment_cancelled','hi','अपॉइंटमेंट रद्द','आपकी अपॉइंटमेंट रद्द कर दी गई है। अस्पताल पोर्टल में साइन इन करें या रिसेप्शन से संपर्क करें।'),
 (p_org,'payment_received','en','Payment received','A payment was received. Sign in to the hospital portal to view your receipt.'),
 (p_org,'payment_received','hi','भुगतान प्राप्त','एक भुगतान प्राप्त हुआ है। रसीद देखने के लिए अस्पताल पोर्टल में साइन इन करें।'),
 (p_org,'refund_initiated','en','Refund started','A refund has been started. It is an estimate, not a guarantee, of when it reaches you. Sign in to the portal for details.'),
 (p_org,'refund_initiated','hi','रिफंड शुरू','आपका रिफंड शुरू किया गया है। पहुँचने का समय केवल अनुमान है, गारंटी नहीं। विवरण के लिए पोर्टल में साइन इन करें।'),
 (p_org,'refund_processed','en','Refund completed','A refund was completed. Sign in to the hospital portal or contact reception for details.'),
 (p_org,'refund_processed','hi','रिफंड पूरा','एक रिफंड पूरा हो गया है। विवरण के लिए अस्पताल पोर्टल में साइन इन करें या रिसेप्शन से संपर्क करें।'),
 (p_org,'refund_failed','en','Refund needs attention','A refund could not be completed. The hospital is looking into it. Contact reception if you have questions.'),
 (p_org,'refund_failed','hi','रिफंड में समस्या','एक रिफंड पूरा नहीं हो सका। अस्पताल इसे देख रहा है। प्रश्न हों तो रिसेप्शन से संपर्क करें।'),
 (p_org,'record_available','en','Document available','A document is available in your patient portal. Sign in securely to view it.'),
 (p_org,'record_available','hi','दस्तावेज़ उपलब्ध','आपके पेशेंट पोर्टल में एक दस्तावेज़ उपलब्ध है। देखने के लिए सुरक्षित रूप से साइन इन करें।'),
 (p_org,'prescription_corrected','en','Prescription corrected','A prescription from your visit has been corrected. Sign in to the hospital portal to see the current one.'),
 (p_org,'prescription_corrected','hi','पर्चे में सुधार','आपकी विज़िट के एक पर्चे में सुधार किया गया है। वर्तमान पर्चा देखने के लिए अस्पताल पोर्टल में साइन इन करें।'),
 (p_org,'followup_reminder','en','Follow-up reminder','You have a follow-up due tomorrow. Sign in to the hospital portal or contact reception to book a time.'),
 (p_org,'followup_reminder','hi','फॉलो-अप की याद','कल आपका फॉलो-अप देय है। समय तय करने के लिए अस्पताल पोर्टल में साइन इन करें या रिसेप्शन से संपर्क करें।')
 ON CONFLICT(organization_id,template_key,language) DO NOTHING; $$;
DO $$
DECLARE o record;
BEGIN
 FOR o IN SELECT id FROM hms.organizations LOOP PERFORM hms_private.seed_templates(o.id); END LOOP;
END $$;

CREATE FUNCTION public.hms_v6_templates(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.seed_templates(p_org);
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('key',template_key,'language',language,'subject',subject,'body',body,'active',active,'updatedAt',updated_at) ORDER BY template_key,language),'[]'::jsonb) FROM hms.notification_templates WHERE organization_id=p_org);
END; $$;
CREATE FUNCTION public.hms_v6_template_save(p_org uuid,p_branch uuid,p_key text,p_language text,p_subject text,p_body text,p_active boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_active IS NULL OR p_body ~* '(diagnos|prescri[a-z]* for|mg\b|tablet|blood|report shows)' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.notification_templates SET subject=trim(p_subject),body=trim(p_body),active=p_active,updated_by=auth.uid(),updated_at=now() WHERE organization_id=p_org AND template_key=p_key AND language=p_language;
 IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'notification.template.save','branch',p_branch);
END; $$;
-- Service role: the text of one claimed job in the patient's own language, falling back to English. NULL = use the built-in text.
CREATE FUNCTION public.hms_v6_job_text(p_job uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT (SELECT jsonb_build_object('subject',t.subject,'body',t.body,'language',t.language) FROM hms.notification_templates t
  WHERE t.organization_id=n.organization_id AND t.template_key=n.template_key AND t.active AND t.language IN (pt.preferred_language,'en') ORDER BY (t.language=pt.preferred_language) DESC LIMIT 1)
 FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id JOIN hms.patients pt ON pt.id=a.patient_id WHERE n.id=p_job; $$;

CREATE FUNCTION public.hms_v6_notification_history(p_org uuid,p_branch uuid,p_state text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (
  SELECT n.id,n.channel,n.template_key AS template,n.state,n.attempts,n.last_error_code AS "lastError",n.created_at AS "createdAt",n.next_attempt_at AS "nextAttemptAt",a.reference
  FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id WHERE a.organization_id=p_org AND a.branch_id=p_branch AND (p_state IS NULL OR n.state=p_state) ORDER BY n.created_at DESC LIMIT 200) q);
END; $$;
CREATE FUNCTION public.hms_v6_notification_retry(p_org uuid,p_branch uuid,p_id uuid,p_confirm boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n hms.notification_jobs%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT n2.* INTO n FROM hms.notification_jobs n2 JOIN hms.appointments a ON a.id=n2.appointment_id WHERE n2.id=p_id AND a.organization_id=p_org AND a.branch_id=p_branch FOR UPDATE OF n2;
 IF NOT FOUND OR n.state NOT IN ('failed','dead_letter') OR n.last_error_code IN ('not_eligible','superseded') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 -- A send whose outcome is unknown may already have reached the patient: only an explicit confirmation requeues it.
 IF n.last_error_code='delivery_unknown' AND p_confirm IS NOT TRUE THEN RAISE EXCEPTION 'CONFIRMATION_REQUIRED'; END IF;
 UPDATE hms.notification_jobs SET state='queued',attempts=0,next_attempt_at=now(),last_error_code=NULL,lease_token=NULL WHERE id=n.id;
 PERFORM hms_private.v3_audit(p_org,p_branch,'notification.retry','branch',p_branch);
END; $$;
CREATE FUNCTION public.hms_v6_notification_summary(p_org uuid,p_branch uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>400 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 RETURN jsonb_build_object('byState',(SELECT coalesce(jsonb_object_agg(state,c),'{}'::jsonb) FROM (SELECT n.state,count(*) c FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id WHERE a.organization_id=p_org AND a.branch_id=p_branch AND n.created_at::date BETWEEN p_from AND p_to GROUP BY n.state) x),
  'byChannel',(SELECT coalesce(jsonb_object_agg(channel,c),'{}'::jsonb) FROM (SELECT n.channel,count(*) c FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id WHERE a.organization_id=p_org AND a.branch_id=p_branch AND n.created_at::date BETWEEN p_from AND p_to GROUP BY n.channel) x),
  'byTemplate',(SELECT coalesce(jsonb_object_agg(template_key,c),'{}'::jsonb) FROM (SELECT n.template_key,count(*) c FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id WHERE a.organization_id=p_org AND a.branch_id=p_branch AND n.created_at::date BETWEEN p_from AND p_to GROUP BY n.template_key) x));
END; $$;

-- Refund started / failed notices (completed is already sent by the earlier trigger).
CREATE FUNCTION hms_private.v6_notify_refund_progress() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE aid uuid;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 SELECT i.appointment_id INTO aid FROM hms.invoices i JOIN hms.payments p ON p.invoice_id=i.id WHERE p.id=NEW.payment_id;
 IF aid IS NULL THEN RETURN NEW; END IF;
 IF NEW.status='processing' AND OLD.status IN ('requested','approved') THEN PERFORM hms_private.v3_enqueue(aid,'refund_initiated','refund_init:'||NEW.id::text,now());
 ELSIF NEW.status='failed' THEN PERFORM hms_private.v3_enqueue(aid,'refund_failed','refund_fail:'||NEW.id::text||':'||NEW.attempts::text,now()); END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER hms_notify_refund_progress AFTER UPDATE OF status ON hms.refunds FOR EACH ROW EXECUTE FUNCTION hms_private.v6_notify_refund_progress();

-- Maintenance also queues next-day follow-up reminders (idempotent per prescription).
CREATE OR REPLACE FUNCTION public.hms_v3_maintenance(p_slug text,p_branch text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE org uuid; br uuid; tz text; r record;
BEGIN
 SELECT o.id,b.id,b.timezone INTO org,br,tz FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id WHERE o.slug=p_slug AND b.code=p_branch AND o.active AND b.active;
 IF br IS NULL THEN RAISE EXCEPTION 'CONFIGURATION_REQUIRED'; END IF;
 PERFORM hms_private.sweep_expired_holds(org);
 FOR r IN SELECT a.id AS aid,x.id AS rid FROM hms.prescriptions x JOIN hms.encounters e ON e.id=x.encounter_id JOIN hms.appointments a ON a.id=e.appointment_id
   WHERE a.organization_id=org AND a.branch_id=br AND x.status='signed' AND x.follow_up_on=(now() AT TIME ZONE tz)::date+1 LOOP
  PERFORM hms_private.v3_enqueue(r.aid,'followup_reminder','followup:'||r.rid::text,now());
 END LOOP;
 RETURN hms_private.generate_slots(org,br,(now() AT TIME ZONE tz)::date,31);
END;$$;

-- ================================================================================================ waiting-room display
ALTER TABLE hms.doctor_branches ADD COLUMN room_label text CHECK(room_label IS NULL OR length(room_label) BETWEEN 1 AND 30);
CREATE FUNCTION public.hms_v6_room_set(p_org uuid,p_branch uuid,p_doctor uuid,p_label text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.doctor_branches SET room_label=nullif(trim(coalesce(p_label,'')),'') WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
END; $$;
CREATE FUNCTION public.hms_v6_rooms(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'settings.manage') OR hms_private.staff_permission(p_org,p_branch,'appointments.read')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('doctorId',d.id,'name',d.display_name,'room',db.room_label) ORDER BY d.display_name),'[]'::jsonb)
  FROM hms.doctors d JOIN hms.doctor_branches db ON db.organization_id=d.organization_id AND db.doctor_id=d.id AND db.branch_id=p_branch AND db.active WHERE d.organization_id=p_org AND d.active);
END; $$;
-- Token numbers, the doctor (or room) and the queue state: nothing else. No names, MRNs, references, reasons or clinical data.
CREATE FUNCTION public.hms_v6_waiting_display(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text; day date;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org; IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 day:=(now() AT TIME ZONE tz)::date;
 RETURN jsonb_build_object('updatedAt',now(),'doctors',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.doctor),'[]'::jsonb) FROM (
  SELECT d.display_name AS doctor,db.room_label AS room,
   (SELECT coalesce(jsonb_agg(jsonb_build_object('token','OPD-'||lpad(e.token::text,3,'0'),'state',(CASE WHEN e.state='called' THEN 'called' ELSE 'in_consultation' END)) ORDER BY e.token),'[]'::jsonb) FROM hms.queue_entries e WHERE e.organization_id=p_org AND e.branch_id=p_branch AND e.doctor_id=d.id AND e.service_date=day AND e.state IN ('called','in_consultation')) AS "nowServing",
   (SELECT coalesce(jsonb_agg('OPD-'||lpad(w.token::text,3,'0') ORDER BY w.priority DESC,w.sort_at,w.token),'[]'::jsonb) FROM (SELECT e.token,e.priority,e.sort_at FROM hms.queue_entries e WHERE e.organization_id=p_org AND e.branch_id=p_branch AND e.doctor_id=d.id AND e.service_date=day AND e.state IN ('waiting','requeued') ORDER BY e.priority DESC,e.sort_at,e.token LIMIT 6) w) AS next,
   (SELECT count(*) FROM hms.queue_entries e WHERE e.organization_id=p_org AND e.branch_id=p_branch AND e.doctor_id=d.id AND e.service_date=day AND e.state IN ('waiting','requeued')) AS waiting
  FROM hms.doctors d JOIN hms.doctor_branches db ON db.organization_id=d.organization_id AND db.doctor_id=d.id AND db.branch_id=p_branch AND db.active WHERE d.organization_id=p_org AND d.active
   AND EXISTS(SELECT 1 FROM hms.queue_entries e WHERE e.doctor_id=d.id AND e.branch_id=p_branch AND e.service_date=day)) x));
END; $$;

-- ================================================================================================ reports
CREATE FUNCTION hms_private.report_range(p_org uuid,p_branch uuid,p_from date,p_to date) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text;
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>400 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org;
 IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN tz;
END; $$;

CREATE FUNCTION public.hms_v6_report_opd(p_org uuid,p_branch uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 tz:=hms_private.report_range(p_org,p_branch,p_from,p_to);
 RETURN (
  WITH v AS (SELECT a.id,a.status,a.source,a.patient_id,a.doctor_id,a.followup_free,(s.starts_at AT TIME ZONE tz)::date AS day FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id
    WHERE a.organization_id=p_org AND a.branch_id=p_branch AND (s.starts_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to AND a.status NOT IN ('held','expired','rescheduled')),
  q AS (SELECT e.doctor_id,e.state,extract(epoch FROM (coalesce(e.called_at,e.started_at)-e.entered_at))/60 AS wait_min,extract(epoch FROM (e.completed_at-e.started_at))/60 AS consult_min FROM hms.queue_entries e
    WHERE e.organization_id=p_org AND e.branch_id=p_branch AND e.service_date BETWEEN p_from AND p_to),
  firsts AS (SELECT DISTINCT v.patient_id FROM v WHERE NOT EXISTS(SELECT 1 FROM hms.appointments a2 JOIN hms.appointment_slots s2 ON s2.id=a2.slot_id WHERE a2.patient_id=v.patient_id AND a2.organization_id=p_org AND a2.status IN ('confirmed','checked_in','in_consultation','completed') AND (s2.starts_at AT TIME ZONE tz)::date<p_from))
  SELECT jsonb_build_object('from',p_from,'to',p_to,
   'totals',jsonb_build_object('appointments',(SELECT count(*) FROM v),'completed',(SELECT count(*) FROM v WHERE status='completed'),'cancelled',(SELECT count(*) FROM v WHERE status='cancelled'),'noShow',(SELECT count(*) FROM v WHERE status='no_show'),
     'online',(SELECT count(*) FROM v WHERE source='online'),'walkIn',(SELECT count(*) FROM v WHERE source='walk_in'),'reception',(SELECT count(*) FROM v WHERE source='staff'),'followUp',(SELECT count(*) FROM v WHERE source='follow_up'),'freeFollowUp',(SELECT count(*) FROM v WHERE followup_free)),
   'patients',jsonb_build_object('new',(SELECT count(*) FROM firsts),'returning',(SELECT count(DISTINCT patient_id) FROM v)-(SELECT count(*) FROM firsts)),
   'queue',jsonb_build_object('avgWaitMinutes',(SELECT round(avg(wait_min)::numeric,1) FROM q WHERE wait_min IS NOT NULL),'avgConsultMinutes',(SELECT round(avg(consult_min)::numeric,1) FROM q WHERE consult_min IS NOT NULL)),
   'doctors',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.doctor),'[]'::jsonb) FROM (SELECT d.display_name AS doctor,count(*) AS total,count(*) FILTER (WHERE v.status='completed') AS completed,count(*) FILTER (WHERE v.status='no_show') AS "noShow",count(*) FILTER (WHERE v.status='cancelled') AS cancelled,
     (SELECT round(avg(q.wait_min)::numeric,1) FROM q WHERE q.doctor_id=d.id AND q.wait_min IS NOT NULL) AS "avgWaitMinutes",(SELECT round(avg(q.consult_min)::numeric,1) FROM q WHERE q.doctor_id=d.id AND q.consult_min IS NOT NULL) AS "avgConsultMinutes"
     FROM v JOIN hms.doctors d ON d.id=v.doctor_id GROUP BY d.id,d.display_name) x),
   'daily',(SELECT coalesce(jsonb_agg(jsonb_build_object('date',day,'appointments',c) ORDER BY day),'[]'::jsonb) FROM (SELECT day,count(*) c FROM v GROUP BY day) z)));
END; $$;

CREATE FUNCTION public.hms_v6_report_finance(p_org uuid,p_branch uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'billing.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 tz:=hms_private.report_range(p_org,p_branch,p_from,p_to);
 RETURN (
  WITH pay AS (SELECT p.method,p.amount_paise,a.doctor_id FROM hms.payments p JOIN hms.invoices i ON i.id=p.invoice_id JOIN hms.appointments a ON a.id=i.appointment_id
    WHERE i.organization_id=p_org AND i.branch_id=p_branch AND p.applied AND p.method<>'transfer' AND p.status IN ('captured','partially_refunded','refunded') AND (p.captured_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to),
  rf AS (SELECT r.amount_paise FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND r.status='processed' AND (coalesce(r.completed_at,r.created_at) AT TIME ZONE tz)::date BETWEEN p_from AND p_to),
  disc AS (SELECT x.amount_paise FROM hms.invoice_adjustments x WHERE x.organization_id=p_org AND x.branch_id=p_branch AND x.kind='discount' AND (x.created_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to)
  SELECT jsonb_build_object('from',p_from,'to',p_to,
   'grossPaise',(SELECT coalesce(sum(amount_paise),0) FROM pay),'discountsPaise',(SELECT coalesce(sum(amount_paise),0) FROM disc),'refundsPaise',(SELECT coalesce(sum(amount_paise),0) FROM rf),
   'netPaise',(SELECT coalesce(sum(amount_paise),0) FROM pay)-(SELECT coalesce(sum(amount_paise),0) FROM rf),
   'byMethod',(SELECT coalesce(jsonb_agg(jsonb_build_object('method',method,'amountPaise',s,'count',c) ORDER BY method),'[]'::jsonb) FROM (SELECT method,sum(amount_paise) s,count(*) c FROM pay GROUP BY method) m),
   'byDoctor',(SELECT coalesce(jsonb_agg(jsonb_build_object('doctor',d.display_name,'amountPaise',s,'count',c) ORDER BY d.display_name),'[]'::jsonb) FROM (SELECT doctor_id,sum(amount_paise) s,count(*) c FROM pay GROUP BY doctor_id) m JOIN hms.doctors d ON d.id=m.doctor_id),
   'outstanding',(SELECT jsonb_build_object('count',count(*),'paise',coalesce(sum(b),0)) FROM (SELECT (hms_private.invoice_money(i.id)->>'balancePaise')::bigint b FROM hms.invoices i JOIN hms.appointments a ON a.id=i.appointment_id
       WHERE i.organization_id=p_org AND i.branch_id=p_branch AND i.status='issued' AND a.status IN ('confirmed','checked_in','in_consultation','completed')) o WHERE b>0),
   'closings',(SELECT coalesce(jsonb_agg(jsonb_build_object('date',business_date,'expectedPaise',expected_paise,'countedPaise',counted_paise,'differencePaise',difference_paise,'explanation',explanation) ORDER BY business_date),'[]'::jsonb) FROM hms.cash_closings WHERE organization_id=p_org AND branch_id=p_branch AND business_date BETWEEN p_from AND p_to),
   'issues',jsonb_build_object('open',(SELECT count(*) FROM hms.reconciliation_issues WHERE organization_id=p_org AND branch_id=p_branch AND status IN ('open','refund_requested')),
     'raised',(SELECT count(*) FROM hms.reconciliation_issues WHERE organization_id=p_org AND branch_id=p_branch AND (created_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to),
     'resolved',(SELECT count(*) FROM hms.reconciliation_issues WHERE organization_id=p_org AND branch_id=p_branch AND status IN ('resolved','dismissed') AND (resolved_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to)),
   'registers',jsonb_build_object('invoices',(SELECT count(*) FROM hms.invoices WHERE organization_id=p_org AND branch_id=p_branch AND (issued_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to),
     'receipts',(SELECT count(*) FROM hms.receipts WHERE organization_id=p_org AND branch_id=p_branch AND (issued_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to),
     'creditNotes',(SELECT count(*) FROM hms.credit_notes WHERE organization_id=p_org AND branch_id=p_branch AND (issued_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to))));
END; $$;

-- Administrative figures only: counts and staff display names; no patient names, no clinical or financial detail.
CREATE FUNCTION public.hms_v6_report_admin(p_org uuid,p_branch uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'audit.read') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 tz:=hms_private.report_range(p_org,p_branch,p_from,p_to);
 RETURN jsonb_build_object('from',p_from,'to',p_to,
  'staffActivity',(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.actions DESC),'[]'::jsonb) FROM (
    SELECT coalesce(pr.display_name,'System') AS staff,count(*) AS actions,count(*) FILTER (WHERE l.result='denied') AS denied FROM hms.audit_logs l LEFT JOIN hms.profiles pr ON pr.user_id=l.actor_user_id
    WHERE l.organization_id=p_org AND l.branch_id=p_branch AND (l.occurred_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to GROUP BY pr.display_name ORDER BY count(*) DESC LIMIT 30) x),
  'notifications',(SELECT coalesce(jsonb_object_agg(state,c),'{}'::jsonb) FROM (SELECT n.state,count(*) c FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id WHERE a.organization_id=p_org AND a.branch_id=p_branch AND (n.created_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to GROUP BY n.state) s),
  'pending',jsonb_build_object(
    'refunds',(SELECT count(*) FROM hms.refunds r JOIN hms.payments p ON p.id=r.payment_id JOIN hms.invoices i ON i.id=p.invoice_id WHERE i.organization_id=p_org AND i.branch_id=p_branch AND r.status IN ('requested','approved','processing','failed')),
    'reversals',(SELECT count(*) FROM hms.payment_reversals WHERE organization_id=p_org AND branch_id=p_branch AND status='requested'),
    'transfers',(SELECT count(*) FROM hms.paid_transfers WHERE organization_id=p_org AND branch_id=p_branch AND status='requested'),
    'reconciliation',(SELECT count(*) FROM hms.reconciliation_issues WHERE organization_id=p_org AND branch_id=p_branch AND status IN ('open','refund_requested')),
    'privacyRequests',(SELECT count(*) FROM hms.privacy_requests r WHERE r.organization_id=p_org AND r.status IN ('received','in_review')),
    'privacyOverdue',(SELECT count(*) FROM hms.privacy_requests r WHERE r.organization_id=p_org AND r.status IN ('received','in_review') AND r.due_at<now()),
    'duplicateReviews',(SELECT count(*) FROM hms.patient_duplicate_reviews WHERE organization_id=p_org AND branch_id=p_branch AND status='open'),
    'correctionNotices',(SELECT count(*) FROM hms.patient_notices WHERE organization_id=p_org AND acknowledged_at IS NULL AND created_at<now()-interval '24 hours'),
    'documentsToVerify',(SELECT count(*) FROM hms.patient_documents WHERE organization_id=p_org AND branch_id=p_branch AND lifecycle='pending_verification')),
  'security',(SELECT coalesce(jsonb_object_agg(result,c),'{}'::jsonb) FROM (SELECT l.result,count(*) c FROM hms.audit_logs l WHERE l.organization_id=p_org AND l.branch_id=p_branch AND (l.occurred_at AT TIME ZONE tz)::date BETWEEN p_from AND p_to GROUP BY l.result) z));
END; $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_v6_templates(uuid,uuid),public.hms_v6_template_save(uuid,uuid,text,text,text,text,boolean),public.hms_v6_job_text(uuid),public.hms_v6_notification_history(uuid,uuid,text),
 public.hms_v6_notification_retry(uuid,uuid,uuid,boolean),public.hms_v6_notification_summary(uuid,uuid,date,date),public.hms_v6_room_set(uuid,uuid,uuid,text),public.hms_v6_rooms(uuid,uuid),public.hms_v6_waiting_display(uuid,uuid),
 public.hms_v6_report_opd(uuid,uuid,date,date),public.hms_v6_report_finance(uuid,uuid,date,date),public.hms_v6_report_admin(uuid,uuid,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_templates(uuid,uuid),public.hms_v6_template_save(uuid,uuid,text,text,text,text,boolean),public.hms_v6_notification_history(uuid,uuid,text),
 public.hms_v6_notification_retry(uuid,uuid,uuid,boolean),public.hms_v6_notification_summary(uuid,uuid,date,date),public.hms_v6_room_set(uuid,uuid,uuid,text),public.hms_v6_rooms(uuid,uuid),public.hms_v6_waiting_display(uuid,uuid),
 public.hms_v6_report_opd(uuid,uuid,date,date),public.hms_v6_report_finance(uuid,uuid,date,date),public.hms_v6_report_admin(uuid,uuid,date,date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v6_job_text(uuid) TO service_role;
COMMIT;
