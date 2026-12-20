-- Separation of duties for website publishing becomes a per-hospital security-policy setting.
--
-- Until now the database refused to let the same person author, review and publish the same website content,
-- media asset, hospital settings or policy version (three different people were required). With
-- hms.security_policy.separate_duties = false, ONE person may do more than one of those steps.
--
-- Default is true (unchanged behaviour). Each step still needs its own permission: authoring cms.manage,
-- review cms.review, publishing cms.publish. Only the "different person" condition is relaxed. The setting is not
-- reachable from the browser or the portal API (only the database owner can change it) and every change is audited.
-- A review reference, the validation rules and the version checks are unchanged.

ALTER TABLE hms.security_policy ADD COLUMN separate_duties boolean NOT NULL DEFAULT true;

-- Fails closed: no policy row means different people are required.
CREATE FUNCTION hms_private.separate_duties(p_org uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT separate_duties FROM hms.security_policy WHERE organization_id=p_org),true); $$;

CREATE FUNCTION hms_private.log_separation_policy_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.separate_duties IS DISTINCT FROM OLD.separate_duties THEN
  PERFORM hms_private.sec_event('policy.separate_duties_changed',auth.uid(),NULL,NEW.organization_id,NULL,'success',NULL,
   jsonb_build_object('separate_duties',NEW.separate_duties));
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER security_policy_separation_audit AFTER INSERT OR UPDATE OF separate_duties ON hms.security_policy
 FOR EACH ROW EXECUTE FUNCTION hms_private.log_separation_policy_change();

-- hms_website_content_transition (from 202612020040_website_content_revisions.sql); only the "different person" conditions are made conditional.
CREATE OR REPLACE FUNCTION public.hms_website_content_transition(p_org uuid,p_branch uuid,p_id uuid,p_version integer,p_action text,p_review jsonb DEFAULT '{}') RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c hms.content_entries%ROWTYPE; r hms.website_content_revisions%ROWTYPE; d jsonb; e text[]; b text; k text; aid uuid; media boolean;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO c FROM hms.content_entries WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 SELECT * INTO r FROM hms.website_content_revisions WHERE content_id=p_id ORDER BY revision DESC LIMIT 1 FOR UPDATE;
 IF r.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 d:=r.document; media:=d ? 'media';
 IF p_action IN ('submit','approve','publish') THEN
  e:=hms_private.website_errors(p_org,p_branch,d,true);
  IF cardinality(e)>0 THEN RAISE EXCEPTION 'WEBSITE_VALIDATION: %',array_to_string(e,' '); END IF;
 END IF;
 IF p_action='submit' AND r.status='draft' AND hms_private.website_permission(p_org,p_branch,'cms.manage') THEN
  UPDATE hms.website_content_revisions SET status='medical_review',version=version+1,updated_at=now() WHERE id=r.id;
 ELSIF p_action='return' AND r.status IN ('medical_review','approved') AND hms_private.website_permission(p_org,p_branch,'cms.review') THEN
  UPDATE hms.website_content_revisions SET status='draft',version=version+1,reviewed_by=NULL,reviewed_at=NULL,review_checks=NULL,review_reference=NULL,updated_at=now() WHERE id=r.id;
 ELSIF p_action='approve' AND r.status='medical_review' AND hms_private.website_permission(p_org,p_branch,'cms.review') AND (NOT hms_private.separate_duties(p_org) OR (auth.uid() IS DISTINCT FROM r.created_by AND auth.uid() IS DISTINCT FROM r.edited_by)) THEN
  IF NOT hms_private.website_keys(p_review,ARRAY['reference','editorial','translation','permissions','privacy','consent','institutional','availability','embedding','resolveProvisional']) OR length(trim(coalesce(p_review->>'reference',''))) NOT BETWEEN 5 AND 300 OR p_review->>'editorial' IS DISTINCT FROM 'true' OR (nullif(d->>'bodyHi','') IS NOT NULL AND p_review->>'translation' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'REVIEW_REFERENCE_REQUIRED'; END IF;
  IF media THEN
   FOREACH k IN ARRAY ARRAY['permissions','privacy','consent','institutional'] LOOP IF p_review->>k IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MEDIA_REVIEW_REQUIRED'; END IF; END LOOP;
   IF d#>>'{media,provisional}'='true' AND p_review->>'resolveProvisional' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROVISIONAL_REVIEW_REQUIRED'; END IF;
   IF jsonb_array_length(coalesce(d#>'{media,videos}','[]'))>0 AND (p_review->>'availability' IS DISTINCT FROM 'true' OR p_review->>'embedding' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'VIDEO_REVIEW_REQUIRED'; END IF;
  END IF;
  UPDATE hms.website_content_revisions SET status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_reference=p_review->>'reference',review_checks=p_review,version=version+1,updated_at=now() WHERE id=r.id;
 ELSIF p_action='publish' AND r.status='approved' AND hms_private.website_permission(p_org,p_branch,'cms.publish') AND (NOT hms_private.separate_duties(p_org) OR (auth.uid() IS DISTINCT FROM r.created_by AND auth.uid() IS DISTINCT FROM r.edited_by AND auth.uid() IS DISTINCT FROM r.reviewed_by)) AND r.reviewed_at IS NOT NULL THEN
  b:=CASE WHEN media THEN hms_private.website_media_body(p_org,d)::text ELSE d->>'body' END;
  UPDATE hms.website_content_revisions SET status='archived' WHERE content_id=p_id AND status='published';
  UPDATE hms.website_content_revisions SET status='published',published_by=auth.uid(),published_at=now(),updated_at=now(),version=version+1 WHERE id=r.id;
  UPDATE hms.content_entries SET kind=d->>'kind',slug=d->>'slug',title=d->>'title',title_hi=d->>'titleHi',summary=d->>'summary',summary_hi=d->>'summaryHi',body=b,body_hi=CASE WHEN media THEN NULL ELSE nullif(d->>'bodyHi','') END,category=CASE WHEN d->>'kind'='service' AND nullif(d->>'departmentId','') IS NOT NULL THEN d->>'departmentId' ELSE nullif(d->>'category','') END,
   author_label=nullif(d->>'author',''),reviewer_label=(SELECT display_name FROM hms.profiles WHERE user_id=r.reviewed_by),last_reviewed=r.reviewed_at::date,
   seo_title=nullif(d->>'seoTitle',''),seo_description=nullif(d->>'seoDescription',''),
   media_asset_id=nullif(d->>'assetId','')::uuid,media_slot=CASE WHEN nullif(d->>'assetId','') IS NOT NULL THEN d->>'mediaSlot' WHEN media_asset_id IS NOT NULL THEN NULL ELSE media_slot END,
   media_path=CASE WHEN nullif(d->>'assetId','') IS NOT NULL THEN '/media/approved/'||(d->>'assetId')||'.webp' WHEN media_asset_id IS NOT NULL THEN NULL ELSE media_path END,
   media_alt=CASE WHEN nullif(d->>'assetId','') IS NOT NULL THEN (SELECT alt FROM hms.website_assets WHERE id::text=d->>'assetId' AND organization_id=p_org) WHEN media_asset_id IS NOT NULL THEN NULL ELSE media_alt END,
   media_source=CASE WHEN nullif(d->>'assetId','') IS NOT NULL THEN 'Approved website media library' ELSE media_source END,
   media_licence=CASE WHEN nullif(d->>'assetId','') IS NOT NULL THEN 'Independent reviewed asset release' ELSE media_licence END,
   status='published',reviewed_by=r.reviewed_by,reviewed_at=r.reviewed_at,published_at=now(),last_edited_by=r.edited_by,updated_at=now(),
   website_meta=d-ARRAY['kind','slug','title','titleHi','summary','summaryHi','body','bodyHi','category','author','seoTitle','seoDescription','assetId','mediaSlot','media']
   WHERE id=p_id;
  FOR aid IN SELECT hms_private.website_asset_ids(d) LOOP INSERT INTO hms.website_asset_usage VALUES(p_org,aid,p_id,r.id); END LOOP;
 ELSIF p_action IN ('unpublish','archive') AND hms_private.website_permission(p_org,p_branch,'cms.publish') THEN
  UPDATE hms.content_entries SET status='archived',updated_at=now() WHERE id=p_id;
  UPDATE hms.website_content_revisions SET status='archived',version=version+1,updated_at=now() WHERE content_id=p_id AND status='published';
  IF r.status<>'published' THEN UPDATE hms.website_content_revisions SET status=CASE WHEN p_action='archive' THEN 'archived' ELSE status END,version=version+1,updated_at=now() WHERE id=r.id; END IF;
 ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.content.'||p_action||'.r'||r.revision||'.v'||p_version||'-'||(p_version+1),'content',p_id);
END; $$;

-- hms_website_asset_transition (from 202612020041_website_assets_and_publication.sql); only the "different person" conditions are made conditional.
CREATE OR REPLACE FUNCTION public.hms_website_asset_transition(p_org uuid,p_branch uuid,p_id uuid,p_version integer,p_action text,p_review jsonb DEFAULT '{}') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.website_assets%ROWTYPE; k text; cid uuid;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO a FROM hms.website_assets WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF a.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF p_action='review' AND a.status='pending' AND hms_private.website_permission(p_org,p_branch,'cms.review') AND (NOT hms_private.separate_duties(p_org) OR auth.uid() NOT IN (a.created_by,a.edited_by)) THEN
  IF NOT hms_private.website_keys(p_review,ARRAY['reference','permissions','privacy','consent','institutional']) OR length(trim(coalesce(p_review->>'reference',''))) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'REVIEW_REFERENCE_REQUIRED'; END IF;
  FOREACH k IN ARRAY ARRAY['permissions','privacy','consent','institutional'] LOOP IF p_review->>k IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MEDIA_REVIEW_REQUIRED'; END IF; END LOOP;
  UPDATE hms.website_assets SET status='reviewed',reviewed_by=auth.uid(),review_reference=p_review->>'reference',review_checks=p_review,version=version+1,updated_at=now() WHERE id=p_id;
 ELSIF p_action='release' AND a.status='reviewed' AND hms_private.website_permission(p_org,p_branch,'cms.publish') AND (NOT hms_private.separate_duties(p_org) OR auth.uid() NOT IN (a.created_by,a.edited_by,a.reviewed_by)) THEN
  UPDATE hms.website_assets SET status='approved',released_by=auth.uid(),version=version+1,updated_at=now() WHERE id=p_id;
 ELSIF p_action IN ('archive','revoke') AND hms_private.website_permission(p_org,p_branch,'cms.publish') THEN
  IF p_action='archive' AND EXISTS(SELECT 1 FROM hms.website_asset_usage u JOIN hms.content_entries c ON c.id=u.content_id AND c.status='published' JOIN hms.website_content_revisions r ON r.id=u.revision_id AND r.status='published' WHERE u.asset_id=p_id) THEN RAISE EXCEPTION 'ASSET_IN_USE'; END IF;
  IF p_action='revoke' THEN
   FOR cid IN SELECT DISTINCT u.content_id FROM hms.website_asset_usage u JOIN hms.content_entries c ON c.id=u.content_id AND c.status='published' JOIN hms.website_content_revisions r ON r.id=u.revision_id AND r.status='published' WHERE u.asset_id=p_id LOOP
    UPDATE hms.content_entries SET status='archived',updated_at=now() WHERE id=cid AND organization_id=p_org;
    UPDATE hms.website_content_revisions SET status='archived',version=version+1,updated_at=now() WHERE content_id=cid AND status='published';
    PERFORM hms_private.v3_audit(p_org,p_branch,'website.content.asset_revoked','content',cid);
   END LOOP;
  END IF;
  UPDATE hms.website_assets SET status=CASE WHEN p_action='revoke' THEN 'revoked' ELSE 'archived' END,version=version+1,updated_at=now() WHERE id=p_id;
 ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.asset.'||p_action,'website_asset',p_id);
END; $$;

-- hms_product_settings (from 202612020041_website_assets_and_publication.sql); only the "different person" conditions are made conditional.
CREATE OR REPLACE FUNCTION public.hms_product_settings(p_org uuid,p_branch uuid,p_action text,p_data jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w hms.website_settings%ROWTYPE; d jsonb; k text; allowed text[]:=ARRAY['name','shortName','hindiName','legalOperator','address','landmark','city','district','state','pinCode','country','phone','appointmentPhone','email','hours','whatsapp','description','privacyEmail','grievanceContact','processorSummary','retentionSummary','arrivalInstructions','searchVerification','mapQuery','facebookUrl','youtubeUrl','instagramUrl'];
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'settings.manage') OR hms_private.staff_permission(p_org,p_branch,'cms.review') OR hms_private.staff_permission(p_org,p_branch,'cms.publish')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO w FROM hms.website_settings WHERE organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF p_action='read' THEN RETURN coalesce(to_jsonb(w),'{}'); END IF;
 IF p_action<>'save' AND w.organization_id IS NOT NULL AND nullif(p_data->>'_expectedUpdatedAt','')::timestamptz IS DISTINCT FROM w.updated_at THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF p_action='save' THEN
  IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') OR NOT hms_private.website_keys(p_data,allowed||ARRAY['_expectedUpdatedAt']) OR pg_column_size(p_data)>30000 THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF w.organization_id IS NOT NULL AND nullif(p_data->>'_expectedUpdatedAt','')::timestamptz IS DISTINCT FROM w.updated_at THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  d:='{}'; FOREACH k IN ARRAY allowed LOOP
   IF p_data ? k AND (jsonb_typeof(p_data->k)<>'string' OR length(p_data->>k)>1500) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
   d:=d||jsonb_build_object(k,trim(coalesce(p_data->>k,'')));
  END LOOP;
  INSERT INTO hms.website_settings(organization_id,branch_id,draft,edited_by) VALUES(p_org,p_branch,d,auth.uid()) ON CONFLICT(organization_id,branch_id) DO UPDATE SET draft=d,status='draft',edited_by=auth.uid(),reviewed_by=NULL,updated_at=clock_timestamp();
 ELSIF p_action='submit' AND w.status='draft' AND hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN
  UPDATE hms.website_settings SET status='review',updated_at=clock_timestamp() WHERE organization_id=p_org AND branch_id=p_branch;
 ELSIF p_action IN ('approve','publish') THEN
  d:=w.draft;
  FOREACH k IN ARRAY ARRAY['name','legalOperator','address','phone','email','hours','privacyEmail','grievanceContact','processorSummary','retentionSummary','arrivalInstructions'] LOOP IF length(trim(coalesce(d->>k,'')))<3 THEN RAISE EXCEPTION 'HOSPITAL_INFORMATION_REQUIRED'; END IF; END LOOP;
  FOREACH k IN ARRAY ARRAY['phone','appointmentPhone','whatsapp'] LOOP IF nullif(d->>k,'') IS NOT NULL AND (d->>k !~ '^\+?[1-9][0-9]{9,14}$' OR d->>k ~ '0{8}') THEN RAISE EXCEPTION 'CONTACT_VALIDATION_REQUIRED'; END IF; END LOOP;
  FOREACH k IN ARRAY ARRAY['email','privacyEmail'] LOOP IF d->>k !~ '^[^[:space:]@]+@[^[:space:]@]+\.[A-Za-z]{2,}$' OR d->>k ~* '\.(example|invalid|test)$' OR d->>k ~* '@example\.(com|org|net)$' THEN RAISE EXCEPTION 'CONTACT_VALIDATION_REQUIRED'; END IF; END LOOP;
  IF nullif(d->>'pinCode','') IS NOT NULL AND d->>'pinCode' !~ '^[1-9][0-9]{5}$' THEN RAISE EXCEPTION 'CONTACT_VALIDATION_REQUIRED'; END IF;
  FOREACH k IN ARRAY ARRAY['facebookUrl','youtubeUrl','instagramUrl'] LOOP IF nullif(d->>k,'') IS NOT NULL AND NOT hms_private.website_url(d->>k) THEN RAISE EXCEPTION 'CONTACT_VALIDATION_REQUIRED'; END IF; END LOOP;
  IF coalesce(d->>'mapQuery','') ~* '(0[, ]+0|example|placeholder|<|>|https?://)' OR d::text ~* '<script|javascript:|care@rmhospital.example' THEN RAISE EXCEPTION 'CONTACT_VALIDATION_REQUIRED'; END IF;
  IF p_action='approve' AND w.status='review' AND (NOT hms_private.separate_duties(p_org) OR w.edited_by<>auth.uid()) AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
   UPDATE hms.website_settings SET status='approved',reviewed_by=auth.uid(),updated_at=clock_timestamp() WHERE organization_id=p_org AND branch_id=p_branch;
  ELSIF p_action='publish' AND w.status='approved' AND (NOT hms_private.separate_duties(p_org) OR auth.uid() NOT IN (w.edited_by,w.reviewed_by)) AND hms_private.staff_permission(p_org,p_branch,'cms.publish') THEN
   UPDATE hms.website_settings SET status='published',published=draft,published_by=auth.uid(),published_at=now(),updated_at=clock_timestamp() WHERE organization_id=p_org AND branch_id=p_branch;
  ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.settings.'||p_action,'branch',p_branch);
 RETURN jsonb_build_object('saved',true);
END; $$;

-- hms_product_policy_transition (from 202611240034_public_product_and_policies.sql); only the "different person" conditions are made conditional.
CREATE OR REPLACE FUNCTION public.hms_product_policy_transition(p_org uuid,p_branch uuid,p_id uuid,p_action text,p_effective timestamptz DEFAULT NULL,p_reference text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p hms.policy_versions%ROWTYPE; w hms.website_settings%ROWTYPE;
BEGIN
 SELECT * INTO p FROM hms.policy_versions WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF p_action='submit' AND p.status='draft' AND hms_private.staff_permission(p_org,p_branch,'cms.manage') THEN
  UPDATE hms.policy_versions SET status='review' WHERE id=p_id;
 ELSIF p_action='return' AND p.status='review' AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
  UPDATE hms.policy_versions SET status='draft' WHERE id=p_id;
 ELSIF p_action='approve' AND p.status='review' AND (NOT hms_private.separate_duties(p_org) OR auth.uid() NOT IN (p.created_by,p.edited_by)) AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
  IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 5 AND 300 OR p_effective IS NULL THEN RAISE EXCEPTION 'LEGAL_APPROVAL_REQUIRED'; END IF;
  UPDATE hms.policy_versions SET status='approved',approved_by=auth.uid(),approved_at=now(),approval_reference=trim(p_reference),effective_from=p_effective WHERE id=p_id;
 ELSIF p_action='publish' AND p.status='approved' AND (NOT hms_private.separate_duties(p_org) OR auth.uid() NOT IN (p.created_by,p.edited_by,p.approved_by)) AND hms_private.staff_permission(p_org,p_branch,'cms.publish') THEN
  SELECT * INTO w FROM hms.website_settings WHERE organization_id=p_org AND branch_id=p_branch;
  IF w.published IS NULL THEN RAISE EXCEPTION 'HOSPITAL_INFORMATION_REQUIRED'; END IF;
  IF p.kind='privacy' THEN
   INSERT INTO hms.privacy_notices(organization_id,version,title,body_en,body_hi,effective_from,published_by)
    SELECT p_org,p.version,p.document->>'title',
     string_agg((s->>'title')||E'\n'||(s->>'text'),E'\n\n' ORDER BY n),string_agg((s->>'titleHi')||E'\n'||(s->>'textHi'),E'\n\n' ORDER BY n),p.effective_from,auth.uid()
    FROM jsonb_array_elements(p.document->'sections') WITH ORDINALITY x(s,n);
  END IF;
  UPDATE hms.policy_versions SET status='published',published_by=auth.uid(),published_at=now(),updated_at=now() WHERE id=p_id;
 ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'policy.'||p_action,'policy',p_id);
END; $$;

REVOKE ALL ON FUNCTION hms_private.separate_duties(uuid),hms_private.log_separation_policy_change() FROM PUBLIC,anon,authenticated,service_role;
