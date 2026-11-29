BEGIN;
-- Phase 1B.4 (defect D-5): audit and security-event integrity, request context, durable denial recording.
-- Specification and coverage matrix: docs/audits/2026-11-28-phase-1b/07-audit-event-architecture-and-coverage-matrix.md
--                                    docs/audits/2026-11-28-phase-1b/08-hash-chain-concurrency-and-checkpoint-verification.md
--
-- WHAT THIS GIVES
--  * Every NEW row of hms.audit_logs and hms.security_events is sealed into a per-organisation, per-stream SHA-256
--    chain (seq, prev_hash, row_hash). Sealing happens in a DEFERRED constraint trigger at COMMIT, so the chain-head
--    row lock is the LAST lock a transaction takes: it can never take part in a deadlock with the booking/payment
--    row locks, and a rolled-back transaction leaves no gap in the chain.
--  * Rows that existed before this migration are NOT rewritten. Each stream commits to them in its genesis hash
--    (row count, highest id, SHA-256 of their canonical serialisation) so later tampering with them is detectable.
--  * Request context: a correlation id for every audited call. A client-supplied x-request-id header (a UUID) is kept
--    as an UNTRUSTED label (request_source='header'); otherwise the database generates one ('generated'). Trusted
--    context is database-derived: session_id from the verified JWT, txid, auth.uid(), organisation and branch.
--  * Denials that survive rollback: functions written in the style of hms_private.deny_response commit the denial row
--    and answer HTTP 403 through PostgREST's response.status instead of raising (a raised exception aborts the
--    transaction and would roll the audit row back). Used here by the audit-reading functions; the portal records
--    denials of every route it serves through hms_v5_record_denial.
--
-- WHAT THIS DOES NOT GIVE (stated in the specification, not hidden)
--  * A database owner/superuser can disable triggers and recompute a whole chain. Detection of that actor needs the
--    checkpoints (hms_v5_audit_checkpoint) to be stored OUTSIDE the database; a local file is not a trust anchor.
--  * Most existing RPCs still RAISE on denial, so a direct RPC denial in them is not recorded in the database.
--  * No retention, purge or legal-hold operation exists or is authorised.

-- ------------------------------------------------------------------------------------------------- columns
ALTER TABLE hms.audit_logs
 ADD COLUMN seq bigint, ADD COLUMN prev_hash bytea, ADD COLUMN row_hash bytea, ADD COLUMN hash_version smallint,
 ADD COLUMN session_id uuid, ADD COLUMN txid bigint, ADD COLUMN request_source text CHECK(request_source IN ('header','generated'));
ALTER TABLE hms.security_events
 ADD COLUMN seq bigint, ADD COLUMN prev_hash bytea, ADD COLUMN row_hash bytea, ADD COLUMN hash_version smallint,
 ADD COLUMN request_id text, ADD COLUMN session_id uuid, ADD COLUMN txid bigint, ADD COLUMN request_source text CHECK(request_source IN ('header','generated'));
CREATE UNIQUE INDEX audit_logs_chain_seq ON hms.audit_logs(organization_id,seq) WHERE seq IS NOT NULL;
CREATE UNIQUE INDEX security_events_chain_seq ON hms.security_events(coalesce(organization_id,'00000000-0000-0000-0000-000000000000'::uuid),seq) WHERE seq IS NOT NULL;
CREATE INDEX audit_logs_actor_result ON hms.audit_logs(actor_user_id,occurred_at) WHERE result<>'success';

CREATE TABLE hms.audit_chain_heads (
 stream text PRIMARY KEY CHECK(stream ~ '^(audit|security):([0-9a-f-]{36}|global)$'),
 organization_id uuid, kind text NOT NULL CHECK(kind IN ('audit','security')),
 last_seq bigint NOT NULL CHECK(last_seq>=0), last_hash bytea NOT NULL, genesis_hash bytea NOT NULL,
 pre_rows bigint NOT NULL DEFAULT 0, pre_max_id bigint NOT NULL DEFAULT 0, pre_digest text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE hms.audit_chain_heads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.audit_chain_heads FROM PUBLIC,anon,authenticated,service_role;

-- ------------------------------------------------------------------------------------ canonical serialisation
-- hash_version 1: row_hash = sha256( prev_hash || utf8( canonical_json ) ), canonical_json = the jsonb text below
-- (jsonb orders keys deterministically; timestamps are UTC, microsecond precision, fixed format).
CREATE FUNCTION hms_private.stream_key(p_kind text,p_org uuid) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT p_kind||':'||coalesce(p_org::text,'global'); $$;
CREATE FUNCTION hms_private.ts_utc(p timestamptz) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT to_char(p AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'); $$;
-- Digest of zero rows (what a stream that started empty commits to).
CREATE FUNCTION hms_private.empty_digest() RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT encode(sha256(convert_to('','UTF8')),'hex'); $$;
CREATE FUNCTION hms_private.genesis_hash(p_stream text,p_rows bigint,p_max bigint,p_digest text) RETURNS bytea LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT sha256(convert_to('hms-chain:v1:genesis:'||p_stream||':'||p_rows::text||':'||p_max::text||':'||p_digest,'UTF8')); $$;
CREATE FUNCTION hms_private.audit_canonical(p_stream text,p_seq bigint,p_id bigint,p_org uuid,p_branch uuid,p_actor uuid,p_action text,p_type text,p_resource uuid,p_result text,p_request text,p_session uuid,p_txid bigint,p_at timestamptz) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('v',1,'stream',p_stream,'seq',p_seq,'id',p_id,'org',p_org,'branch',p_branch,'actor',p_actor,'action',p_action,'type',p_type,
  'resource',p_resource,'result',p_result,'request',p_request,'session',p_session,'txid',p_txid,'at',hms_private.ts_utc(p_at))::text; $$;
CREATE FUNCTION hms_private.security_canonical(p_stream text,p_seq bigint,p_id bigint,p_at timestamptz,p_type text,p_actor uuid,p_target uuid,p_org uuid,p_branch uuid,p_result text,p_corr uuid,p_detail jsonb,p_request text,p_session uuid,p_txid bigint) RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('v',1,'stream',p_stream,'seq',p_seq,'id',p_id,'at',hms_private.ts_utc(p_at),'type',p_type,'actor',p_actor,'target',p_target,'org',p_org,
  'branch',p_branch,'result',p_result,'corr',p_corr,'detail',p_detail,'request',p_request,'session',p_session,'txid',p_txid)::text; $$;
-- Digest of rows that existed before the chain (never rewritten). Used by this migration and by verification.
CREATE FUNCTION hms_private.audit_pre_digest(p_org uuid,p_max_id bigint) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('n',count(*),'max',coalesce(max(id),0),'digest',encode(sha256(convert_to(coalesce(string_agg(
  jsonb_build_array(id,organization_id,branch_id,actor_user_id,action,resource_type,resource_id,request_id,result,hms_private.ts_utc(occurred_at))::text,'|' ORDER BY id),''),'UTF8')),'hex'))
 FROM hms.audit_logs WHERE organization_id=p_org AND id<=p_max_id; $$;
CREATE FUNCTION hms_private.security_pre_digest(p_org uuid,p_max_id bigint) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('n',count(*),'max',coalesce(max(id),0),'digest',encode(sha256(convert_to(coalesce(string_agg(
  jsonb_build_array(id,hms_private.ts_utc(occurred_at),event_type,actor_user_id,target_user_id,organization_id,branch_id,result,correlation_id,detail)::text,'|' ORDER BY id),''),'UTF8')),'hex'))
 FROM hms.security_events WHERE organization_id IS NOT DISTINCT FROM p_org AND id<=p_max_id; $$;

-- ------------------------------------------------------------------------ genesis heads for existing streams
DO $$ DECLARE o record; d jsonb; s text; BEGIN
 FOR o IN SELECT id FROM hms.organizations LOOP
  s:=hms_private.stream_key('audit',o.id);
  d:=hms_private.audit_pre_digest(o.id,9223372036854775807);
  INSERT INTO hms.audit_chain_heads(stream,organization_id,kind,last_seq,last_hash,genesis_hash,pre_rows,pre_max_id,pre_digest)
   VALUES(s,o.id,'audit',0,hms_private.genesis_hash(s,(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest'),hms_private.genesis_hash(s,(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest'),(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest');
  s:=hms_private.stream_key('security',o.id);
  d:=hms_private.security_pre_digest(o.id,9223372036854775807);
  INSERT INTO hms.audit_chain_heads(stream,organization_id,kind,last_seq,last_hash,genesis_hash,pre_rows,pre_max_id,pre_digest)
   VALUES(s,o.id,'security',0,hms_private.genesis_hash(s,(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest'),hms_private.genesis_hash(s,(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest'),(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest');
 END LOOP;
 s:=hms_private.stream_key('security',NULL);
 d:=hms_private.security_pre_digest(NULL,9223372036854775807);
 INSERT INTO hms.audit_chain_heads(stream,organization_id,kind,last_seq,last_hash,genesis_hash,pre_rows,pre_max_id,pre_digest)
  VALUES(s,NULL,'security',0,hms_private.genesis_hash(s,(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest'),hms_private.genesis_hash(s,(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest'),(d->>'n')::bigint,(d->>'max')::bigint,d->>'digest');
END $$;

-- -------------------------------------------------------------------------------------------- request context
-- Correlation id for the current request/transaction. A header value is an UNTRUSTED label chosen by the caller.
CREATE FUNCTION hms_private.request_context() RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE h text; cached text;
BEGIN
 cached:=nullif(current_setting('hms.request_id',true),'');
 IF cached IS NULL THEN
  BEGIN h:=(nullif(current_setting('request.headers',true),'')::jsonb)->>'x-request-id'; EXCEPTION WHEN OTHERS THEN h:=NULL; END;
  IF h ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN cached:='header|'||lower(h);
  ELSE cached:='generated|'||gen_random_uuid()::text; END IF;
  PERFORM set_config('hms.request_id',cached,true); -- transaction-local label only; it is never an authorisation input
 END IF;
 RETURN jsonb_build_object('id',split_part(cached,'|',2),'source',split_part(cached,'|',1));
END; $$;

-- BEFORE INSERT: stamp trusted/derived context, and discard anything a caller put in the chain columns.
CREATE FUNCTION hms_private.chain_context() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb;
BEGIN
 c:=hms_private.request_context();
 NEW.seq:=NULL; NEW.prev_hash:=NULL; NEW.row_hash:=NULL; NEW.hash_version:=NULL;
 NEW.request_id:=c->>'id'; NEW.request_source:=c->>'source';
 NEW.session_id:=hms_private.current_session_id(); NEW.txid:=txid_current();
 RETURN NEW;
END; $$;
CREATE TRIGGER chain_context_audit_logs BEFORE INSERT ON hms.audit_logs FOR EACH ROW EXECUTE FUNCTION hms_private.chain_context();
CREATE TRIGGER chain_context_security_events BEFORE INSERT ON hms.security_events FOR EACH ROW EXECUTE FUNCTION hms_private.chain_context();

-- ------------------------------------------------------------------------------------------------- sealing
-- AFTER INSERT, DEFERRED to commit. Locks every chain head of the organisation in ONE ordered statement, then seals.
CREATE FUNCTION hms_private.seal_chain_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE kind text; mine text; streams text[]; h hms.audit_chain_heads%ROWTYPE; s bigint; canon text; hv bytea;
BEGIN
 IF TG_TABLE_NAME='audit_logs' THEN kind:='audit'; ELSE kind:='security'; END IF;
 mine:=hms_private.stream_key(kind,NEW.organization_id);
 IF NEW.organization_id IS NULL THEN streams:=ARRAY['security:global'];
 ELSE streams:=ARRAY['audit:'||NEW.organization_id::text,'security:'||NEW.organization_id::text,'security:global']; END IF;
 INSERT INTO hms.audit_chain_heads(stream,organization_id,kind,last_seq,last_hash,genesis_hash,pre_digest)
  SELECT x,nullif(split_part(x,':',2),'global')::uuid,split_part(x,':',1),0,g,g,hms_private.empty_digest() FROM unnest(streams) x, LATERAL (SELECT hms_private.genesis_hash(x,0,0,hms_private.empty_digest())) gg(g) ORDER BY x
  ON CONFLICT(stream) DO NOTHING;
 PERFORM 1 FROM hms.audit_chain_heads WHERE stream=ANY(streams) ORDER BY stream FOR UPDATE;
 SELECT * INTO h FROM hms.audit_chain_heads WHERE stream=mine;
 s:=h.last_seq+1;
 IF kind='audit' THEN
  canon:=hms_private.audit_canonical(mine,s,NEW.id,NEW.organization_id,NEW.branch_id,NEW.actor_user_id,NEW.action,NEW.resource_type,NEW.resource_id,NEW.result,NEW.request_id,NEW.session_id,NEW.txid,NEW.occurred_at);
 ELSE
  canon:=hms_private.security_canonical(mine,s,NEW.id,NEW.occurred_at,NEW.event_type,NEW.actor_user_id,NEW.target_user_id,NEW.organization_id,NEW.branch_id,NEW.result,NEW.correlation_id,NEW.detail,NEW.request_id,NEW.session_id,NEW.txid);
 END IF;
 hv:=sha256(h.last_hash||convert_to(canon,'UTF8'));
 IF kind='audit' THEN UPDATE hms.audit_logs SET seq=s,prev_hash=h.last_hash,row_hash=hv,hash_version=1 WHERE id=NEW.id;
 ELSE UPDATE hms.security_events SET seq=s,prev_hash=h.last_hash,row_hash=hv,hash_version=1 WHERE id=NEW.id; END IF;
 UPDATE hms.audit_chain_heads SET last_seq=s,last_hash=hv,updated_at=now() WHERE stream=mine;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER seal_audit_logs AFTER INSERT ON hms.audit_logs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hms_private.seal_chain_row();
CREATE CONSTRAINT TRIGGER seal_security_events AFTER INSERT ON hms.security_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hms_private.seal_chain_row();

-- Immutability for chained tables: the ONLY permitted UPDATE is the one-time seal of an unsealed row (chain columns only).
CREATE FUNCTION hms_private.guard_chained_row() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on %',TG_TABLE_NAME; END IF;
 IF OLD.row_hash IS NOT NULL OR NEW.row_hash IS NULL OR NEW.seq IS NULL OR NEW.prev_hash IS NULL OR NEW.hash_version IS NULL THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: UPDATE is not allowed on %',TG_TABLE_NAME; END IF;
 IF (to_jsonb(NEW)-'seq'-'prev_hash'-'row_hash'-'hash_version') IS DISTINCT FROM (to_jsonb(OLD)-'seq'-'prev_hash'-'row_hash'-'hash_version') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: only the chain columns of an unsealed row may be set'; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER immutable_audit_logs ON hms.audit_logs;
DROP TRIGGER security_events_append_only ON hms.security_events;
CREATE TRIGGER immutable_audit_logs BEFORE UPDATE OR DELETE ON hms.audit_logs FOR EACH ROW EXECUTE FUNCTION hms_private.guard_chained_row();
CREATE TRIGGER immutable_security_events BEFORE UPDATE OR DELETE ON hms.security_events FOR EACH ROW EXECUTE FUNCTION hms_private.guard_chained_row();

-- Heads move forward one step at a time and are never deleted; genesis columns never change.
CREATE FUNCTION hms_private.guard_chain_heads() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: DELETE is not allowed on audit_chain_heads'; END IF;
 IF NEW.last_seq<>OLD.last_seq+1 OR (to_jsonb(NEW)-'last_seq'-'last_hash'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'last_seq'-'last_hash'-'updated_at') THEN RAISE EXCEPTION 'IMMUTABLE_RECORD: a chain head only advances by one'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER immutable_audit_chain_heads BEFORE UPDATE OR DELETE ON hms.audit_chain_heads FOR EACH ROW EXECUTE FUNCTION hms_private.guard_chain_heads();
CREATE TRIGGER no_truncate_audit_chain_heads BEFORE TRUNCATE ON hms.audit_chain_heads FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

-- ------------------------------------------------------------------------------------------ verification
-- Walks one stream in seq order. Returns {ok, rows, headSeq, headHash, reason?, seq?}. Read-only.
CREATE FUNCTION hms_private.verify_stream(p_kind text,p_org uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE st text:=hms_private.stream_key(p_kind,p_org); h hms.audit_chain_heads%ROWTYPE; r record; prev bytea; expect bigint:=1; n bigint:=0; canon text; d jsonb; unsealed bigint;
BEGIN
 SELECT * INTO h FROM hms.audit_chain_heads WHERE stream=st;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'stream',st,'rows',0,'headSeq',0,'note','no chain yet'); END IF;
 IF p_kind='audit' THEN d:=hms_private.audit_pre_digest(p_org,h.pre_max_id); ELSE d:=hms_private.security_pre_digest(p_org,h.pre_max_id); END IF;
 IF (d->>'n')::bigint<>h.pre_rows OR d->>'digest'<>h.pre_digest OR hms_private.genesis_hash(st,h.pre_rows,h.pre_max_id,h.pre_digest)<>h.genesis_hash THEN
  RETURN jsonb_build_object('ok',false,'stream',st,'reason','PRE_CHAIN_ROWS_CHANGED'); END IF;
 prev:=h.genesis_hash;
 IF p_kind='audit' THEN
  SELECT count(*) INTO unsealed FROM hms.audit_logs WHERE organization_id=p_org AND seq IS NULL AND id>h.pre_max_id AND txid IS DISTINCT FROM txid_current();
  IF unsealed>0 THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','UNSEALED_ROWS','count',unsealed); END IF;
  FOR r IN SELECT * FROM hms.audit_logs WHERE organization_id=p_org AND seq IS NOT NULL ORDER BY seq LOOP
   IF r.seq<>expect THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','SEQUENCE_GAP_OR_REORDER','seq',expect); END IF;
   IF r.prev_hash IS DISTINCT FROM prev THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','BROKEN_LINK','seq',r.seq); END IF;
   canon:=hms_private.audit_canonical(st,r.seq,r.id,r.organization_id,r.branch_id,r.actor_user_id,r.action,r.resource_type,r.resource_id,r.result,r.request_id,r.session_id,r.txid,r.occurred_at);
   IF r.hash_version IS DISTINCT FROM 1 OR r.row_hash IS DISTINCT FROM sha256(prev||convert_to(canon,'UTF8')) THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','ROW_CHANGED','seq',r.seq); END IF;
   prev:=r.row_hash; expect:=expect+1; n:=n+1;
  END LOOP;
 ELSE
  SELECT count(*) INTO unsealed FROM hms.security_events WHERE organization_id IS NOT DISTINCT FROM p_org AND seq IS NULL AND id>h.pre_max_id AND txid IS DISTINCT FROM txid_current();
  IF unsealed>0 THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','UNSEALED_ROWS','count',unsealed); END IF;
  FOR r IN SELECT * FROM hms.security_events WHERE organization_id IS NOT DISTINCT FROM p_org AND seq IS NOT NULL ORDER BY seq LOOP
   IF r.seq<>expect THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','SEQUENCE_GAP_OR_REORDER','seq',expect); END IF;
   IF r.prev_hash IS DISTINCT FROM prev THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','BROKEN_LINK','seq',r.seq); END IF;
   canon:=hms_private.security_canonical(st,r.seq,r.id,r.occurred_at,r.event_type,r.actor_user_id,r.target_user_id,r.organization_id,r.branch_id,r.result,r.correlation_id,r.detail,r.request_id,r.session_id,r.txid);
   IF r.hash_version IS DISTINCT FROM 1 OR r.row_hash IS DISTINCT FROM sha256(prev||convert_to(canon,'UTF8')) THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','ROW_CHANGED','seq',r.seq); END IF;
   prev:=r.row_hash; expect:=expect+1; n:=n+1;
  END LOOP;
 END IF;
 IF h.last_seq<>n OR h.last_hash<>prev THEN RETURN jsonb_build_object('ok',false,'stream',st,'reason','HEAD_MISMATCH_ROWS_REMOVED_OR_ADDED','seq',n+1); END IF;
 RETURN jsonb_build_object('ok',true,'stream',st,'rows',n,'headSeq',h.last_seq,'headHash',encode(h.last_hash,'hex'));
END; $$;

-- Compares externally held checkpoints with the chain: a checkpoint is (stream, seq, hash). Detects truncation
-- (head behind the checkpoint) and rewriting (the row at that seq no longer has that hash).
CREATE FUNCTION hms_private.verify_checkpoints(p_org uuid,p_checkpoints jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb; st text; sq bigint; hx text; got bytea; h hms.audit_chain_heads%ROWTYPE; out jsonb:='[]'::jsonb; verdict text;
BEGIN
 IF p_checkpoints IS NULL OR jsonb_typeof(p_checkpoints)<>'array' THEN RETURN out; END IF;
 FOR c IN SELECT * FROM jsonb_array_elements(p_checkpoints) LOOP
  st:=c->>'stream'; sq:=(c->>'seq')::bigint; hx:=c->>'hash'; verdict:='ok';
  IF st IS NULL OR sq IS NULL OR hx IS NULL OR st<>ALL(ARRAY[hms_private.stream_key('audit',p_org),hms_private.stream_key('security',p_org),hms_private.stream_key('security',NULL)]) THEN verdict:='INVALID_CHECKPOINT';
  ELSE
   SELECT * INTO h FROM hms.audit_chain_heads WHERE stream=st;
   IF NOT FOUND OR h.last_seq<sq THEN verdict:='TRUNCATED_OR_MISSING';
   ELSIF sq=0 THEN IF h.genesis_hash<>decode(hx,'hex') THEN verdict:='GENESIS_CHANGED'; END IF;
   ELSE
    IF split_part(st,':',1)='audit' THEN SELECT row_hash INTO got FROM hms.audit_logs WHERE organization_id=p_org AND seq=sq;
    ELSE SELECT row_hash INTO got FROM hms.security_events WHERE organization_id IS NOT DISTINCT FROM nullif(split_part(st,':',2),'global')::uuid AND seq=sq; END IF;
    IF got IS NULL OR got<>decode(hx,'hex') THEN verdict:='REWRITTEN'; END IF;
   END IF;
  END IF;
  out:=out||jsonb_build_array(jsonb_build_object('stream',st,'seq',sq,'result',verdict));
 END LOOP;
 RETURN out;
END; $$;

-- ------------------------------------------------------------------------------------- denials that commit
-- Records a denial and answers HTTP 403 (PostgREST response.status) WITHOUT raising, so the row survives. Throttled
-- per actor so the denial path cannot be used to fill the audit log.
CREATE FUNCTION hms_private.deny_response(p_org uuid,p_branch uuid,p_action text,p_type text,p_resource uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE br uuid; recent bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('hms-deny:'||coalesce(auth.uid()::text,'anon'),0)); -- makes the throttle exact under parallel denials
 SELECT count(*) INTO recent FROM hms.audit_logs WHERE actor_user_id=auth.uid() AND result='denied' AND occurred_at>now()-interval '1 minute';
 IF recent<30 THEN
  IF p_org IS NOT NULL AND EXISTS(SELECT 1 FROM hms.organizations WHERE id=p_org) THEN
   IF p_branch IS NOT NULL AND EXISTS(SELECT 1 FROM hms.branches WHERE id=p_branch AND organization_id=p_org) THEN br:=p_branch; END IF;
   INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(p_org,br,auth.uid(),p_action,p_type,p_resource,'denied');
  ELSE
   INSERT INTO hms.security_events(event_type,actor_user_id,result,detail) VALUES('access.denied',auth.uid(),'denied',jsonb_build_object('action',p_action));
  END IF;
 END IF;
 PERFORM set_config('response.status','403',true);
 RETURN jsonb_build_object('message','FORBIDDEN','code','42501','details',NULL,'hint',NULL);
END; $$;

-- Service-only: the portal reports a denial it just served (it knows the verified user; the database validates ids).
CREATE FUNCTION public.hms_v5_record_denial(p_actor uuid,p_org uuid,p_branch uuid,p_action text,p_code text,p_correlation uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a uuid; o uuid; b uuid; recent bigint;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('hms-deny:'||coalesce(p_actor::text,'anon'),0));
 IF p_action IS NULL OR p_action !~ '^[a-z0-9_./-]{1,80}$' OR p_code IS NULL OR p_code !~ '^[A-Z_]{1,40}$' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT id INTO a FROM auth.users WHERE id=p_actor;
 SELECT id INTO o FROM hms.organizations WHERE id=p_org;
 -- The organisation comes from the verified actor's own membership when the caller did not name one: derived, not supplied.
 IF o IS NULL AND a IS NOT NULL THEN SELECT m.organization_id INTO o FROM hms.memberships m WHERE m.user_id=a ORDER BY m.organization_id LIMIT 1; END IF;
 IF o IS NOT NULL AND p_branch IS NOT NULL THEN SELECT id INTO b FROM hms.branches WHERE id=p_branch AND organization_id=o; END IF;
 SELECT count(*) INTO recent FROM hms.security_events WHERE event_type='access.denied' AND actor_user_id IS NOT DISTINCT FROM a AND occurred_at>now()-interval '1 minute';
 IF recent>=60 THEN RETURN; END IF; -- throttle: a flood of denials cannot fill the stream
 PERFORM hms_private.sec_event('access.denied',a,NULL,o,b,'denied',p_correlation,jsonb_build_object('surface','portal','action',p_action,'reason',p_code));
END; $$;

-- ------------------------------------------------------------------------------------- audit reading functions
-- Replaces the 008 reader: same output, but a denial is recorded and answered with 403 instead of being rolled back.
CREATE OR REPLACE FUNCTION public.hms_staff_audit(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'audit.read') THEN RETURN hms_private.deny_response(p_org,p_branch,'audit.read.denied','audit',NULL); END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY occurred_at DESC),'[]'::jsonb) FROM (SELECT action,resource_type,resource_id,result,occurred_at FROM hms.audit_logs WHERE organization_id=p_org AND branch_id=p_branch ORDER BY occurred_at DESC LIMIT 100) q);
END; $$;

-- Paged, with actor names. Includes organisation-level rows that have no branch (for example a patient's own reads).
-- Contains no clinical text: audit rows hold identifiers and outcomes only.
CREATE FUNCTION public.hms_v5_audit_list(p_org uuid,p_branch uuid,p_before_id bigint DEFAULT NULL,p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'audit.read') THEN RETURN hms_private.deny_response(p_org,p_branch,'audit.read.denied','audit',NULL); END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN p_limit:=100; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'audit.read','audit',NULL);
 RETURN jsonb_build_object('rows',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id DESC),'[]'::jsonb) FROM (
   SELECT a.id,a.seq,a.occurred_at AS "occurredAt",a.action,a.resource_type AS "resourceType",a.resource_id AS "resourceId",a.result,a.request_id AS "requestId",
    a.branch_id AS "branchId",coalesce(p.display_name,(SELECT 'system' WHERE a.actor_user_id IS NULL),'patient or external account') AS "actor"
   FROM hms.audit_logs a LEFT JOIN hms.profiles p ON p.user_id=a.actor_user_id
   WHERE a.organization_id=p_org AND (a.branch_id=p_branch OR a.branch_id IS NULL) AND (p_before_id IS NULL OR a.id<p_before_id)
   ORDER BY a.id DESC LIMIT p_limit) q));
END; $$;

CREATE FUNCTION public.hms_v5_audit_checkpoint(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'audit.read') THEN RETURN hms_private.deny_response(p_org,p_branch,'audit.checkpoint.denied','audit',NULL); END IF;
 PERFORM hms_private.sec_event('audit.checkpoint_exported',auth.uid(),NULL,p_org,p_branch,'success',NULL);
 RETURN jsonb_build_object('version',1,'takenAt',now(),'organization',p_org,'streams',(SELECT coalesce(jsonb_agg(jsonb_build_object('stream',stream,'seq',last_seq,'hash',encode(last_hash,'hex'),'genesis',encode(genesis_hash,'hex')) ORDER BY stream),'[]'::jsonb)
  FROM hms.audit_chain_heads WHERE stream IN (hms_private.stream_key('audit',p_org),hms_private.stream_key('security',p_org),hms_private.stream_key('security',NULL))));
END; $$;

CREATE FUNCTION public.hms_v5_audit_verify(p_org uuid,p_branch uuid,p_checkpoints jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a jsonb; s jsonb; g jsonb; c jsonb;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'audit.read') THEN RETURN hms_private.deny_response(p_org,p_branch,'audit.verify.denied','audit',NULL); END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'audit.verify','audit',NULL);
 a:=hms_private.verify_stream('audit',p_org); s:=hms_private.verify_stream('security',p_org); g:=hms_private.verify_stream('security',NULL);
 c:=hms_private.verify_checkpoints(p_org,p_checkpoints);
 RETURN jsonb_build_object('ok',(a->>'ok')::boolean AND (s->>'ok')::boolean AND (g->>'ok')::boolean AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(c) e WHERE e->>'result'<>'ok'),
  'audit',a,'security',s,'global',g,'checkpoints',c);
END; $$;

-- --------------------------------------------------------------------------------------------- grants
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.hms_v5_audit_list(uuid,uuid,bigint,integer),public.hms_v5_audit_checkpoint(uuid,uuid),public.hms_v5_audit_verify(uuid,uuid,jsonb),public.hms_v5_record_denial(uuid,uuid,uuid,text,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.hms_v5_audit_list(uuid,uuid,bigint,integer),public.hms_v5_audit_checkpoint(uuid,uuid),public.hms_v5_audit_verify(uuid,uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hms_v5_record_denial(uuid,uuid,uuid,text,text,uuid) TO service_role;
COMMIT;
