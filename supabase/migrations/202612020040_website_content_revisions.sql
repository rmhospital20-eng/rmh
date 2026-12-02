BEGIN;
-- Extend the existing CMS. content_entries remains the published snapshot consumed by the website.
CREATE TABLE hms.website_content_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id),
 content_id uuid NOT NULL REFERENCES hms.content_entries(id), revision integer NOT NULL CHECK(revision>0),
 version integer NOT NULL DEFAULT 1, document jsonb NOT NULL,
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','medical_review','approved','published','archived')),
 created_by uuid REFERENCES auth.users(id), edited_by uuid REFERENCES auth.users(id),
 reviewed_by uuid REFERENCES auth.users(id), published_by uuid REFERENCES auth.users(id),
 review_reference text, review_checks jsonb, reviewed_at timestamptz, published_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(content_id,revision), UNIQUE(organization_id,id)
);
CREATE UNIQUE INDEX website_one_working_revision ON hms.website_content_revisions(content_id)
 WHERE status NOT IN ('published','archived');
ALTER TABLE hms.content_entries ADD COLUMN website_meta jsonb NOT NULL DEFAULT '{}', ADD COLUMN media_asset_id uuid;
CREATE TABLE hms.website_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL REFERENCES hms.organizations(id),
 storage_key text NOT NULL UNIQUE, name text NOT NULL, category text NOT NULL,
 alt text NOT NULL, alt_hi text NOT NULL, source text NOT NULL,
 width integer NOT NULL CHECK(width BETWEEN 1 AND 12000), height integer NOT NULL CHECK(height BETWEEN 1 AND 12000),
 bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 8388608), digest text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','reviewed','approved','revoked','archived')),
 version integer NOT NULL DEFAULT 1, created_by uuid NOT NULL REFERENCES auth.users(id),
 reviewed_by uuid REFERENCES auth.users(id), released_by uuid REFERENCES auth.users(id),
 review_reference text, review_checks jsonb, updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,id)
);
ALTER TABLE hms.content_entries ADD CONSTRAINT website_media_asset_fk FOREIGN KEY(media_asset_id) REFERENCES hms.website_assets(id);
CREATE TABLE hms.website_asset_usage (
 organization_id uuid NOT NULL, asset_id uuid NOT NULL, content_id uuid NOT NULL REFERENCES hms.content_entries(id),
 revision_id uuid NOT NULL, PRIMARY KEY(asset_id,revision_id),
 FOREIGN KEY(organization_id,asset_id) REFERENCES hms.website_assets(organization_id,id),
 FOREIGN KEY(organization_id,revision_id) REFERENCES hms.website_content_revisions(organization_id,id)
);
ALTER TABLE hms.website_content_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hms.website_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE hms.website_asset_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.website_content_revisions,hms.website_assets,hms.website_asset_usage FROM PUBLIC,anon,authenticated,service_role;
REVOKE INSERT,UPDATE,DELETE ON hms.content_entries FROM anon,authenticated,service_role;
-- Private derivatives only. No clinical bucket or public bucket/policy is reused or broadened.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 VALUES('hms-website-media','hms-website-media',false,8388608,ARRAY['image/webp']);

CREATE FUNCTION hms_private.website_permission(p_org uuid,p_branch uuid,p_perm text DEFAULT NULL) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT CASE WHEN p_perm IS NOT NULL THEN hms_private.staff_permission(p_org,p_branch,p_perm)
 ELSE hms_private.staff_permission(p_org,p_branch,'cms.manage') OR hms_private.staff_permission(p_org,p_branch,'cms.review') OR hms_private.staff_permission(p_org,p_branch,'cms.publish') END;
$$;
CREATE FUNCTION hms_private.website_keys(d jsonb,allowed text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(jsonb_typeof(d)='object' AND NOT EXISTS(SELECT 1 FROM jsonb_object_keys(CASE WHEN jsonb_typeof(d)='object' THEN d ELSE '{}' END) k WHERE NOT(k=ANY(allowed))),false);
$$;
CREATE FUNCTION hms_private.website_uuid(v text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false);
$$;
CREATE FUNCTION hms_private.website_text(v jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(hms_private.website_keys(v,ARRAY['en','hi']) AND length(trim(coalesce(v->>'en','')))>0 AND length(trim(coalesce(v->>'hi','')))>0,false);
$$;
CREATE FUNCTION hms_private.website_url(v text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(v ~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+(:443)?(/|$)' AND v !~* '^https://([^/]*@|localhost|127[.]|0[.]|10[.]|192[.]168[.]|172[.](1[6-9]|2[0-9]|3[01])[.]|169[.]254[.]|example[.](com|net|org))' AND v !~* '[.](example|test|invalid|local)(/|$)' AND v !~* '[?&](token|api_key|key|signature|signed)=' AND v !~ '[[:space:]<>]',false);
$$;
CREATE FUNCTION hms_private.website_date(v text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN RETURN v ~ '^\d{4}-\d{2}-\d{2}$' AND (v::date)::text=v; EXCEPTION WHEN OTHERS THEN RETURN false; END;
$$;
CREATE FUNCTION hms_private.website_stamp(v text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
BEGIN PERFORM v::timestamptz; RETURN v ~ '^\d{4}-\d{2}-\d{2}T'; EXCEPTION WHEN OTHERS THEN RETURN false; END;
$$;
CREATE FUNCTION hms_private.website_document(c hms.content_entries) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('kind',c.kind,'slug',c.slug,'title',c.title,'titleHi',coalesce(c.title_hi,''),
 'summary',coalesce(c.summary,''),'summaryHi',coalesce(c.summary_hi,''),'body',coalesce(c.body,''),'bodyHi',coalesce(c.body_hi,''),
 'category',coalesce(c.category,''),'author',coalesce(c.author_label,''),'seoTitle',coalesce(c.seo_title,''),'seoDescription',coalesce(c.seo_description,''),
 'seoTitleHi','','seoDescriptionHi','','ogTitle','','ogTitleHi','','ogDescription','','ogDescriptionHi','',
 'assetId',coalesce(c.media_asset_id::text,''),'mediaSlot',coalesce(c.media_slot,''),'featured',false,'displayOrder',0,'visible',true,
 'startsAt','','expiresAt','','doctorId','','departmentId','') || c.website_meta;
$$;
INSERT INTO hms.website_content_revisions(organization_id,content_id,revision,document,status,created_by,edited_by,reviewed_by,reviewed_at,published_at)
 SELECT organization_id,id,1,hms_private.website_document(c),status,created_by,last_edited_by,reviewed_by,reviewed_at,published_at FROM hms.content_entries c;

CREATE FUNCTION hms_private.website_asset_ids(d jsonb) RETURNS SETOF uuid LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT DISTINCT v::uuid FROM (
 SELECT d->>'assetId' v UNION ALL SELECT d#>>'{media,imageAssetId}' UNION ALL SELECT d#>>'{media,socialAssetId}'
 UNION ALL SELECT a->>'assetId' FROM jsonb_array_elements(coalesce(d#>'{media,clips}','[]')) a
 UNION ALL SELECT a->>'posterAssetId' FROM jsonb_array_elements(coalesce(d#>'{media,videos}','[]')) a
 ) q WHERE hms_private.website_uuid(v);
$$;
CREATE FUNCTION hms_private.website_image_slots(d jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT CASE WHEN d ? 'media' OR d->>'kind'='faq' OR d->>'slug'='principal-doctor' THEN ARRAY[]::text[]
 WHEN d->>'kind'='article' THEN ARRAY['article-'||(d->>'slug')]
 WHEN d->>'kind'='service' THEN ARRAY['service-'||(d->>'slug')]
 WHEN d->>'kind'='landing' THEN ARRAY['announcement-'||(d->>'slug')]
 WHEN d->>'slug'='home-hero' THEN ARRAY['home-hero']
 WHEN d->>'slug'='about' THEN ARRAY['about-hero']
 WHEN d->>'slug'='facilities' THEN ARRAY['facilities-content','facilities-hero','home-facilities']
 WHEN d->>'slug'='patient-information' THEN ARRAY['patient-information-content','patient-information-hero']
 WHEN d->>'slug' LIKE 'doctor-%' THEN ARRAY[d->>'slug']
 ELSE ARRAY[(d->>'slug')||'-content'] END;
$$;
CREATE FUNCTION hms_private.website_errors(p_org uuid,p_branch uuid,d jsonb,p_publish boolean DEFAULT false) RETURNS text[]
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE e text[]:='{}'; k text; v jsonb; m jsonb:=d->'media'; aid uuid; doctor text; a hms.website_assets%ROWTYPE;
BEGIN
 IF NOT hms_private.website_keys(d,ARRAY['kind','slug','title','titleHi','summary','summaryHi','body','bodyHi','category','author','seoTitle','seoTitleHi','seoDescription','seoDescriptionHi','ogTitle','ogTitleHi','ogDescription','ogDescriptionHi','assetId','mediaSlot','featured','displayOrder','visible','startsAt','expiresAt','departmentId','doctorId','media']) OR pg_column_size(d)>150000 THEN RETURN ARRAY['Unsupported fields or content too large.']; END IF;
 IF coalesce(d->>'kind','') NOT IN ('page','service','article','faq','landing') THEN e:=array_append(e,'Choose a supported content type.'); END IF;
 IF coalesce(d->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(d->>'slug')>80 THEN e:=array_append(e,'Use a valid canonical slug.'); END IF;
 IF length(trim(coalesce(d->>'title',''))) NOT BETWEEN 2 AND 160 OR length(coalesce(d->>'titleHi',''))>160 THEN e:=array_append(e,'Check both title lengths.'); END IF;
 IF length(trim(coalesce(d->>'body',''))) NOT BETWEEN 1 AND 20000 OR length(coalesce(d->>'bodyHi',''))>20000 THEN e:=array_append(e,'Check the content body.'); END IF;
 FOREACH k IN ARRAY ARRAY['title','titleHi','summary','summaryHi','body','bodyHi','category','author','seoTitle','seoTitleHi','seoDescription','seoDescriptionHi','ogTitle','ogTitleHi','ogDescription','ogDescriptionHi','assetId','mediaSlot','startsAt','expiresAt','departmentId','doctorId'] LOOP
  IF d ? k AND jsonb_typeof(d->k)<>'string' THEN e:=array_append(e,'Text fields must contain plain strings.'); END IF;
 END LOOP;
 IF d::text ~* '<[/]?[a-z][^>]*>|javascript:|vbscript:|data:text/|SRC-[A-Z0-9]|RM-PR-[0-9]|docs[\\/]website-content|(^|[[:space:]"(])[A-Z]:[\\/]|[a-f0-9]{64}' THEN e:=array_append(e,'Remove HTML, scripts, private evidence paths, hashes and internal references.'); END IF;
 FOREACH k IN ARRAY ARRAY['summary','summaryHi'] LOOP IF length(coalesce(d->>k,''))>400 THEN e:=array_append(e,'Keep summaries within 400 characters.'); END IF; END LOOP;
 FOREACH k IN ARRAY ARRAY['seoTitle','seoTitleHi','ogTitle','ogTitleHi'] LOOP IF length(coalesce(d->>k,''))>100 THEN e:=array_append(e,'Keep metadata titles within 100 characters.'); END IF; END LOOP;
 FOREACH k IN ARRAY ARRAY['seoDescription','seoDescriptionHi','ogDescription','ogDescriptionHi'] LOOP IF length(coalesce(d->>k,''))>200 THEN e:=array_append(e,'Keep metadata descriptions within 200 characters.'); END IF; END LOOP;
 IF p_publish AND (nullif(trim(d->>'titleHi'),'') IS NULL OR (d->>'kind'<>'article' AND nullif(trim(d->>'bodyHi'),'') IS NULL)) THEN e:=array_append(e,'Complete required English and Hindi text.'); END IF;
 IF (d ? 'featured' AND jsonb_typeof(d->'featured')<>'boolean') OR (d ? 'visible' AND jsonb_typeof(d->'visible')<>'boolean') OR coalesce(d->>'displayOrder','0') !~ '^-?[0-9]{1,6}$' THEN e:=array_append(e,'Check visibility and display order.'); END IF;
 FOREACH k IN ARRAY ARRAY['startsAt','expiresAt'] LOOP IF coalesce(d->>k,'')<>'' AND NOT hms_private.website_stamp(d->>k) THEN e:=array_append(e,'Use a valid ISO date and time.'); END IF; END LOOP;
 IF coalesce(d->>'startsAt','')<>'' AND coalesce(d->>'expiresAt','')<>'' AND hms_private.website_stamp(d->>'startsAt') AND hms_private.website_stamp(d->>'expiresAt') AND (d->>'expiresAt')::timestamptz<=(d->>'startsAt')::timestamptz THEN e:=array_append(e,'Expiry must follow start time.'); END IF;
 FOREACH k IN ARRAY ARRAY['assetId','departmentId','doctorId'] LOOP IF coalesce(d->>k,'')<>'' AND NOT hms_private.website_uuid(d->>k) THEN e:=array_append(e,'Choose an existing associated record.'); END IF; END LOOP;
 IF nullif(d->>'departmentId','') IS NOT NULL AND (NOT hms_private.website_uuid(d->>'departmentId') OR NOT EXISTS(SELECT 1 FROM hms.departments WHERE id::text=d->>'departmentId' AND organization_id=p_org AND active)) THEN e:=array_append(e,'Choose a department in this organization.'); END IF;
 doctor:=coalesce(nullif(d#>>'{media,associatedDoctorId}',''),nullif(d->>'doctorId',''));
 IF doctor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM hms.doctors x JOIN hms.doctor_branches b ON b.doctor_id=x.id AND b.organization_id=x.organization_id AND b.branch_id=p_branch AND b.active WHERE x.organization_id=p_org AND x.id::text=doctor AND x.active AND x.published AND x.profile_verified) THEN e:=array_append(e,'Choose an eligible published doctor in this branch.'); END IF;
 IF d->>'slug'='principal-doctor' AND NOT EXISTS(SELECT 1 FROM hms.doctors x JOIN hms.doctor_branches b ON b.doctor_id=x.id AND b.organization_id=x.organization_id AND b.branch_id=p_branch AND b.active WHERE x.organization_id=p_org AND '/doctors/'||x.public_slug=d->>'body' AND x.active AND x.published AND x.profile_verified) THEN e:=array_append(e,'Select an eligible existing principal doctor.'); END IF;
 IF d->>'kind'='article' AND p_publish AND nullif(trim(d->>'author'),'') IS NULL THEN e:=array_append(e,'An article author is required.'); END IF;
 IF nullif(d->>'assetId','') IS NOT NULL AND (length(coalesce(d->>'mediaSlot','')) NOT BETWEEN 3 AND 100 OR NOT(d->>'mediaSlot'=ANY(hms_private.website_image_slots(d)))) THEN e:=array_append(e,'Choose a supported image placement slot.'); END IF;
 IF p_publish AND nullif(d->>'assetId','') IS NOT NULL AND EXISTS(SELECT 1 FROM hms.content_entries c WHERE c.organization_id=p_org AND c.status='published' AND (c.slug<>d->>'slug' OR c.kind<>d->>'kind') AND (c.media_slot=d->>'mediaSlot' OR c.media_path='/media/approved/'||(d->>'assetId')||'.webp')) THEN e:=array_append(e,'This image or placement is already used by another published page. Use another image or unpublish the earlier placement.'); END IF;
 IF d->>'slug' LIKE 'doctor-%' AND NOT EXISTS(SELECT 1 FROM hms.doctors x JOIN hms.doctor_branches b ON b.doctor_id=x.id AND b.organization_id=x.organization_id AND b.branch_id=p_branch AND b.active WHERE x.organization_id=p_org AND x.id::text=d->>'doctorId' AND 'doctor-'||x.public_slug=d->>'slug' AND x.active AND x.published AND x.profile_verified) THEN e:=array_append(e,'Doctor biography pages require the actual eligible doctor identity.'); END IF;
 IF m IS NOT NULL THEN
  IF d->>'kind'<>'landing' OR d->>'category'<>'media-community' OR NOT hms_private.website_keys(m,ARRAY['publisher','categories','dates','provisional','imageAssetId','socialAssetId','clips','videos','sources','timeline','associatedDoctorId','relatedIds','radio']) THEN RETURN array_append(e,'Use the supported structured media form.'); END IF;
  IF p_publish AND (NOT hms_private.website_text(m->'publisher') OR nullif(d->>'summary','') IS NULL OR nullif(d->>'summaryHi','') IS NULL OR nullif(d->>'bodyHi','') IS NULL) THEN e:=array_append(e,'Complete both media languages and publisher.'); END IF;
  FOREACH k IN ARRAY ARRAY['categories','dates','clips','videos','sources','timeline','relatedIds'] LOOP
   IF m ? k AND (jsonb_typeof(m->k)<>'array' OR jsonb_array_length(m->k)>50) THEN RETURN array_append(e,'Use supported media lists, up to 50 items each.'); END IF;
  END LOOP;
  IF coalesce(m->>'provisional','false') NOT IN ('true','false') THEN e:=array_append(e,'Check provisional status.'); END IF;
  IF p_publish AND jsonb_array_length(coalesce(m->'categories','[]'))=0 THEN e:=array_append(e,'Select a media category.'); END IF;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'categories','[]')) LOOP IF v#>>'{}' NOT IN ('Newspaper','Video','Radio','Health Camps','Community Healthcare') THEN e:=array_append(e,'Unsupported media category.'); END IF; END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'dates','[]')) UNION ALL SELECT value-'description' FROM jsonb_array_elements(coalesce(m->'timeline','[]')) LOOP
   IF NOT hms_private.website_keys(v,ARRAY['date','type','provenance']) OR coalesce(v->>'type','') NOT IN ('coverage','publication','announced-event','social-share','announcement','undated') OR (v->>'date' IS NOT NULL AND NOT hms_private.website_date(v->>'date')) OR (p_publish AND NOT hms_private.website_text(v->'provenance')) THEN e:=array_append(e,'Check source dates and bilingual provenance.'); END IF;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'timeline','[]')) LOOP IF NOT hms_private.website_keys(v,ARRAY['date','type','description','provenance']) OR (p_publish AND NOT hms_private.website_text(v->'description')) THEN e:=array_append(e,'Check timeline text.'); END IF; END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'sources','[]')) LOOP IF NOT hms_private.website_keys(v,ARRAY['title','url']) OR NOT hms_private.website_url(v->>'url') OR (p_publish AND NOT hms_private.website_text(v->'title')) THEN e:=array_append(e,'Use attributed public HTTPS source links.'); END IF; END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'videos','[]')) LOOP
   IF NOT hms_private.website_keys(v,ARRAY['id','title','publisher','durationSeconds','posterAssetId']) OR coalesce(v->>'id','') !~ '^[A-Za-z0-9_-]{11}$' OR (p_publish AND (NOT hms_private.website_text(v->'title') OR NOT hms_private.website_text(v->'publisher'))) OR (v ? 'durationSeconds' AND coalesce(v->>'durationSeconds','') !~ '^[1-9][0-9]{0,5}$') OR (nullif(v->>'posterAssetId','') IS NOT NULL AND NOT hms_private.website_uuid(v->>'posterAssetId')) THEN e:=array_append(e,'Check YouTube ID, titles, publisher, poster and verified duration.'); END IF;
  END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'clips','[]')) LOOP IF NOT hms_private.website_keys(v,ARRAY['assetId','title','attribution','quality']) OR NOT hms_private.website_uuid(v->>'assetId') OR (p_publish AND (NOT hms_private.website_text(v->'title') OR NOT hms_private.website_text(v->'attribution') OR NOT hms_private.website_text(v->'quality'))) THEN e:=array_append(e,'Complete clipping, attribution and source-quality fields.'); END IF; END LOOP;
  FOREACH k IN ARRAY ARRAY['imageAssetId','socialAssetId','associatedDoctorId'] LOOP IF nullif(m->>k,'') IS NOT NULL AND NOT hms_private.website_uuid(m->>k) THEN e:=array_append(e,'Choose existing media assets and doctor IDs.'); END IF; END LOOP;
  FOR v IN SELECT value FROM jsonb_array_elements(coalesce(m->'relatedIds','[]')) LOOP IF NOT EXISTS(SELECT 1 FROM hms.content_entries c WHERE c.id::text=v#>>'{}' AND c.organization_id=p_org AND c.status='published' AND c.category='media-community') THEN e:=array_append(e,'Choose published related stories in this organization.'); END IF; END LOOP;
  IF m ? 'radio' AND NOT hms_private.website_keys(m->'radio',ARRAY['programme','station','topic','participants','scheduledTime']) THEN e:=array_append(e,'Use supported radio fields.'); END IF;
  IF p_publish AND m ? 'radio' THEN FOREACH k IN ARRAY ARRAY['programme','station','topic','participants','scheduledTime'] LOOP IF NOT hms_private.website_text(m->'radio'->k) THEN e:=array_append(e,'Complete supplied radio fields in both languages.'); END IF; END LOOP; END IF;
 ELSIF d->>'category'='media-community' THEN e:=array_append(e,'Media stories require the structured form, not a JSON body.');
 END IF;
 FOR aid IN SELECT hms_private.website_asset_ids(d) LOOP
  SELECT * INTO a FROM hms.website_assets WHERE id=aid AND organization_id=p_org AND status NOT IN ('revoked','archived');
  IF NOT FOUND THEN e:=array_append(e,'An attached asset is not available to this organization.');
  ELSIF p_publish AND a.status<>'approved' THEN e:=array_append(e,'Each attached asset needs independent review and release.'); END IF;
 END LOOP;
 RETURN e;
END; $$;

CREATE FUNCTION public.hms_website_content_save(p_org uuid,p_branch uuid,p_id uuid,p_version integer,p_document jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c hms.content_entries%ROWTYPE; r hms.website_content_revisions%ROWTYPE; cid uuid:=p_id; e text[]; n integer;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch,'cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 e:=hms_private.website_errors(p_org,p_branch,p_document,false);
 IF cardinality(e)>0 THEN RAISE EXCEPTION 'WEBSITE_VALIDATION: %',array_to_string(e,' '); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_org::text||':'||(p_document->>'kind')||':'||(p_document->>'slug'),0));
 IF EXISTS(SELECT 1 FROM hms.content_entries x WHERE x.organization_id=p_org AND x.id IS DISTINCT FROM p_id AND
  ((x.kind=p_document->>'kind' AND x.slug=p_document->>'slug') OR EXISTS(SELECT 1 FROM hms.website_content_revisions y WHERE y.content_id=x.id AND y.revision=(SELECT max(z.revision) FROM hms.website_content_revisions z WHERE z.content_id=x.id) AND y.document->>'kind'=p_document->>'kind' AND y.document->>'slug'=p_document->>'slug'))) THEN RAISE EXCEPTION 'SLUG_ALREADY_EXISTS'; END IF;
 IF cid IS NULL THEN
  IF p_version<>0 THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  INSERT INTO hms.content_entries(organization_id,kind,slug,title,summary,body,created_by,last_edited_by)
   VALUES(p_org,p_document->>'kind',p_document->>'slug',p_document->>'title',p_document->>'summary',p_document->>'body',auth.uid(),auth.uid()) RETURNING id INTO cid;
  n:=1;
 ELSE
  SELECT * INTO c FROM hms.content_entries WHERE id=cid AND organization_id=p_org FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT * INTO r FROM hms.website_content_revisions WHERE content_id=cid ORDER BY revision DESC LIMIT 1 FOR UPDATE;
  IF r.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF c.kind IS DISTINCT FROM p_document->>'kind' OR (c.slug IS DISTINCT FROM p_document->>'slug' AND c.published_at IS NOT NULL) THEN RAISE EXCEPTION 'CANONICAL_IDENTITY_LOCKED'; END IF;
  IF r.status IN ('published','archived') THEN n:=r.revision+1; ELSE n:=r.revision; END IF;
 END IF;
 IF r.id IS NULL OR r.status IN ('published','archived') THEN
  INSERT INTO hms.website_content_revisions(organization_id,content_id,revision,version,document,created_by,edited_by)
   VALUES(p_org,cid,n,coalesce(r.version,0)+1,p_document,auth.uid(),auth.uid()) RETURNING * INTO r;
 ELSE
  UPDATE hms.website_content_revisions SET document=p_document,status='draft',version=version+1,edited_by=auth.uid(),reviewed_by=NULL,reviewed_at=NULL,review_reference=NULL,review_checks=NULL,updated_at=now() WHERE id=r.id RETURNING * INTO r;
 END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'website.content.draft.'||CASE WHEN p_id IS NULL THEN 'create' ELSE 'save' END||'.r'||r.revision||'.v'||p_version||'-'||r.version,'content',cid);
 RETURN jsonb_build_object('id',cid,'revision',r.revision,'version',r.version);
END; $$;

CREATE FUNCTION hms_private.website_image(p_org uuid,p_id text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('src','/media/approved/'||id||'.webp','width',width,'height',height,'alt',jsonb_build_object('en',alt,'hi',alt_hi),
 'productionApproved',true,'permissionStatus','VERIFIED','privacyStatus','VERIFIED') FROM hms.website_assets WHERE id::text=p_id AND organization_id=p_org AND status='approved';
$$;
CREATE FUNCTION hms_private.website_media_body(p_org uuid,d jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE m jsonb:=d->'media'; result jsonb; radio jsonb:=m->'radio'; en text:=d->>'body'; hi text:=d->>'bodyHi';
BEGIN
 IF radio IS NOT NULL THEN
  en:=en||E'\n\nProgramme: '||coalesce(radio#>>'{programme,en}','')||'. Station: '||coalesce(radio#>>'{station,en}','')||'. Topic: '||coalesce(radio#>>'{topic,en}','')||'. Participants: '||coalesce(radio#>>'{participants,en}','')||'. Scheduled time: '||coalesce(radio#>>'{scheduledTime,en}','');
  hi:=hi||E'\n\nकार्यक्रम: '||coalesce(radio#>>'{programme,hi}','')||'। केंद्र: '||coalesce(radio#>>'{station,hi}','')||'। विषय: '||coalesce(radio#>>'{topic,hi}','')||'। प्रतिभागी: '||coalesce(radio#>>'{participants,hi}','')||'। निर्धारित समय: '||coalesce(radio#>>'{scheduledTime,hi}','');
 END IF;
 result:=jsonb_build_object('mediaVersion',1,'productionApproved',true,'permissionStatus','VERIFIED','privacyStatus','VERIFIED','verificationStatus','VERIFIED','provisional',false,
 'editorial',jsonb_build_object('en',en,'hi',hi),'publisher',m->'publisher','categories',m->'categories','displayOrder',coalesce((d->>'displayOrder')::integer,0),'featured',coalesce((d->>'featured')::boolean,false),'dates',coalesce(m->'dates','[]'),
 'associatedDoctorId',m->>'associatedDoctorId','image',hms_private.website_image(p_org,m->>'imageAssetId'),'social',hms_private.website_image(p_org,m->>'socialAssetId'));
 result:=result||jsonb_build_object('clips',(SELECT coalesce(jsonb_agg((v||jsonb_build_object('image',hms_private.website_image(p_org,v->>'assetId')))-'assetId'),'[]') FROM jsonb_array_elements(coalesce(m->'clips','[]')) v),
 'videos',(SELECT coalesce(jsonb_agg((v-'posterAssetId')||jsonb_build_object('poster',hms_private.website_image(p_org,v->>'posterAssetId'),'productionApproved',true,'permissionStatus','VERIFIED','privacyStatus','VERIFIED','availability','VERIFIED','embeddingPermission','VERIFIED','metadataStatus','VERIFIED')),'[]') FROM jsonb_array_elements(coalesce(m->'videos','[]')) v),
 'sources',(SELECT coalesce(jsonb_agg(v||jsonb_build_object('productionApproved',true,'permissionStatus','VERIFIED','privacyStatus','VERIFIED')),'[]') FROM jsonb_array_elements(coalesce(m->'sources','[]')) v),
 'timeline',(SELECT coalesce(jsonb_agg(v||jsonb_build_object('productionApproved',true)),'[]') FROM jsonb_array_elements(coalesce(m->'timeline','[]')) v),
 'relatedStorySlugs',(SELECT coalesce(jsonb_agg(c.slug),'[]') FROM hms.content_entries c WHERE c.organization_id=p_org AND c.status='published' AND c.id::text IN (SELECT value#>>'{}' FROM jsonb_array_elements(coalesce(m->'relatedIds','[]')))));
 RETURN jsonb_strip_nulls(result);
END; $$;

CREATE FUNCTION public.hms_website_content_transition(p_org uuid,p_branch uuid,p_id uuid,p_version integer,p_action text,p_review jsonb DEFAULT '{}') RETURNS void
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
 ELSIF p_action='approve' AND r.status='medical_review' AND hms_private.website_permission(p_org,p_branch,'cms.review') AND auth.uid() IS DISTINCT FROM r.created_by AND auth.uid() IS DISTINCT FROM r.edited_by THEN
  IF NOT hms_private.website_keys(p_review,ARRAY['reference','editorial','translation','permissions','privacy','consent','institutional','availability','embedding','resolveProvisional']) OR length(trim(coalesce(p_review->>'reference',''))) NOT BETWEEN 5 AND 300 OR p_review->>'editorial' IS DISTINCT FROM 'true' OR (nullif(d->>'bodyHi','') IS NOT NULL AND p_review->>'translation' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'REVIEW_REFERENCE_REQUIRED'; END IF;
  IF media THEN
   FOREACH k IN ARRAY ARRAY['permissions','privacy','consent','institutional'] LOOP IF p_review->>k IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MEDIA_REVIEW_REQUIRED'; END IF; END LOOP;
   IF d#>>'{media,provisional}'='true' AND p_review->>'resolveProvisional' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'PROVISIONAL_REVIEW_REQUIRED'; END IF;
   IF jsonb_array_length(coalesce(d#>'{media,videos}','[]'))>0 AND (p_review->>'availability' IS DISTINCT FROM 'true' OR p_review->>'embedding' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'VIDEO_REVIEW_REQUIRED'; END IF;
  END IF;
  UPDATE hms.website_content_revisions SET status='approved',reviewed_by=auth.uid(),reviewed_at=now(),review_reference=p_review->>'reference',review_checks=p_review,version=version+1,updated_at=now() WHERE id=r.id;
 ELSIF p_action='publish' AND r.status='approved' AND hms_private.website_permission(p_org,p_branch,'cms.publish') AND auth.uid() IS DISTINCT FROM r.created_by AND auth.uid() IS DISTINCT FROM r.edited_by AND auth.uid() IS DISTINCT FROM r.reviewed_by AND r.reviewed_at IS NOT NULL THEN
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

CREATE FUNCTION public.hms_website_dashboard(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT hms_private.website_permission(p_org,p_branch) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT jsonb_build_object('items',(SELECT coalesce(jsonb_agg(q ORDER BY q."updatedAt" DESC),'[]') FROM (
  SELECT c.id,r.status,r.revision,r.version,r.document,r.created_by AS "createdBy",r.edited_by AS "editedBy",r.reviewed_by AS "reviewedBy",r.updated_at AS "updatedAt",r.review_reference AS "reviewReference",(SELECT display_name FROM hms.profiles WHERE user_id=r.reviewed_by) AS "reviewerName",
  (SELECT max(p.revision) FROM hms.website_content_revisions p WHERE p.content_id=c.id AND p.status='published') AS "publishedRevision",
  CASE WHEN nullif(r.document->>'titleHi','') IS NULL OR nullif(r.document->>'bodyHi','') IS NULL THEN 'missing' WHEN r.status='published' THEN 'published' WHEN r.status='approved' THEN 'approved' WHEN r.status='medical_review' THEN 'awaiting_review' ELSE 'draft' END AS "translationStatus"
  FROM hms.content_entries c JOIN LATERAL (SELECT * FROM hms.website_content_revisions z WHERE z.content_id=c.id ORDER BY revision DESC LIMIT 1) r ON true WHERE c.organization_id=p_org ORDER BY r.updated_at DESC LIMIT 500) q),
 'assets',(SELECT coalesce(jsonb_agg(q ORDER BY q.name),'[]') FROM (SELECT a.id,a.category,a.name,a.alt,a.alt_hi AS "altHi",a.source,a.width,a.height,a.bytes,a.status,a.version,a.created_by AS "createdBy",a.reviewed_by AS "reviewedBy",a.review_reference AS "reviewReference",(SELECT display_name FROM hms.profiles WHERE user_id=a.reviewed_by) AS "reviewerName",
  (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'status',c.status)),'[]') FROM hms.content_entries c WHERE c.organization_id=p_org AND EXISTS(SELECT 1 FROM hms.website_asset_usage u JOIN hms.website_content_revisions r ON r.id=u.revision_id AND r.status='published' WHERE u.asset_id=a.id AND u.content_id=c.id)) AS uses FROM hms.website_assets a WHERE a.organization_id=p_org) q),
 'doctors',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'slug',d.public_slug,'name',d.display_name)),'[]') FROM hms.doctors d JOIN hms.doctor_branches b ON b.organization_id=d.organization_id AND b.doctor_id=d.id AND b.branch_id=p_branch AND b.active WHERE d.organization_id=p_org AND d.active AND d.published AND d.profile_verified),
 'departments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name)),'[]') FROM hms.departments WHERE organization_id=p_org AND active),
 'activity',CASE WHEN hms_private.staff_permission(p_org,p_branch,'audit.read') THEN (SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT action,resource_id,occurred_at,actor_user_id FROM hms.audit_logs WHERE organization_id=p_org AND action LIKE 'website.%' ORDER BY occurred_at DESC LIMIT 40) q) ELSE '[]'::jsonb END) INTO result;
 RETURN result||jsonb_build_object('totals',(SELECT jsonb_build_object('total',count(*),'draft',count(*) FILTER(WHERE r.status='draft'),'review',count(*) FILTER(WHERE r.status='medical_review'),'approved',count(*) FILTER(WHERE r.status='approved'),'published',count(*) FILTER(WHERE c.status='published'),'archived',count(*) FILTER(WHERE r.status='archived'),'media',count(*) FILTER(WHERE r.document->>'category'='media-community'),'missingHindi',count(*) FILTER(WHERE nullif(r.document->>'titleHi','') IS NULL OR nullif(r.document->>'bodyHi','') IS NULL)) FROM hms.content_entries c JOIN LATERAL (SELECT status,document FROM hms.website_content_revisions z WHERE z.content_id=c.id ORDER BY revision DESC LIMIT 1) r ON true WHERE c.organization_id=p_org));
END; $$;

-- Retire both legacy CMS writers. They must not bypass revision validation or review.
REVOKE ALL ON FUNCTION public.hms_content_save(uuid,uuid,uuid,text,text,text,text,text,text,text),public.hms_content_transition(uuid,uuid,uuid,text),public.hms_product_content_meta(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated;
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('hms_website_dashboard','hms_website_content_save','hms_website_content_transition') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',f.sig);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',f.sig);
 END LOOP;
END $$;
COMMIT;
