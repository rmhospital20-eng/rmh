BEGIN;
ALTER TABLE hms.content_entries ADD COLUMN media_slot text, ADD COLUMN media_path text, ADD COLUMN media_alt text,
 ADD COLUMN media_source text, ADD COLUMN media_licence text;
ALTER TABLE hms.content_entries ADD CONSTRAINT approved_media_metadata CHECK(media_path IS NULL OR
 (media_path ~ '^/media/approved/[a-z0-9][a-z0-9/_\.-]+\.(webp|avif|jpg|jpeg|png)$' AND position('..' in media_path)=0 AND coalesce(length(media_slot),0) BETWEEN 3 AND 100 AND coalesce(length(media_alt),0) BETWEEN 5 AND 300 AND coalesce(length(media_source),0) BETWEEN 3 AND 1000 AND coalesce(length(media_licence),0) BETWEEN 3 AND 1000));
CREATE UNIQUE INDEX public_media_unique_placement ON hms.content_entries(organization_id,media_path) WHERE media_path IS NOT NULL;
CREATE OR REPLACE FUNCTION public.hms_product_content_meta(p_org uuid,p_branch uuid,p_id uuid,p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'cms.manage') OR pg_column_size(p_data)>60000 THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.content_entries SET title_hi=left(p_data->>'titleHi',160),summary_hi=left(p_data->>'summaryHi',400),body_hi=left(p_data->>'bodyHi',20000),category=left(p_data->>'category',80),author_label=left(p_data->>'author',120),reviewer_label=left(p_data->>'reviewer',120),last_reviewed=nullif(p_data->>'lastReviewed','')::date,
  media_slot=nullif(left(p_data->>'mediaSlot',100),''),media_path=nullif(left(p_data->>'mediaPath',300),''),media_alt=nullif(left(p_data->>'mediaAlt',300),''),media_source=nullif(left(p_data->>'mediaSource',1000),''),media_licence=nullif(left(p_data->>'mediaLicence',1000),''),last_edited_by=auth.uid(),updated_at=now() WHERE id=p_id AND organization_id=p_org AND status='draft';
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTENT_LOCKED'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'content.metadata.save','content',p_id);
END; $$;
CREATE OR REPLACE FUNCTION public.hms_public_content(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'slug',c.slug,'title',c.title,'summary',c.summary,'body',c.body,'titleHi',c.title_hi,'summaryHi',c.summary_hi,'bodyHi',c.body_hi,'category',c.category,'author',c.author_label,'reviewer',c.reviewer_label,'lastReviewed',c.last_reviewed,'publishedAt',c.published_at,'seoTitle',c.seo_title,'seoDescription',c.seo_description,'updatedAt',c.updated_at,'mediaSlot',c.media_slot,'mediaPath',c.media_path,'mediaAlt',c.media_alt) ORDER BY c.kind,c.title),'[]')
 FROM hms.content_entries c JOIN hms.organizations o ON o.id=c.organization_id AND o.active WHERE o.slug=p_slug AND c.status='published' AND c.published_at IS NOT NULL AND c.reviewed_at IS NOT NULL AND (c.kind<>'article' OR (nullif(c.author_label,'') IS NOT NULL AND nullif(c.reviewer_label,'') IS NOT NULL AND c.last_reviewed IS NOT NULL));
$$;
CREATE FUNCTION public.hms_product_structure(p_org uuid,p_branch uuid,p_action text,p_kind text DEFAULT NULL,p_id uuid DEFAULT NULL,p_name text DEFAULT NULL,p_code text DEFAULT NULL,p_timezone text DEFAULT 'Asia/Kolkata',p_active boolean DEFAULT true) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_action='save' THEN
  IF length(trim(coalesce(p_name,''))) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  IF p_kind='department' THEN
   IF p_id IS NULL THEN INSERT INTO hms.departments(organization_id,name,active) VALUES(p_org,trim(p_name),p_active);
   ELSE UPDATE hms.departments SET name=trim(p_name),active=p_active WHERE id=p_id AND organization_id=p_org;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;END IF;
  ELSIF p_kind='branch' THEN
   IF p_code !~ '^[A-Z0-9-]{2,20}$' OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=p_timezone) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
   IF p_id IS NULL THEN INSERT INTO hms.branches(organization_id,code,name,timezone,active) VALUES(p_org,p_code,trim(p_name),p_timezone,p_active);
   ELSE
    IF p_id<>p_branch AND NOT hms_private.staff_permission(p_org,p_id,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    IF p_id=p_branch AND NOT p_active THEN RAISE EXCEPTION 'CURRENT_BRANCH_REQUIRED'; END IF;
    IF EXISTS(SELECT 1 FROM hms.branches WHERE id=p_id AND timezone<>p_timezone) AND EXISTS(SELECT 1 FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id WHERE a.branch_id=p_id AND a.status IN ('held','confirmed','checked_in','in_consultation') AND s.starts_at>now()) THEN RAISE EXCEPTION 'SCHEDULE_REVIEW_REQUIRED'; END IF;
    UPDATE hms.branches SET code=p_code,name=trim(p_name),timezone=p_timezone,active=p_active WHERE id=p_id AND organization_id=p_org;IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
   END IF;
  ELSE RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  PERFORM hms_private.v3_audit(p_org,p_branch,'hospital.structure.save','branch',p_branch);
 ELSIF p_action<>'read' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 RETURN jsonb_build_object('departments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'active',active) ORDER BY name),'[]') FROM hms.departments WHERE organization_id=p_org),
  'branches',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'code',code,'timezone',timezone,'active',active) ORDER BY name),'[]') FROM hms.branches WHERE organization_id=p_org));
END; $$;
REVOKE ALL ON FUNCTION public.hms_product_structure(uuid,uuid,text,text,uuid,text,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hms_product_structure(uuid,uuid,text,text,uuid,text,text,text,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.hms_content_list(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT(hms_private.staff_permission(p_org,p_branch,'cms.manage') OR hms_private.staff_permission(p_org,p_branch,'cms.review') OR hms_private.staff_permission(p_org,p_branch,'cms.publish')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT id,kind,slug,title,summary,body,status,seo_title,seo_description,updated_at,
  title_hi AS "titleHi",summary_hi AS "summaryHi",body_hi AS "bodyHi",category,author_label AS author,reviewer_label AS reviewer,last_reviewed AS "lastReviewed",
  media_slot AS "mediaSlot",media_path AS "mediaPath",media_alt AS "mediaAlt",media_source AS "mediaSource",media_licence AS "mediaLicence"
  FROM hms.content_entries WHERE organization_id=p_org ORDER BY updated_at DESC LIMIT 200) q);
END; $$;
CREATE FUNCTION hms_private.booking_privacy_ack() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO hms.consent_records(organization_id,patient_id,purpose,notice_version,status,recorded_by)
 SELECT a.organization_id,a.patient_id,'privacy_notice',p.version,'granted',NEW.user_id FROM hms.appointments a JOIN hms.policy_versions p ON p.id=NEW.privacy_policy WHERE a.id=NEW.appointment_id;
 RETURN NEW;
END; $$;
CREATE TRIGGER booking_privacy_ack AFTER INSERT ON hms.booking_acknowledgements FOR EACH ROW EXECUTE FUNCTION hms_private.booking_privacy_ack();
REVOKE ALL ON FUNCTION hms_private.booking_privacy_ack() FROM PUBLIC,anon,authenticated;
COMMIT;
