-- Synthetic author/reviewer/publisher identities for the owned disposable database only.
INSERT INTO hms.organizations(id,slug,name) VALUES
 ('70000000-0000-4000-8000-000000000001','phase7-synthetic','Synthetic CMS review'),
 ('70000000-0000-4000-8000-000000000002','phase7-other','Other synthetic organization');
INSERT INTO hms.branches(id,organization_id,code,name) VALUES
 ('70000000-0000-4000-8000-000000000011','70000000-0000-4000-8000-000000000001','MAIN','Synthetic main'),
 ('70000000-0000-4000-8000-000000000012','70000000-0000-4000-8000-000000000002','MAIN','Other main');
DO $$ DECLARE n integer; uid uuid; mid uuid; fid uuid; sid uuid; role text; BEGIN
 FOR n IN 1..5 LOOP
  uid:=('70000000-0000-4000-8000-'||lpad((100+n)::text,12,'0'))::uuid;
  mid:=('70000000-0000-4000-8000-'||lpad((400+n)::text,12,'0'))::uuid;
  fid:=('70000000-0000-4000-8000-'||lpad((300+n)::text,12,'0'))::uuid;
  sid:=('70000000-0000-4000-8000-'||lpad((200+n)::text,12,'0'))::uuid;
  INSERT INTO auth.users(id,email) VALUES(uid,'phase7-fixture-'||n||'@example.invalid');
  INSERT INTO hms.profiles(user_id,display_name) VALUES(uid,CASE n WHEN 1 THEN 'Synthetic editor' WHEN 2 THEN 'Synthetic medical reviewer' WHEN 3 THEN 'Synthetic publisher' WHEN 4 THEN 'Synthetic outsider' ELSE 'Synthetic mixed-permission actor' END);
  INSERT INTO auth.mfa_factors(id,user_id,status) VALUES(fid,uid,'verified');
  INSERT INTO auth.sessions(id,user_id,aal,factor_id,not_after) VALUES(sid,uid,'aal2',fid,now()+interval '2 days');
  INSERT INTO auth.mfa_amr_claims VALUES(sid,'totp',now());
  IF n<>4 THEN
   role:=CASE n WHEN 1 THEN 'content_manager' WHEN 2 THEN 'doctor' WHEN 3 THEN 'super_admin' ELSE 'content_manager' END;
   INSERT INTO hms.memberships(id,organization_id,user_id) VALUES(mid,'70000000-0000-4000-8000-000000000001',uid);
   INSERT INTO hms.membership_branches VALUES('70000000-0000-4000-8000-000000000001',mid,'70000000-0000-4000-8000-000000000011');
   INSERT INTO hms.user_roles VALUES('70000000-0000-4000-8000-000000000001',mid,'70000000-0000-4000-8000-000000000011',role);
   INSERT INTO hms.staff_onboarding(organization_id,branch_id,membership_id,user_id,state,source,planned_role,approved_factor_ids)
    VALUES('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000011',mid,uid,'active','owner_attestation',role,ARRAY[fid]);
   IF n=5 THEN INSERT INTO hms.user_roles VALUES('70000000-0000-4000-8000-000000000001',mid,'70000000-0000-4000-8000-000000000011','doctor'),('70000000-0000-4000-8000-000000000001',mid,'70000000-0000-4000-8000-000000000011','super_admin'); END IF;
  END IF;
 END LOOP;
END $$;
CREATE SCHEMA phase7_test;
CREATE TABLE phase7_test.marker(note text);
INSERT INTO phase7_test.marker VALUES('Owned disposable CMS contracts; no patients or operational doctors created.');
