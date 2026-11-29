BEGIN;
-- Public configuration is reviewed separately from private hospital/provider settings.
CREATE TABLE hms.website_settings (
 organization_id uuid NOT NULL REFERENCES hms.organizations(id), branch_id uuid NOT NULL,
 draft jsonb NOT NULL DEFAULT '{}', published jsonb, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','review','approved','published')),
 edited_by uuid, reviewed_by uuid, published_by uuid, published_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,branch_id), FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
CREATE TABLE hms.policy_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id),
 kind text NOT NULL CHECK(kind IN ('privacy','terms','refund')), version text NOT NULL CHECK(length(version) BETWEEN 1 AND 50),
 document jsonb NOT NULL, status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','review','approved','published')),
 effective_from timestamptz, created_by uuid NOT NULL REFERENCES auth.users(id), edited_by uuid NOT NULL REFERENCES auth.users(id),
 approved_by uuid REFERENCES auth.users(id), approved_at timestamptz, approval_reference text,
 published_by uuid REFERENCES auth.users(id), published_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(organization_id,kind,version),
 CHECK(status<>'published' OR (approved_at IS NOT NULL AND effective_from IS NOT NULL AND published_at IS NOT NULL))
);
ALTER TABLE hms.website_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE hms.policy_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.website_settings,hms.policy_versions FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION hms_private.policy_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' OR OLD.status='published' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER policy_immutable BEFORE UPDATE OR DELETE ON hms.policy_versions FOR EACH ROW EXECUTE FUNCTION hms_private.policy_immutable();
CREATE TRIGGER policy_no_truncate BEFORE TRUNCATE ON hms.policy_versions FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();
CREATE FUNCTION hms_private.policy_current(p_org uuid,p_kind text) RETURNS hms.policy_versions LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p FROM hms.policy_versions p WHERE p.organization_id=p_org AND p.kind=p_kind AND p.status='published' AND p.effective_from<=now() ORDER BY p.effective_from DESC,p.published_at DESC LIMIT 1;
$$;
CREATE FUNCTION public.hms_public_policies(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(p.document || jsonb_build_object('id',p.id,'kind',p.kind,'version',p.version,'status','published','effectiveFrom',p.effective_from,'updatedAt',p.published_at) ORDER BY p.kind,p.effective_from DESC),'[]'::jsonb)
 FROM hms.policy_versions p JOIN hms.organizations o ON o.id=p.organization_id AND o.active WHERE o.slug=p_slug AND p.status='published' AND p.effective_from<=now();
$$;
CREATE FUNCTION public.hms_public_settings(p_slug text,p_branch text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(w.published,'{}'::jsonb) || jsonb_build_object('timezone',b.timezone,'launchReady',
 w.published IS NOT NULL AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['privacy','terms','refund']) k WHERE (hms_private.policy_current(o.id,k)).id IS NULL))
 FROM hms.organizations o JOIN hms.branches b ON b.organization_id=o.id AND b.active LEFT JOIN hms.website_settings w ON w.organization_id=o.id AND w.branch_id=b.id WHERE o.slug=p_slug AND o.active AND b.code=p_branch;
$$;
CREATE FUNCTION public.hms_product_settings(p_org uuid,p_branch uuid,p_action text,p_data jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE w hms.website_settings%ROWTYPE; d jsonb; k text;
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'settings.manage') OR hms_private.staff_permission(p_org,p_branch,'cms.review') OR hms_private.staff_permission(p_org,p_branch,'cms.publish')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO w FROM hms.website_settings WHERE organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF p_action='read' THEN RETURN coalesce(to_jsonb(w),'{}'); END IF;
 IF p_action='save' THEN
  IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR pg_column_size(p_data)>16000 THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  -- Allowlisted public strings only: never provider keys, tokens or private configuration.
  d:='{}';
  FOREACH k IN ARRAY ARRAY['name','legalOperator','address','phone','email','hours','whatsapp','description','privacyEmail','grievanceContact','processorSummary','retentionSummary','arrivalInstructions','searchVerification'] LOOP
   IF length(coalesce(p_data->>k,''))>1500 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
   d:=d || jsonb_build_object(k,trim(coalesce(p_data->>k,'')));
  END LOOP;
  INSERT INTO hms.website_settings(organization_id,branch_id,draft,edited_by) VALUES(p_org,p_branch,d,auth.uid())
   ON CONFLICT(organization_id,branch_id) DO UPDATE SET draft=d,status='draft',edited_by=auth.uid(),reviewed_by=NULL,updated_at=now();
 ELSIF p_action='submit' AND w.status='draft' AND hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN
  UPDATE hms.website_settings SET status='review' WHERE organization_id=p_org AND branch_id=p_branch;
 ELSIF p_action='approve' AND w.status='review' AND w.edited_by<>auth.uid() AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
  FOREACH k IN ARRAY ARRAY['name','legalOperator','address','phone','email','hours','privacyEmail','grievanceContact','processorSummary','retentionSummary','arrivalInstructions'] LOOP
   IF length(coalesce(w.draft->>k,''))<3 THEN RAISE EXCEPTION 'HOSPITAL_INFORMATION_REQUIRED'; END IF;
  END LOOP;
  UPDATE hms.website_settings SET status='approved',reviewed_by=auth.uid() WHERE organization_id=p_org AND branch_id=p_branch;
 ELSIF p_action='publish' AND w.status='approved' AND auth.uid() NOT IN (w.edited_by,w.reviewed_by) AND hms_private.staff_permission(p_org,p_branch,'cms.publish') THEN
  UPDATE hms.website_settings SET status='published',published=draft,published_by=auth.uid(),published_at=now() WHERE organization_id=p_org AND branch_id=p_branch;
 ELSE RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.settings.'||p_action,'branch',p_branch);
 RETURN jsonb_build_object('saved',true);
END; $$;
CREATE FUNCTION public.hms_product_policies(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'cms.manage') OR hms_private.staff_permission(p_org,p_branch,'cms.review') OR hms_private.staff_permission(p_org,p_branch,'cms.publish') OR hms_private.staff_permission(p_org,p_branch,'privacy.manage')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.updated_at DESC),'[]') FROM hms.policy_versions p WHERE p.organization_id=p_org);
END; $$;
CREATE FUNCTION public.hms_product_policy_save(p_org uuid,p_branch uuid,p_id uuid,p_document jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; s jsonb;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_document->>'kind' NOT IN ('privacy','terms','refund') OR length(coalesce(p_document->>'version','')) NOT BETWEEN 1 AND 50 OR length(coalesce(p_document->>'title',''))<3 OR length(coalesce(p_document->>'titleHi',''))<3 OR jsonb_typeof(p_document->'sections') IS DISTINCT FROM 'array' OR jsonb_array_length(p_document->'sections') NOT BETWEEN 5 AND 40 OR pg_column_size(p_document)>100000 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 FOR s IN SELECT * FROM jsonb_array_elements(p_document->'sections') LOOP
  IF length(coalesce(s->>'title',''))<2 OR length(coalesce(s->>'titleHi',''))<2 OR length(coalesce(s->>'text',''))<30 OR length(coalesce(s->>'textHi',''))<30 OR coalesce(s->>'id','') !~ '^[a-z0-9-]+$' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 END LOOP;
 IF p_id IS NULL THEN
  INSERT INTO hms.policy_versions(organization_id,kind,version,document,created_by,edited_by) VALUES(p_org,p_document->>'kind',p_document->>'version',p_document,auth.uid(),auth.uid()) RETURNING id INTO v_id;
 ELSE
  UPDATE hms.policy_versions SET document=p_document,version=p_document->>'version',edited_by=auth.uid(),updated_at=now() WHERE id=p_id AND organization_id=p_org AND kind=p_document->>'kind' AND status='draft' RETURNING id INTO v_id;
  IF v_id IS NULL THEN RAISE EXCEPTION 'CONTENT_LOCKED'; END IF;
 END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'policy.draft.save','policy',v_id); RETURN v_id;
END; $$;
CREATE FUNCTION public.hms_product_policy_transition(p_org uuid,p_branch uuid,p_id uuid,p_action text,p_effective timestamptz DEFAULT NULL,p_reference text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p hms.policy_versions%ROWTYPE; w hms.website_settings%ROWTYPE;
BEGIN
 SELECT * INTO p FROM hms.policy_versions WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
 IF p_action='submit' AND p.status='draft' AND hms_private.staff_permission(p_org,p_branch,'cms.manage') THEN
  UPDATE hms.policy_versions SET status='review' WHERE id=p_id;
 ELSIF p_action='return' AND p.status='review' AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
  UPDATE hms.policy_versions SET status='draft' WHERE id=p_id;
 ELSIF p_action='approve' AND p.status='review' AND auth.uid() NOT IN (p.created_by,p.edited_by) AND hms_private.staff_permission(p_org,p_branch,'cms.review') THEN
  IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 5 AND 300 OR p_effective IS NULL THEN RAISE EXCEPTION 'LEGAL_APPROVAL_REQUIRED'; END IF;
  UPDATE hms.policy_versions SET status='approved',approved_by=auth.uid(),approved_at=now(),approval_reference=trim(p_reference),effective_from=p_effective WHERE id=p_id;
 ELSIF p_action='publish' AND p.status='approved' AND auth.uid() NOT IN (p.created_by,p.edited_by,p.approved_by) AND hms_private.staff_permission(p_org,p_branch,'cms.publish') THEN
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

-- Bilingual public content and editorial metadata use the existing content/review workflow.
ALTER TABLE hms.content_entries ADD COLUMN title_hi text, ADD COLUMN summary_hi text, ADD COLUMN body_hi text,
 ADD COLUMN category text, ADD COLUMN author_label text, ADD COLUMN reviewer_label text, ADD COLUMN last_reviewed date;
CREATE FUNCTION public.hms_product_content_meta(p_org uuid,p_branch uuid,p_id uuid,p_data jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'cms.manage') OR pg_column_size(p_data)>60000 THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.content_entries SET title_hi=left(p_data->>'titleHi',160),summary_hi=left(p_data->>'summaryHi',400),body_hi=left(p_data->>'bodyHi',20000),category=left(p_data->>'category',80),author_label=left(p_data->>'author',120),reviewer_label=left(p_data->>'reviewer',120),last_reviewed=nullif(p_data->>'lastReviewed','')::date,last_edited_by=auth.uid(),updated_at=now() WHERE id=p_id AND organization_id=p_org AND status='draft';
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTENT_LOCKED'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'content.metadata.save','content',p_id);
END; $$;
CREATE OR REPLACE FUNCTION public.hms_public_content(p_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('kind',c.kind,'slug',c.slug,'title',c.title,'summary',c.summary,'body',c.body,'titleHi',c.title_hi,'summaryHi',c.summary_hi,'bodyHi',c.body_hi,'category',c.category,'author',c.author_label,'reviewer',c.reviewer_label,'lastReviewed',c.last_reviewed,'publishedAt',c.published_at,'seoTitle',c.seo_title,'seoDescription',c.seo_description,'updatedAt',c.updated_at) ORDER BY c.kind,c.title),'[]'::jsonb)
 FROM hms.content_entries c JOIN hms.organizations o ON o.id=c.organization_id AND o.active WHERE o.slug=p_slug AND c.status='published' AND c.published_at IS NOT NULL AND c.reviewed_at IS NOT NULL
 AND (c.kind<>'article' OR (nullif(c.author_label,'') IS NOT NULL AND nullif(c.reviewer_label,'') IS NOT NULL AND c.last_reviewed IS NOT NULL));
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure sig,p.proname name FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('hms_public_policies','hms_public_settings','hms_product_settings','hms_product_policies','hms_product_policy_save','hms_product_policy_transition','hms_product_content_meta') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.sig);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.sig);
  IF f.name IN ('hms_public_policies','hms_public_settings') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon',f.sig); END IF;
 END LOOP;
END $$;
COMMIT;
