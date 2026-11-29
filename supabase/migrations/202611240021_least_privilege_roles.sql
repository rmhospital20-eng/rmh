BEGIN;
-- Phase 1B.2: least-privilege role policy (ADR report 3, defect D-1). Append-only, backward compatible:
--  * super_admin loses patients.demographics.read (D-1) and cms.manage (no content authoring);
--  * nurse can no longer be provisioned (invitation, approval, generic role assignment); the role key and any existing
--    nurse accounts remain, so nothing existing breaks and the restriction is enforced in SQL, not only in the UI;
--  * content authoring, medical review and publishing stay three separate permissions and a person cannot pass
--    their own content through the next step (created_by / last_edited_by recorded, compared on approve and publish);
--  * a narrow 'records_custodian' role/permission is created for Phase 1B.5. It is assigned to nobody here and can only
--    be given, through the generic function, to an existing doctor.
-- Existing rows are not modified except the two role_permissions deletions above.

DELETE FROM hms.role_permissions WHERE role_key='super_admin' AND permission_key IN ('patients.demographics.read','cms.manage');

INSERT INTO hms.permissions(key,description) VALUES('records.custodian','Approve, renew and revoke chart-sharing care relationships (medical-records custodian)');
INSERT INTO hms.roles(key,label,description) VALUES('records_custodian','Medical-records custodian','Care-relationship approval and revocation; assigned to a designated doctor only');
INSERT INTO hms.role_permissions(role_key,permission_key) VALUES('records_custodian','records.custodian');

ALTER TABLE hms.content_entries ADD COLUMN created_by uuid, ADD COLUMN last_edited_by uuid;

-- ---------------------------------------------------------------------------------------------- content workflow
CREATE OR REPLACE FUNCTION public.hms_content_save(p_org uuid,p_branch uuid,p_id uuid,p_kind text,p_slug text,p_title text,p_summary text,p_body text,p_seo_title text,p_seo_description text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE cid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'cms.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_kind NOT IN ('page','service','article','faq','landing') OR p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(p_slug)>80 OR p_title IS NULL OR length(trim(p_title)) NOT BETWEEN 2 AND 160 OR p_body IS NULL OR length(trim(p_body)) NOT BETWEEN 1 AND 20000 OR length(coalesce(p_summary,''))>400 OR length(coalesce(p_seo_title,''))>100 OR length(coalesce(p_seo_description,''))>200 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_id IS NULL THEN
  INSERT INTO hms.content_entries(organization_id,kind,slug,title,summary,body,seo_title,seo_description,created_by,last_edited_by) VALUES(p_org,p_kind,p_slug,trim(p_title),p_summary,p_body,p_seo_title,p_seo_description,auth.uid(),auth.uid()) RETURNING id INTO cid;
 ELSE
  UPDATE hms.content_entries SET kind=p_kind,slug=p_slug,title=trim(p_title),summary=p_summary,body=p_body,seo_title=p_seo_title,seo_description=p_seo_description,updated_at=now(),last_edited_by=auth.uid() WHERE id=p_id AND organization_id=p_org AND status='draft' RETURNING id INTO cid;
  IF cid IS NULL THEN RAISE EXCEPTION 'CONTENT_LOCKED'; END IF;
 END IF;
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(p_org,p_branch,auth.uid(),'content.save','content',cid,'success');
 RETURN cid;
END; $$;

CREATE OR REPLACE FUNCTION public.hms_content_transition(p_org uuid,p_branch uuid,p_id uuid,p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c hms.content_entries%ROWTYPE; allowed boolean:=false; author boolean;
BEGIN
 SELECT * INTO c FROM hms.content_entries WHERE id=p_id AND organization_id=p_org FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 author:=auth.uid() IN (c.created_by,c.last_edited_by);
 IF c.status='draft' AND p_status='medical_review' THEN allowed:=hms_private.staff_permission(p_org,p_branch,'cms.manage');
 -- Medical review: the reviewer must not be the person who wrote or last edited the text.
 ELSIF c.status='medical_review' AND p_status IN ('approved','draft') THEN allowed:=hms_private.staff_permission(p_org,p_branch,'cms.review') AND NOT author;
 -- Publishing: the publisher must not be the author either; approval and publication are separate acts.
 ELSIF c.status='approved' AND p_status='published' THEN allowed:=hms_private.staff_permission(p_org,p_branch,'cms.publish') AND NOT author;
 ELSIF c.status='published' AND p_status='archived' THEN allowed:=hms_private.staff_permission(p_org,p_branch,'cms.publish');
 ELSIF c.status='archived' AND p_status='draft' THEN allowed:=hms_private.staff_permission(p_org,p_branch,'cms.manage'); END IF;
 IF NOT allowed THEN RAISE EXCEPTION 'FORBIDDEN_OR_INVALID_TRANSITION'; END IF;
 UPDATE hms.content_entries SET status=p_status,updated_at=now(),
  reviewed_by=CASE WHEN p_status='approved' THEN auth.uid() WHEN p_status='draft' THEN NULL ELSE reviewed_by END,
  reviewed_at=CASE WHEN p_status='approved' THEN now() WHEN p_status='draft' THEN NULL ELSE reviewed_at END,
  published_at=CASE WHEN p_status='published' THEN now() WHEN p_status='draft' THEN NULL ELSE published_at END WHERE id=p_id;
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(p_org,p_branch,auth.uid(),'content.'||p_status,'content',p_id,'success');
END; $$;

-- ---------------------------------------------------------------------------------------------- nurse disabled
DROP FUNCTION public.hms_v5_invite_staff(uuid,uuid,text,text,uuid);
CREATE FUNCTION public.hms_v5_invite_staff(p_grant uuid,p_user uuid,p_name text,p_role text,p_correlation uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g hms.operation_grants%ROWTYPE; mid uuid; oid uuid;
BEGIN
 g:=hms_private.consume_grant(p_grant,'staff.invite');
 -- Nurse workflow is deferred (ADR): not provisionable. Administrator and doctor accounts are not created by invitation.
 IF p_user IS NULL OR g.user_id=p_user OR p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 100
  OR p_role IS NULL OR p_role NOT IN ('receptionist','billing','content_manager') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF EXISTS(SELECT 1 FROM hms.memberships WHERE user_id=p_user) THEN RAISE EXCEPTION 'EXISTING_MEMBERSHIP'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.branches WHERE id=g.branch_id AND organization_id=g.organization_id AND active) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 INSERT INTO hms.profiles(user_id,display_name) VALUES(p_user,trim(p_name)) ON CONFLICT(user_id) DO NOTHING;
 INSERT INTO hms.memberships(organization_id,user_id,active) VALUES(g.organization_id,p_user,false) RETURNING id INTO mid;
 INSERT INTO hms.membership_branches VALUES(g.organization_id,mid,g.branch_id);
 INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,planned_role,invited_by,invite_expires_at)
  VALUES(g.organization_id,g.branch_id,mid,p_user,'invited',p_role,g.user_id,now()+make_interval(hours=>hms_private.policy_value(g.organization_id,'invite_ttl_hours'))) RETURNING id INTO oid;
 PERFORM hms_private.sec_event('onboarding.invited',g.user_id,p_user,g.organization_id,g.branch_id,'success',p_correlation,jsonb_build_object('role',p_role));
 RETURN oid;
END; $$;

-- An invitation created before this migration for a nurse cannot be approved into the disabled role.
CREATE OR REPLACE FUNCTION public.hms_v5_onboarding_approve(p_id uuid,p_correlation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o hms.staff_onboarding%ROWTYPE;
BEGIN
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id;
 IF NOT FOUND OR NOT hms_private.staff_permission(o.organization_id,o.branch_id,'users.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF auth.uid() IN (o.invited_by,o.user_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO o FROM hms.staff_onboarding WHERE id=p_id FOR UPDATE;
 IF o.state<>'confirmed' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF o.invite_expires_at<=now() THEN RAISE EXCEPTION 'INVITATION_EXPIRED'; END IF;
 IF o.planned_role IS NOT NULL AND o.planned_role NOT IN ('receptionist','billing','content_manager') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF hms_private.verified_factor_ids(o.user_id)<>o.confirmed_factor_ids THEN RAISE EXCEPTION 'FACTOR_CHANGED'; END IF;
 UPDATE hms.staff_onboarding SET state='active',approved_by=auth.uid(),approved_at=now(),approved_factor_ids=o.confirmed_factor_ids,updated_at=now() WHERE id=o.id;
 UPDATE hms.memberships SET active=true WHERE id=o.membership_id;
 IF o.planned_role IS NOT NULL THEN INSERT INTO hms.user_roles VALUES(o.organization_id,o.membership_id,o.branch_id,o.planned_role) ON CONFLICT DO NOTHING; END IF;
 DELETE FROM auth.sessions WHERE user_id=o.user_id;
 PERFORM hms_private.sec_event('onboarding.approved',auth.uid(),o.user_id,o.organization_id,o.branch_id,'success',p_correlation,jsonb_build_object('role',o.planned_role));
 RETURN jsonb_build_object('ok',true,'userId',o.user_id);
END; $$;

-- ------------------------------------------------------------------------- generic role assignment (hardened again)
-- Adds to the 020 version: no NEW nurse assignment; records_custodian only to an existing doctor of the branch;
-- content authoring (content_manager) and medical review (doctor) cannot be held by the same person.
CREATE OR REPLACE FUNCTION public.hms_v3_roles(p_org uuid,p_branch uuid,p_member uuid,p_roles text[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE target hms.memberships%ROWTYPE; role text; removed boolean; ev text:='staff.role_changed';
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'roles.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.admin_lock(p_org);
 PERFORM pg_advisory_xact_lock(hashtextextended(p_branch::text,0));
 SELECT * INTO target FROM hms.memberships WHERE organization_id=p_org AND id=p_member AND active FOR UPDATE;
 IF NOT FOUND OR target.user_id=auth.uid() OR NOT EXISTS(SELECT 1 FROM hms.membership_branches WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch)
  OR NOT hms_private.user_onboarding_active(target.user_id,p_org) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_roles IS NULL OR cardinality(p_roles)>6 OR EXISTS(SELECT 1 FROM unnest(p_roles) r(k) WHERE k IS NULL OR NOT EXISTS(SELECT 1 FROM hms.roles WHERE key=k)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF 'super_admin'=ANY(p_roles) <> EXISTS(SELECT 1 FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch AND role_key='super_admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF 'nurse'=ANY(p_roles) AND NOT EXISTS(SELECT 1 FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch AND role_key='nurse') THEN RAISE EXCEPTION 'ROLE_DISABLED'; END IF;
 IF 'content_manager'=ANY(p_roles) AND 'doctor'=ANY(p_roles) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF ('doctor'=ANY(p_roles) OR 'records_custodian'=ANY(p_roles)) AND NOT EXISTS(SELECT 1 FROM hms.doctors d JOIN hms.doctor_branches db ON db.doctor_id=d.id WHERE d.organization_id=p_org AND d.membership_id=p_member AND d.active AND db.branch_id=p_branch AND db.active) THEN RAISE EXCEPTION 'DOCTOR_PROFILE_REQUIRED'; END IF;
 IF 'records_custodian'=ANY(p_roles) AND NOT ('doctor'=ANY(p_roles)) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 removed:=EXISTS(SELECT 1 FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch AND NOT (role_key=ANY(p_roles)));
 DELETE FROM hms.user_roles WHERE organization_id=p_org AND membership_id=p_member AND branch_id=p_branch;
 FOREACH role IN ARRAY p_roles LOOP INSERT INTO hms.user_roles VALUES(p_org,p_member,p_branch,role) ON CONFLICT DO NOTHING; END LOOP;
 IF removed THEN DELETE FROM auth.sessions WHERE user_id=target.user_id; ev:='staff.role_removed'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'team.roles.change','membership',p_member);
 PERFORM hms_private.sec_event(ev,auth.uid(),target.user_id,p_org,p_branch,'success',NULL);
END; $$;

-- ---------------------------------------------------------------------------------------------- grants
REVOKE ALL ON FUNCTION public.hms_v5_invite_staff(uuid,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v5_invite_staff(uuid,uuid,text,text,uuid) TO service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
