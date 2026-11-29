BEGIN;
CREATE TABLE hms.patient_notification_reads (
 user_id uuid NOT NULL REFERENCES auth.users(id), job_id uuid NOT NULL REFERENCES hms.notification_jobs(id), read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,job_id)
);
ALTER TABLE hms.patient_notification_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.patient_notification_reads FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.hms_product_patient_notifications(p_slug text,p_before timestamptz DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC),'[]') FROM (
  SELECT n.id,n.template_key AS template,n.channel,n.state,n.created_at AS "createdAt",r.read_at AS "readAt"
  FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id JOIN hms.organizations o ON o.id=a.organization_id AND o.slug=p_slug AND o.active
  JOIN hms.patient_owners po ON po.organization_id=a.organization_id AND po.patient_id=a.patient_id AND po.user_id=auth.uid()
  LEFT JOIN hms.patient_notification_reads r ON r.job_id=n.id AND r.user_id=auth.uid()
  WHERE p_before IS NULL OR n.created_at<p_before ORDER BY n.created_at DESC,n.id LIMIT 50) x);
END; $$;
CREATE FUNCTION public.hms_product_notification_read(p_slug text,p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM hms.notification_jobs n JOIN hms.appointments a ON a.id=n.appointment_id JOIN hms.organizations o ON o.id=a.organization_id AND o.slug=p_slug AND o.active JOIN hms.patient_owners po ON po.organization_id=a.organization_id AND po.patient_id=a.patient_id AND po.user_id=auth.uid() WHERE n.id=p_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.patient_notification_reads(user_id,job_id) VALUES(auth.uid(),p_id) ON CONFLICT DO NOTHING;
END; $$;
REVOKE ALL ON FUNCTION public.hms_product_patient_notifications(text,timestamptz),public.hms_product_notification_read(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_product_patient_notifications(text,timestamptz),public.hms_product_notification_read(text,uuid) TO authenticated;
COMMIT;
