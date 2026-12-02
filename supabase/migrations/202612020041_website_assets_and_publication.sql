BEGIN;
ALTER TABLE hms.website_assets ADD COLUMN edited_by uuid REFERENCES auth.users(id);
UPDATE hms.website_assets SET edited_by=created_by;
-- Historical snapshots do not occupy a current public placement after unpublishing.
DROP INDEX hms.public_media_unique_placement;
CREATE UNIQUE INDEX public_media_unique_placement ON hms.content_entries(organization_id,media_path) WHERE media_path IS NOT NULL AND status='published';
CREATE FUNCTION public.hms_website_upload_authorize(p_org uuid,p_branch uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch,'cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN true;
END; $$;
-- No anonymous/authenticated Storage object policy is introduced. Verified derivatives are written by the
-- narrowly authorised server upload handler and streamed through revocation-aware, no-store routes.
CREATE FUNCTION public.hms_website_asset_register(p_org uuid,p_branch uuid,p_actor uuid,p_id uuid,p_data jsonb) RETURNS uuid
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 -- service_role alone registers decoder-verified metadata after the API verifies the actor's live session.
 -- The actor's organization/permission is rechecked here; client requests cannot choose this identity.
 IF current_setting('request.jwt.claims',true)::jsonb->>'role' IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.memberships m JOIN hms.user_roles ur ON ur.membership_id=m.id AND ur.organization_id=m.organization_id JOIN hms.role_permissions rp ON rp.role_key=ur.role_key WHERE m.user_id=p_actor AND m.organization_id=p_org AND m.active AND ur.branch_id=p_branch AND rp.permission_key='cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF NOT hms_private.website_keys(p_data,ARRAY['name','category','alt','altHi','source','width','height','bytes','digest']) OR length(coalesce(p_data->>'name','')) NOT BETWEEN 1 AND 160 OR length(coalesce(p_data->>'alt','')) NOT BETWEEN 5 AND 300 OR length(coalesce(p_data->>'altHi','')) NOT BETWEEN 5 AND 300 OR length(coalesce(p_data->>'source','')) NOT BETWEEN 3 AND 1000 OR p_data->>'digest' !~ '^[a-f0-9]{64}$' OR p_data->>'category' NOT IN ('Hospital photographs','Doctor portraits','Newspaper clippings','Health camp photographs','Video posters','Radio announcements','Health library images','Website illustrations','Approved branding') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='hms-website-media' AND name=p_org::text||'/'||p_id::text||'.webp') THEN RAISE EXCEPTION 'ASSET_UPLOAD_INCOMPLETE'; END IF;
 IF (coalesce(p_data->>'alt','')||coalesce(p_data->>'altHi','')) ~* '<[^>]+>|SRC-[A-Z0-9]|RM-PR-[0-9]|docs[\\/]website-content|(^|[[:space:]"(])[A-Z]:[\\/]|[a-f0-9]{64}' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 INSERT INTO hms.website_assets(id,organization_id,storage_key,name,category,alt,alt_hi,source,width,height,bytes,digest,created_by,edited_by)
  VALUES(p_id,p_org,p_org::text||'/'||p_id::text||'.webp',p_data->>'name',p_data->>'category',p_data->>'alt',p_data->>'altHi',p_data->>'source',(p_data->>'width')::integer,(p_data->>'height')::integer,(p_data->>'bytes')::integer,p_data->>'digest',p_actor,p_actor);
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(p_org,p_branch,p_actor,'website.asset.upload','website_asset',p_id,'success');
 RETURN p_id;
END; $$;
CREATE FUNCTION public.hms_website_asset_access(p_org uuid,p_branch uuid,p_id uuid) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v text;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT storage_key INTO v FROM hms.website_assets WHERE id=p_id AND organization_id=p_org;
 IF v IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 RETURN v;
END; $$;
CREATE FUNCTION public.hms_website_asset_transition(p_org uuid,p_branch uuid,p_id uuid,p_version integer,p_action text,p_review jsonb DEFAULT '{}') RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.website_assets%ROWTYPE; k text; cid uuid;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO a FROM hms.website_assets WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF a.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF p_action='review' AND a.status='pending' AND hms_private.website_permission(p_org,p_branch,'cms.review') AND auth.uid() NOT IN (a.created_by,a.edited_by) THEN
  IF NOT hms_private.website_keys(p_review,ARRAY['reference','permissions','privacy','consent','institutional']) OR length(trim(coalesce(p_review->>'reference',''))) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'REVIEW_REFERENCE_REQUIRED'; END IF;
  FOREACH k IN ARRAY ARRAY['permissions','privacy','consent','institutional'] LOOP IF p_review->>k IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MEDIA_REVIEW_REQUIRED'; END IF; END LOOP;
  UPDATE hms.website_assets SET status='reviewed',reviewed_by=auth.uid(),review_reference=p_review->>'reference',review_checks=p_review,version=version+1,updated_at=now() WHERE id=p_id;
 ELSIF p_action='release' AND a.status='reviewed' AND hms_private.website_permission(p_org,p_branch,'cms.publish') AND auth.uid() NOT IN (a.created_by,a.edited_by,a.reviewed_by) THEN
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
CREATE FUNCTION public.hms_website_asset_metadata(p_org uuid,p_branch uuid,p_id uuid,p_version integer,p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.website_assets%ROWTYPE;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch,'cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO a FROM hms.website_assets WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF a.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 IF a.status IN ('revoked','archived') OR EXISTS(SELECT 1 FROM hms.website_asset_usage u JOIN hms.website_content_revisions r ON r.id=u.revision_id AND r.status='published' WHERE u.asset_id=p_id) THEN RAISE EXCEPTION 'ASSET_IN_USE'; END IF;
 IF NOT hms_private.website_keys(p_data,ARRAY['name','alt','altHi','source','category']) OR length(coalesce(p_data->>'name','')) NOT BETWEEN 1 AND 160 OR length(coalesce(p_data->>'alt','')) NOT BETWEEN 5 AND 300 OR length(coalesce(p_data->>'altHi','')) NOT BETWEEN 5 AND 300 OR length(coalesce(p_data->>'source','')) NOT BETWEEN 3 AND 1000 OR p_data->>'category' NOT IN ('Hospital photographs','Doctor portraits','Newspaper clippings','Health camp photographs','Video posters','Radio announcements','Health library images','Website illustrations','Approved branding') OR (coalesce(p_data->>'alt','')||coalesce(p_data->>'altHi','')) ~* '<[^>]+>|SRC-[A-Z0-9]|RM-PR-[0-9]|docs[\\/]website-content|(^|[[:space:]"(])[A-Z]:[\\/]|[a-f0-9]{64}' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.website_assets SET name=p_data->>'name',category=p_data->>'category',alt=p_data->>'alt',alt_hi=p_data->>'altHi',source=p_data->>'source',status='pending',edited_by=auth.uid(),reviewed_by=NULL,released_by=NULL,review_reference=NULL,review_checks=NULL,version=version+1,updated_at=now() WHERE id=p_id;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.asset.metadata.save','website_asset',p_id);
END; $$;
CREATE FUNCTION public.hms_website_public_asset(p_slug text,p_id uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('key',a.storage_key,'bytes',a.bytes,'width',a.width,'height',a.height,'type','image/webp')
 FROM hms.website_assets a JOIN hms.organizations o ON o.id=a.organization_id AND o.active WHERE o.slug=p_slug AND a.id=p_id AND a.status='approved'
 AND EXISTS(SELECT 1 FROM hms.website_settings w WHERE w.organization_id=o.id AND w.published IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['privacy','terms','refund']) k WHERE (hms_private.policy_current(o.id,k)).id IS NULL)
 AND EXISTS(SELECT 1 FROM hms.website_asset_usage u JOIN hms.content_entries c ON c.id=u.content_id AND c.status='published'
  JOIN hms.website_content_revisions r ON r.id=u.revision_id AND r.status='published' WHERE u.asset_id=a.id
  AND coalesce(c.website_meta->>'visible','true')='true'
  AND (nullif(c.website_meta->>'startsAt','') IS NULL OR (c.website_meta->>'startsAt')::timestamptz<=now())
  AND (nullif(c.website_meta->>'expiresAt','') IS NULL OR (c.website_meta->>'expiresAt')::timestamptz>now()));
$$;

CREATE OR REPLACE FUNCTION public.hms_public_content(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'slug',c.slug,'title',c.title,'summary',c.summary,'body',c.body,'titleHi',c.title_hi,'summaryHi',c.summary_hi,'bodyHi',c.body_hi,'category',c.category,'author',c.author_label,'reviewer',c.reviewer_label,'lastReviewed',c.last_reviewed,'publishedAt',c.published_at,'seoTitle',c.seo_title,'seoDescription',c.seo_description,'updatedAt',c.updated_at,'mediaSlot',c.media_slot,'mediaPath',c.media_path,'mediaAlt',c.media_alt,'mediaAssetId',c.media_asset_id,'website',c.website_meta) ORDER BY coalesce((c.website_meta->>'displayOrder')::integer,0),c.kind,c.title),'[]')
 FROM hms.content_entries c JOIN hms.organizations o ON o.id=c.organization_id AND o.active
 WHERE o.slug=p_slug AND c.status='published' AND c.published_at IS NOT NULL AND c.reviewed_at IS NOT NULL
 AND coalesce(c.website_meta->>'visible','true')='true'
 AND (nullif(c.website_meta->>'startsAt','') IS NULL OR (c.website_meta->>'startsAt')::timestamptz<=now())
 AND (nullif(c.website_meta->>'expiresAt','') IS NULL OR (c.website_meta->>'expiresAt')::timestamptz>now())
 AND (c.kind<>'article' OR (nullif(c.author_label,'') IS NOT NULL AND nullif(c.reviewer_label,'') IS NOT NULL AND c.last_reviewed IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM hms.website_asset_usage u JOIN hms.website_content_revisions r ON r.id=u.revision_id AND r.status='published' JOIN hms.website_assets a ON a.id=u.asset_id WHERE u.content_id=c.id AND a.status<>'approved');
$$;

-- Narrow publication-safe public-setting allowlist and optimistic editing. The published copy is retained on save.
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
  IF p_action='approve' AND w.status='review' AND w.edited_by<>auth.uid() AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
   UPDATE hms.website_settings SET status='approved',reviewed_by=auth.uid(),updated_at=clock_timestamp() WHERE organization_id=p_org AND branch_id=p_branch;
  ELSIF p_action='publish' AND w.status='approved' AND auth.uid() NOT IN (w.edited_by,w.reviewed_by) AND hms_private.staff_permission(p_org,p_branch,'cms.publish') THEN
   UPDATE hms.website_settings SET status='published',published=draft,published_by=auth.uid(),published_at=now(),updated_at=clock_timestamp() WHERE organization_id=p_org AND branch_id=p_branch;
  ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.settings.'||p_action,'branch',p_branch);
 RETURN jsonb_build_object('saved',true);
END; $$;

-- Existing policy versioning/state machine is retained behind concurrency-aware wrappers.
CREATE FUNCTION public.hms_website_policy_save(p_org uuid,p_branch uuid,p_id uuid,p_expected timestamptz,p_document jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE stamp timestamptz;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_id IS NOT NULL THEN
  SELECT updated_at INTO stamp FROM hms.policy_versions WHERE id=p_id AND organization_id=p_org FOR UPDATE;
  IF stamp IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  IF stamp IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 END IF;
 RETURN public.hms_product_policy_save(p_org,p_branch,p_id,p_document);
END; $$;
CREATE FUNCTION public.hms_website_policy_transition(p_org uuid,p_branch uuid,p_id uuid,p_expected timestamptz,p_action text,p_effective timestamptz DEFAULT NULL,p_reference text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE stamp timestamptz;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT updated_at INTO stamp FROM hms.policy_versions WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF stamp IS NULL THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF stamp IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
 PERFORM public.hms_product_policy_transition(p_org,p_branch,p_id,p_action,p_effective,p_reference);
 UPDATE hms.policy_versions SET updated_at=clock_timestamp() WHERE id=p_id AND status<>'published';
END; $$;
REVOKE ALL ON FUNCTION public.hms_product_policy_save(uuid,uuid,uuid,jsonb),public.hms_product_policy_transition(uuid,uuid,uuid,text,timestamptz,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hms_website_policy_save(uuid,uuid,uuid,timestamptz,jsonb),public.hms_website_policy_transition(uuid,uuid,uuid,timestamptz,text,timestamptz,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_website_policy_save(uuid,uuid,uuid,timestamptz,jsonb),public.hms_website_policy_transition(uuid,uuid,uuid,timestamptz,text,timestamptz,text) TO authenticated;
REVOKE ALL ON FUNCTION public.hms_website_upload_authorize(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_website_upload_authorize(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.hms_website_asset_metadata(uuid,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_website_asset_metadata(uuid,uuid,uuid,integer,jsonb) TO authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.hms_website_asset_register(uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_website_asset_register(uuid,uuid,uuid,uuid,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.hms_website_asset_access(uuid,uuid,uuid),public.hms_website_asset_transition(uuid,uuid,uuid,integer,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_website_asset_access(uuid,uuid,uuid),public.hms_website_asset_transition(uuid,uuid,uuid,integer,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.hms_website_public_asset(text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_website_public_asset(text,uuid) TO anon,authenticated;
COMMIT;
