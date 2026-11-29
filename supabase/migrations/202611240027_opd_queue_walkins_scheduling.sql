BEGIN;
-- Phase 2 (part 2): walk-in visits (D-10), the unified OPD queue with doctor-scoped daily tokens, queue operations,
-- follow-up booking, and scheduling rules (breaks, holidays, capacity, booking cut-offs). Append-only; 001-026 untouched.
--
-- Design notes
--  * A walk-in is a normal appointment (source 'walk_in') anchored to an internal, non-bookable slot row (kind 'walk_in',
--    enabled=false) so every existing appointment query keeps working. Anchors are never offered online and never take part in
--    the double-booking exclusion; they exist only so the appointment has a time and a doctor.
--  * Queue state is separate from appointment state and from payment state. The appointment says whether the visit is
--    confirmed / checked in / in consultation / completed; the queue entry says where the person is in the doctor's line.

-- =============================================================================================== settings and tables
ALTER TABLE hms.hospital_settings
 ADD COLUMN walkin_enabled boolean NOT NULL DEFAULT true,
 ADD COLUMN walkin_daily_limit integer NOT NULL DEFAULT 20 CHECK(walkin_daily_limit BETWEEN 0 AND 500),
 ADD COLUMN same_day_booking boolean NOT NULL DEFAULT true,
 ADD COLUMN booking_cutoff_minutes integer NOT NULL DEFAULT 60 CHECK(booking_cutoff_minutes BETWEEN 0 AND 1440),
 ADD COLUMN max_advance_days integer NOT NULL DEFAULT 30 CHECK(max_advance_days BETWEEN 1 AND 180),
 ADD COLUMN followup_window_days integer NOT NULL DEFAULT 7 CHECK(followup_window_days BETWEEN 0 AND 90),
 ADD COLUMN queue_ordering text NOT NULL DEFAULT 'earlier_of' CHECK(queue_ordering IN ('check_in_time','appointment_time','earlier_of'));
ALTER TABLE hms.doctor_branches
 ADD COLUMN daily_limit integer CHECK(daily_limit IS NULL OR daily_limit BETWEEN 1 AND 500),
 ADD COLUMN walkin_limit integer CHECK(walkin_limit IS NULL OR walkin_limit BETWEEN 0 AND 500);

CREATE TABLE hms.doctor_breaks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, doctor_id uuid NOT NULL,
 weekday smallint NOT NULL CHECK(weekday BETWEEN 0 AND 6), start_local time NOT NULL, end_local time NOT NULL, label text CHECK(label IS NULL OR length(label)<=60),
 CHECK(start_local<end_local), FOREIGN KEY(organization_id,doctor_id,branch_id) REFERENCES hms.doctor_branches(organization_id,doctor_id,branch_id)
);
CREATE TABLE hms.branch_holidays (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, on_date date NOT NULL, label text NOT NULL CHECK(length(label) BETWEEN 2 AND 80),
 UNIQUE(organization_id,branch_id,on_date), FOREIGN KEY(organization_id,branch_id) REFERENCES hms.branches(organization_id,id)
);
ALTER TABLE hms.doctor_breaks ENABLE ROW LEVEL SECURITY; ALTER TABLE hms.branch_holidays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.doctor_breaks,hms.branch_holidays FROM PUBLIC,anon,authenticated,service_role;

-- Walk-in anchor slots may overlap each other and scheduled slots: relax the exclusion to bookable slots only.
ALTER TABLE hms.appointment_slots ADD COLUMN kind text NOT NULL DEFAULT 'bookable' CHECK(kind IN ('bookable','walk_in'));
DO $$ DECLARE c text; BEGIN
 SELECT conname INTO c FROM pg_constraint WHERE conrelid='hms.appointment_slots'::regclass AND contype='x';
 IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE hms.appointment_slots DROP CONSTRAINT %I',c); END IF;
END $$;
ALTER TABLE hms.appointment_slots ADD CONSTRAINT appointment_slots_no_overlap EXCLUDE USING gist (organization_id WITH =, doctor_id WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE (kind='bookable');

-- ---------------------------------------------------------------------------------------------------- queue
CREATE TABLE hms.doctor_token_counters (
 organization_id uuid NOT NULL, branch_id uuid NOT NULL, doctor_id uuid NOT NULL, service_date date NOT NULL, last_token integer NOT NULL DEFAULT 0,
 PRIMARY KEY(organization_id,branch_id,doctor_id,service_date)
);
CREATE TABLE hms.queue_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL, appointment_id uuid NOT NULL UNIQUE REFERENCES hms.appointments(id),
 doctor_id uuid NOT NULL, service_date date NOT NULL, token integer NOT NULL CHECK(token>0),
 state text NOT NULL CHECK(state IN ('expected','checked_in','waiting','called','in_consultation','completed','skipped','requeued','no_show','cancelled')),
 source text NOT NULL, priority smallint NOT NULL DEFAULT 0 CHECK(priority BETWEEN 0 AND 2), priority_reason text CHECK(priority_reason IS NULL OR length(priority_reason) BETWEEN 3 AND 200), priority_by uuid REFERENCES auth.users(id),
 entered_at timestamptz NOT NULL DEFAULT now(), sort_at timestamptz NOT NULL DEFAULT now(), called_at timestamptz, started_at timestamptz, completed_at timestamptz, call_count integer NOT NULL DEFAULT 0,
 UNIQUE(organization_id,branch_id,doctor_id,service_date,token)
);
CREATE INDEX queue_entries_line ON hms.queue_entries(organization_id,branch_id,doctor_id,service_date,state,priority DESC,sort_at);
CREATE TABLE hms.queue_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, entry_id uuid NOT NULL REFERENCES hms.queue_entries(id), organization_id uuid NOT NULL,
 event text NOT NULL, from_state text, to_state text, actor_user_id uuid, reason text CHECK(reason IS NULL OR length(reason)<=200), token integer, occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX queue_events_entry ON hms.queue_events(entry_id,id);
ALTER TABLE hms.doctor_token_counters ENABLE ROW LEVEL SECURITY; ALTER TABLE hms.queue_entries ENABLE ROW LEVEL SECURITY; ALTER TABLE hms.queue_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON hms.doctor_token_counters,hms.queue_entries,hms.queue_events FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER immutable_queue_events BEFORE UPDATE OR DELETE ON hms.queue_events FOR EACH ROW EXECUTE FUNCTION hms_private.deny_change();
CREATE TRIGGER no_truncate_queue_events BEFORE TRUNCATE ON hms.queue_events FOR EACH STATEMENT EXECUTE FUNCTION hms_private.deny_truncate();

-- Tokens are per DOCTOR per hospital-local date (the branch timezone, Asia/Kolkata unless configured otherwise).
DROP INDEX hms.hms_queue_unique;
CREATE UNIQUE INDEX hms_queue_unique ON hms.appointments(organization_id,branch_id,doctor_id,queue_day,queue_token) WHERE queue_token IS NOT NULL;
CREATE OR REPLACE FUNCTION hms_private.v3_queue_token() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE tz text;
BEGIN
 IF NEW.status='checked_in' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.queue_token IS NULL THEN
  SELECT timezone INTO tz FROM hms.branches WHERE id=NEW.branch_id;
  NEW.queue_day:=(now() AT TIME ZONE tz)::date; NEW.checked_in_at:=now();
  INSERT INTO hms.doctor_token_counters(organization_id,branch_id,doctor_id,service_date,last_token) VALUES(NEW.organization_id,NEW.branch_id,NEW.doctor_id,NEW.queue_day,1)
   ON CONFLICT(organization_id,branch_id,doctor_id,service_date) DO UPDATE SET last_token=hms.doctor_token_counters.last_token+1 RETURNING last_token INTO NEW.queue_token;
 END IF; RETURN NEW;
END; $$;

CREATE FUNCTION hms_private.queue_log(p_entry uuid,p_event text,p_from text,p_to text,p_actor uuid,p_reason text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 INSERT INTO hms.queue_events(entry_id,organization_id,event,from_state,to_state,actor_user_id,reason,token) SELECT id,organization_id,p_event,p_from,p_to,p_actor,p_reason,token FROM hms.queue_entries WHERE id=p_entry; $$;

-- Keeps the queue in step with the appointment: check-in creates the entry; consultation, completion, no-show and
-- cancellation move it. Queue-only states (called, skipped, requeued) are set by the queue functions below.
CREATE FUNCTION hms_private.queue_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE hs hms.hospital_settings%ROWTYPE; st timestamptz; srt timestamptz; eid uuid; ns text; old text;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 IF NEW.status='checked_in' AND NEW.queue_token IS NOT NULL THEN
  SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=NEW.organization_id AND branch_id=NEW.branch_id;
  SELECT starts_at INTO st FROM hms.appointment_slots WHERE id=NEW.slot_id;
  srt:=now();
  IF NEW.source<>'walk_in' AND st IS NOT NULL THEN
   IF hs.queue_ordering='appointment_time' THEN srt:=st; ELSIF hs.queue_ordering='earlier_of' THEN srt:=least(now(),st); END IF;
  END IF;
  INSERT INTO hms.queue_entries(organization_id,branch_id,appointment_id,doctor_id,service_date,token,state,source,entered_at,sort_at)
   VALUES(NEW.organization_id,NEW.branch_id,NEW.id,NEW.doctor_id,NEW.queue_day,NEW.queue_token,'waiting',NEW.source,now(),srt) ON CONFLICT(appointment_id) DO NOTHING RETURNING id INTO eid;
  IF eid IS NOT NULL THEN PERFORM hms_private.queue_log(eid,'checked_in',NULL,'waiting',auth.uid(),NULL); END IF;
  RETURN NEW;
 END IF;
 ns:=NULL;
 IF NEW.status='in_consultation' THEN ns:='in_consultation'; ELSIF NEW.status='completed' THEN ns:='completed'; ELSIF NEW.status='no_show' THEN ns:='no_show';
 ELSIF NEW.status IN ('cancelled','expired','rescheduled') THEN ns:='cancelled'; END IF;
 IF ns IS NOT NULL THEN
  SELECT id,state INTO eid,old FROM hms.queue_entries WHERE appointment_id=NEW.id FOR UPDATE;
  IF eid IS NOT NULL AND old<>ns THEN
   UPDATE hms.queue_entries SET state=ns,started_at=(CASE WHEN ns='in_consultation' THEN coalesce(started_at,now()) ELSE started_at END),completed_at=(CASE WHEN ns='completed' THEN now() ELSE completed_at END) WHERE id=eid;
   PERFORM hms_private.queue_log(eid,'appointment_'||NEW.status,old,ns,auth.uid(),NULL);
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER hms_queue_sync AFTER UPDATE OF status ON hms.appointments FOR EACH ROW EXECUTE FUNCTION hms_private.queue_sync();

-- ====================================================================================== scheduling rules (shared helpers)
CREATE FUNCTION hms_private.local_date(p_branch uuid,p_at timestamptz) RETURNS date LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT (p_at AT TIME ZONE b.timezone)::date FROM hms.branches b WHERE b.id=p_branch; $$;
-- Is the doctor working, not on leave, not on a break and not on a holiday at this moment?
CREATE FUNCTION hms_private.doctor_available_now(p_org uuid,p_branch uuid,p_doctor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM hms.branches b WHERE b.id=p_branch AND b.organization_id=p_org AND b.active
   AND EXISTS(SELECT 1 FROM hms.doctor_schedules sc WHERE sc.organization_id=p_org AND sc.branch_id=p_branch AND sc.doctor_id=p_doctor AND sc.active AND sc.weekday=extract(dow FROM (now() AT TIME ZONE b.timezone)::date) AND sc.start_local<=(now() AT TIME ZONE b.timezone)::time AND sc.end_local>(now() AT TIME ZONE b.timezone)::time)
   AND NOT EXISTS(SELECT 1 FROM hms.doctor_breaks br WHERE br.organization_id=p_org AND br.branch_id=p_branch AND br.doctor_id=p_doctor AND br.weekday=extract(dow FROM (now() AT TIME ZONE b.timezone)::date) AND br.start_local<=(now() AT TIME ZONE b.timezone)::time AND br.end_local>(now() AT TIME ZONE b.timezone)::time)
   AND NOT EXISTS(SELECT 1 FROM hms.branch_holidays h WHERE h.organization_id=p_org AND h.branch_id=p_branch AND h.on_date=(now() AT TIME ZONE b.timezone)::date)
   AND NOT EXISTS(SELECT 1 FROM hms.doctor_leaves l WHERE l.organization_id=p_org AND l.doctor_id=p_doctor AND l.starts_at<=now() AND l.ends_at>now())); $$;
-- Live visits of one doctor on one local date (walk-ins counted separately by the caller).
CREATE FUNCTION hms_private.doctor_day_load(p_org uuid,p_branch uuid,p_doctor uuid,p_day date,p_walkin_only boolean) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT count(*)::integer FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id JOIN hms.branches b ON b.id=a.branch_id
 WHERE a.organization_id=p_org AND a.branch_id=p_branch AND a.doctor_id=p_doctor AND (s.starts_at AT TIME ZONE b.timezone)::date=p_day
  AND (a.status IN ('confirmed','checked_in','in_consultation','completed') OR (a.status='held' AND a.hold_expires_at>now())) AND (NOT p_walkin_only OR a.source='walk_in'); $$;

-- The shared booking helper gains the scheduling rules: holidays, breaks, daily capacity for every source; cut-off, same-day
-- and advance-window for ONLINE bookings (reception may book inside the cut-off). Same behaviour otherwise; new optional fee override.
DROP FUNCTION hms_private.create_appointment(uuid,uuid,uuid,uuid,text,text,text,bigint);
CREATE FUNCTION hms_private.create_appointment(p_slot uuid,p_patient uuid,p_actor uuid,p_request uuid,p_payment text,p_source text,p_notice text,p_expected_fee bigint DEFAULT NULL,p_fee_override bigint DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s hms.appointment_slots%ROWTYPE; d hms.doctors%ROWTYPE; hs hms.hospital_settings%ROWTYPE; b hms.branches%ROWTYPE; db hms.doctor_branches%ROWTYPE; a_id uuid; i_id uuid; state text; fee bigint; sday date; today date;
BEGIN
 IF p_payment NOT IN ('hospital','online') OR p_notice IS NULL OR length(p_notice) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO s FROM hms.appointment_slots WHERE id=p_slot FOR UPDATE;
 IF NOT FOUND OR NOT s.enabled OR s.kind<>'bookable' OR s.starts_at<=now() THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 SELECT * INTO d FROM hms.doctors WHERE id=s.doctor_id AND active FOR SHARE;
 SELECT * INTO b FROM hms.branches WHERE id=s.branch_id AND active;
 SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=s.organization_id AND branch_id=s.branch_id;
 SELECT * INTO db FROM hms.doctor_branches WHERE organization_id=s.organization_id AND branch_id=s.branch_id AND doctor_id=s.doctor_id AND active;
 IF d.id IS NULL OR b.id IS NULL OR db.doctor_id IS NULL OR NOT EXISTS(SELECT 1 FROM hms.organizations WHERE id=s.organization_id AND active) OR EXISTS(SELECT 1 FROM hms.doctor_leaves l WHERE l.organization_id=s.organization_id AND l.doctor_id=s.doctor_id AND tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)')) THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM hms.doctor_schedules sc WHERE sc.organization_id=s.organization_id AND sc.branch_id=s.branch_id AND sc.doctor_id=s.doctor_id AND sc.active AND sc.weekday=extract(dow FROM s.starts_at AT TIME ZONE b.timezone) AND (s.starts_at AT TIME ZONE b.timezone)::time>=sc.start_local AND (s.ends_at AT TIME ZONE b.timezone)::time<=sc.end_local) THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 sday:=(s.starts_at AT TIME ZONE b.timezone)::date; today:=(now() AT TIME ZONE b.timezone)::date;
 IF EXISTS(SELECT 1 FROM hms.branch_holidays h WHERE h.organization_id=s.organization_id AND h.branch_id=s.branch_id AND h.on_date=sday)
  OR EXISTS(SELECT 1 FROM hms.doctor_breaks br WHERE br.organization_id=s.organization_id AND br.branch_id=s.branch_id AND br.doctor_id=s.doctor_id AND br.weekday=extract(dow FROM sday) AND br.start_local<(s.ends_at AT TIME ZONE b.timezone)::time AND br.end_local>(s.starts_at AT TIME ZONE b.timezone)::time) THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 IF p_source='online' AND (NOT d.published OR hs.booking_enabled IS DISTINCT FROM true OR sday>today+hs.max_advance_days OR (sday=today AND NOT hs.same_day_booking) OR s.starts_at<now()+make_interval(mins=>hs.booking_cutoff_minutes)) THEN RAISE EXCEPTION 'BOOKING_DISABLED'; END IF;
 IF db.daily_limit IS NOT NULL AND hms_private.doctor_day_load(s.organization_id,s.branch_id,s.doctor_id,sday,false)>=db.daily_limit THEN RAISE EXCEPTION 'CAPACITY_REACHED'; END IF;
 fee:=coalesce(p_fee_override,d.fee_paise);
 IF p_expected_fee IS NOT NULL AND p_expected_fee<>fee THEN RAISE EXCEPTION 'FEE_CHANGED'; END IF;
 IF p_payment='online' AND (hs.online_payment_enabled IS DISTINCT FROM true OR fee<=0) THEN RAISE EXCEPTION 'ONLINE_PAYMENT_DISABLED'; END IF;
 PERFORM hms_private.expire_slot_holds(s.organization_id,s.id);
 IF EXISTS(SELECT 1 FROM hms.appointments WHERE organization_id=s.organization_id AND slot_id=s.id AND status IN ('held','confirmed','checked_in','in_consultation','completed','no_show')) THEN RAISE EXCEPTION 'SLOT_UNAVAILABLE'; END IF;
 INSERT INTO hms.patient_branches(organization_id,patient_id,branch_id) VALUES(s.organization_id,p_patient,s.branch_id) ON CONFLICT DO NOTHING;
 state:=(CASE WHEN p_payment='online' THEN 'held' ELSE 'confirmed' END);
 INSERT INTO hms.appointments(organization_id,branch_id,doctor_id,patient_id,slot_id,reference,status,source,hold_expires_at,fee_paise,booking_user_id,request_id,payment_choice)
 VALUES(s.organization_id,s.branch_id,s.doctor_id,p_patient,s.id,'APT-'||upper(replace(gen_random_uuid()::text,'-','')),state,p_source,(CASE WHEN state='held' THEN now()+interval '10 minutes' END),fee,p_actor,p_request,p_payment) RETURNING id INTO a_id;
 INSERT INTO hms.invoices(organization_id,branch_id,appointment_id,invoice_number,total_paise,status,issued_at) VALUES(s.organization_id,s.branch_id,a_id,'INV-'||upper(replace(gen_random_uuid()::text,'-','')),fee,(CASE WHEN fee=0 THEN 'settled' ELSE 'issued' END),now()) RETURNING id INTO i_id;
 INSERT INTO hms.invoice_items(organization_id,invoice_id,description,quantity,unit_paise) VALUES(s.organization_id,i_id,(CASE WHEN p_source='follow_up' THEN 'Follow-up consultation' ELSE 'Consultation fee' END),1,fee);
 INSERT INTO hms.appointment_status_history(organization_id,appointment_id,to_status,actor_user_id) VALUES(s.organization_id,a_id,state,p_actor);
 INSERT INTO hms.consent_records(organization_id,patient_id,purpose,notice_version,status,recorded_by) VALUES(s.organization_id,p_patient,'appointment_booking',p_notice,'granted',p_actor);
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(s.organization_id,s.branch_id,p_actor,'appointment.create','appointment',a_id,'success');
 IF state='confirmed' THEN PERFORM hms_private.confirm_care(a_id); END IF;
 RETURN a_id;
END; $$;

-- Slot generation skips holidays and breaks (existing slots are never deleted: see the schedule impact functions).
CREATE OR REPLACE FUNCTION hms_private.generate_slots(p_org uuid,p_branch uuid,p_from date,p_days integer) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF p_days NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'INVALID_RANGE'; END IF;
 INSERT INTO hms.appointment_slots(organization_id,branch_id,doctor_id,starts_at,ends_at)
 SELECT s.organization_id,s.branch_id,s.doctor_id, t.start_at,t.start_at+make_interval(mins=>s.slot_minutes)
 FROM hms.doctor_schedules s JOIN hms.branches b ON b.id=s.branch_id AND b.organization_id=s.organization_id AND b.active
 JOIN hms.doctors d ON d.id=s.doctor_id AND d.organization_id=s.organization_id AND d.active
 JOIN hms.doctor_branches db ON db.organization_id=s.organization_id AND db.doctor_id=s.doctor_id AND db.branch_id=s.branch_id AND db.active
 CROSS JOIN LATERAL generate_series(0,p_days-1) AS day(n)
 CROSS JOIN LATERAL generate_series((p_from+day.n+s.start_local) AT TIME ZONE b.timezone, ((p_from+day.n+s.end_local) AT TIME ZONE b.timezone)-make_interval(mins=>s.slot_minutes),make_interval(mins=>s.slot_minutes)) AS t(start_at)
 WHERE s.organization_id=p_org AND s.branch_id=p_branch AND s.active AND extract(dow FROM p_from+day.n)=s.weekday
 AND t.start_at>now() AND NOT EXISTS(SELECT 1 FROM hms.doctor_leaves l WHERE l.organization_id=s.organization_id AND l.doctor_id=s.doctor_id AND tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(t.start_at,t.start_at+make_interval(mins=>s.slot_minutes),'[)'))
 AND NOT EXISTS(SELECT 1 FROM hms.branch_holidays h WHERE h.organization_id=s.organization_id AND h.branch_id=s.branch_id AND h.on_date=p_from+day.n)
 AND NOT EXISTS(SELECT 1 FROM hms.doctor_breaks br WHERE br.organization_id=s.organization_id AND br.branch_id=s.branch_id AND br.doctor_id=s.doctor_id AND br.weekday=s.weekday AND br.start_local<((t.start_at+make_interval(mins=>s.slot_minutes)) AT TIME ZONE b.timezone)::time AND br.end_local>(t.start_at AT TIME ZONE b.timezone)::time)
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END; $$;

-- Online availability honours the same rules (cut-off, same-day, advance window, holidays, breaks).
CREATE OR REPLACE FUNCTION public.hms_available_slots(p_slug text,p_branch text,p_doctor uuid,p_date date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'startsAt',s.starts_at,'endsAt',s.ends_at) ORDER BY s.starts_at),'[]'::jsonb)
 FROM hms.appointment_slots s JOIN hms.organizations o ON o.id=s.organization_id AND o.active JOIN hms.branches b ON b.organization_id=o.id AND b.id=s.branch_id AND b.active
 JOIN hms.hospital_settings hs ON hs.organization_id=o.id AND hs.branch_id=b.id AND hs.booking_enabled
 JOIN hms.doctors d ON d.organization_id=o.id AND d.id=s.doctor_id AND d.active AND d.published JOIN hms.doctor_branches db ON db.organization_id=o.id AND db.branch_id=b.id AND db.doctor_id=d.id AND db.active
 WHERE o.slug=p_slug AND b.code=p_branch AND s.doctor_id=p_doctor AND s.enabled AND s.kind='bookable' AND s.starts_at>now()+make_interval(mins=>hs.booking_cutoff_minutes)
 AND p_date BETWEEN (now() AT TIME ZONE b.timezone)::date+(CASE WHEN hs.same_day_booking THEN 0 ELSE 1 END) AND (now() AT TIME ZONE b.timezone)::date+hs.max_advance_days AND (s.starts_at AT TIME ZONE b.timezone)::date=p_date
 AND EXISTS(SELECT 1 FROM hms.doctor_schedules sc WHERE sc.organization_id=o.id AND sc.branch_id=b.id AND sc.doctor_id=d.id AND sc.active AND sc.weekday=extract(dow FROM s.starts_at AT TIME ZONE b.timezone) AND (s.starts_at AT TIME ZONE b.timezone)::time>=sc.start_local AND (s.ends_at AT TIME ZONE b.timezone)::time<=sc.end_local)
 AND NOT EXISTS(SELECT 1 FROM hms.branch_holidays h WHERE h.organization_id=o.id AND h.branch_id=b.id AND h.on_date=p_date)
 AND NOT EXISTS(SELECT 1 FROM hms.doctor_breaks br WHERE br.organization_id=o.id AND br.branch_id=b.id AND br.doctor_id=d.id AND br.weekday=extract(dow FROM p_date) AND br.start_local<(s.ends_at AT TIME ZONE b.timezone)::time AND br.end_local>(s.starts_at AT TIME ZONE b.timezone)::time)
 AND NOT EXISTS(SELECT 1 FROM hms.appointments a WHERE a.organization_id=o.id AND a.slot_id=s.id AND (a.status IN ('confirmed','checked_in','in_consultation','completed','no_show') OR (a.status='held' AND a.hold_expires_at>now())))
 AND NOT EXISTS(SELECT 1 FROM hms.doctor_leaves l WHERE l.organization_id=o.id AND l.doctor_id=d.id AND tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
 AND (db.daily_limit IS NULL OR hms_private.doctor_day_load(o.id,b.id,d.id,p_date,false)<db.daily_limit);
$$;

-- ================================================================================================== walk-in visits (D-10)
CREATE FUNCTION hms_private.create_walkin(p_org uuid,p_branch uuid,p_patient uuid,p_doctor uuid,p_actor uuid,p_request uuid,p_notice text,p_priority smallint) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b hms.branches%ROWTYPE; hs hms.hospital_settings%ROWTYPE; d hms.doctors%ROWTYPE; db hms.doctor_branches%ROWTYPE; today date; mins integer; slot uuid; aid uuid; iid uuid; fee bigint; wlim integer;
BEGIN
 IF p_notice IS NULL OR length(p_notice) NOT BETWEEN 1 AND 50 OR p_request IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO d FROM hms.doctors WHERE id=p_doctor AND organization_id=p_org AND active FOR UPDATE; -- serialises capacity per doctor
 SELECT * INTO b FROM hms.branches WHERE id=p_branch AND organization_id=p_org AND active;
 SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=p_org AND branch_id=p_branch;
 SELECT * INTO db FROM hms.doctor_branches WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor AND active;
 IF d.id IS NULL OR b.id IS NULL OR db.doctor_id IS NULL OR hs.walkin_enabled IS DISTINCT FROM true OR NOT EXISTS(SELECT 1 FROM hms.patients WHERE id=p_patient AND organization_id=p_org) THEN RAISE EXCEPTION 'WALKIN_UNAVAILABLE'; END IF;
 IF NOT hms_private.doctor_available_now(p_org,p_branch,p_doctor) THEN RAISE EXCEPTION 'DOCTOR_UNAVAILABLE'; END IF;
 today:=(now() AT TIME ZONE b.timezone)::date;
 wlim:=coalesce(db.walkin_limit,hs.walkin_daily_limit);
 IF hms_private.doctor_day_load(p_org,p_branch,p_doctor,today,true)>=wlim OR (db.daily_limit IS NOT NULL AND hms_private.doctor_day_load(p_org,p_branch,p_doctor,today,false)>=db.daily_limit) THEN RAISE EXCEPTION 'CAPACITY_REACHED'; END IF;
 IF EXISTS(SELECT 1 FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id WHERE a.organization_id=p_org AND a.patient_id=p_patient AND a.doctor_id=p_doctor AND (s.starts_at AT TIME ZONE b.timezone)::date=today AND (a.status IN ('confirmed','checked_in','in_consultation') OR (a.status='held' AND a.hold_expires_at>now()))) THEN RAISE EXCEPTION 'DUPLICATE_VISIT'; END IF;
 INSERT INTO hms.patient_branches(organization_id,patient_id,branch_id) VALUES(p_org,p_patient,p_branch) ON CONFLICT DO NOTHING;
 SELECT coalesce((SELECT slot_minutes FROM hms.doctor_schedules WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor AND active ORDER BY weekday LIMIT 1),hs.default_slot_minutes) INTO mins;
 INSERT INTO hms.appointment_slots(organization_id,branch_id,doctor_id,starts_at,ends_at,enabled,kind) VALUES(p_org,p_branch,p_doctor,now(),now()+make_interval(mins=>mins),false,'walk_in') RETURNING id INTO slot;
 fee:=d.fee_paise;
 INSERT INTO hms.appointments(organization_id,branch_id,doctor_id,patient_id,slot_id,reference,status,source,fee_paise,booking_user_id,request_id,payment_choice)
  VALUES(p_org,p_branch,p_doctor,p_patient,slot,'APT-'||upper(replace(gen_random_uuid()::text,'-','')),'confirmed','walk_in',fee,p_actor,p_request,'hospital') RETURNING id INTO aid;
 INSERT INTO hms.invoices(organization_id,branch_id,appointment_id,invoice_number,total_paise,status,issued_at) VALUES(p_org,p_branch,aid,'INV-'||upper(replace(gen_random_uuid()::text,'-','')),fee,(CASE WHEN fee=0 THEN 'settled' ELSE 'issued' END),now()) RETURNING id INTO iid;
 INSERT INTO hms.invoice_items(organization_id,invoice_id,description,quantity,unit_paise) VALUES(p_org,iid,'Consultation fee (walk-in)',1,fee);
 INSERT INTO hms.appointment_status_history(organization_id,appointment_id,to_status,actor_user_id,reason_code) VALUES(p_org,aid,'confirmed',p_actor,'walk_in');
 INSERT INTO hms.consent_records(organization_id,patient_id,purpose,notice_version,status,recorded_by) VALUES(p_org,p_patient,'appointment_booking',p_notice,'granted',p_actor);
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(p_org,p_branch,p_actor,'appointment.walkin.create','appointment',aid,'success');
 PERFORM hms_private.confirm_care(aid);
 RETURN aid;
END; $$;

CREATE FUNCTION hms_private.queue_view(p_appointment uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((SELECT jsonb_build_object('entryId',q.id,'token',q.token,'tokenLabel','OPD-'||lpad(q.token::text,3,'0'),'state',q.state,'serviceDate',q.service_date) FROM hms.queue_entries q WHERE q.appointment_id=p_appointment),'{}'::jsonb); $$;

CREATE FUNCTION public.hms_v5_walkin_create(p_org uuid,p_branch uuid,p_patient uuid,p_doctor uuid,p_request uuid,p_notice text,p_check_in boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE aid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.create') OR (p_check_in AND NOT hms_private.staff_permission(p_org,p_branch,'appointments.checkin')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_request IS NULL OR p_check_in IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 SELECT id INTO aid FROM hms.appointments WHERE booking_user_id=auth.uid() AND request_id=p_request AND organization_id=p_org AND branch_id=p_branch AND source='walk_in';
 IF aid IS NULL THEN
  aid:=hms_private.create_walkin(p_org,p_branch,p_patient,p_doctor,auth.uid(),p_request,p_notice,0::smallint);
  IF p_check_in THEN PERFORM public.hms_change_status(aid,'checked_in'); END IF;
 END IF;
 RETURN hms_private.booking_view(aid)||jsonb_build_object('queue',hms_private.queue_view(aid));
END; $$;

-- ===================================================================================================== queue reading
CREATE FUNCTION hms_private.queue_scope(p_org uuid,p_branch uuid,p_doctor uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF hms_private.staff_permission(p_org,p_branch,'appointments.read') THEN RETURN 'reception'; END IF;
 IF p_doctor IS NOT NULL AND hms_private.staff_permission(p_org,p_branch,'appointments.assigned.read') AND hms_private.is_assigned_doctor(p_org,p_branch,p_doctor) THEN RETURN 'doctor'; END IF;
 RETURN NULL;
END; $$;

-- One board for reception and doctors: the line, who is expected, and the day's counts. No clinical content.
CREATE FUNCTION public.hms_v5_opd_board(p_org uuid,p_branch uuid,p_date date,p_doctor uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE scope text; day date; tz text;
BEGIN
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch AND organization_id=p_org;
 IF tz IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 day:=coalesce(p_date,(now() AT TIME ZONE tz)::date);
 IF hms_private.staff_permission(p_org,p_branch,'appointments.read') THEN scope:='reception';
 ELSIF p_doctor IS NOT NULL AND hms_private.staff_permission(p_org,p_branch,'appointments.assigned.read') AND hms_private.is_assigned_doctor(p_org,p_branch,p_doctor) THEN scope:='doctor';
 ELSE RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN jsonb_build_object('date',day,'scope',scope,
  'entries',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q."doctorName",q.token) FROM (
    SELECT e.id,e.token,'OPD-'||lpad(e.token::text,3,'0') AS "tokenLabel",e.state,e.priority,e.priority_reason AS "priorityReason",e.source,e.doctor_id AS "doctorId",d.display_name AS "doctorName",
     e.entered_at AS "enteredAt",e.called_at AS "calledAt",e.started_at AS "startedAt",e.completed_at AS "completedAt",e.call_count AS "callCount",
     a.id AS "appointmentId",a.reference,a.status AS "appointmentStatus",p.full_name AS patient,p.mrn,i.status AS "invoiceStatus",a.fee_paise AS "feePaise",
     (CASE WHEN e.state IN ('waiting','requeued','called','skipped') THEN floor(extract(epoch FROM now()-e.entered_at)/60)::integer END) AS "waitingMinutes",
     (CASE WHEN e.started_at IS NOT NULL THEN floor(extract(epoch FROM coalesce(e.completed_at,now())-e.started_at)/60)::integer END) AS "consultMinutes"
    FROM hms.queue_entries e JOIN hms.appointments a ON a.id=e.appointment_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.doctors d ON d.id=e.doctor_id LEFT JOIN hms.invoices i ON i.appointment_id=a.id
    WHERE e.organization_id=p_org AND e.branch_id=p_branch AND e.service_date=day AND (p_doctor IS NULL OR e.doctor_id=p_doctor) AND (scope='reception' OR hms_private.is_assigned_doctor(p_org,p_branch,e.doctor_id))) q),'[]'::jsonb),
  'expected',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q."startsAt") FROM (
    SELECT a.id,a.reference,a.source,p.full_name AS patient,p.mrn,d.display_name AS "doctorName",s.starts_at AS "startsAt",i.status AS "invoiceStatus",a.fee_paise AS "feePaise"
    FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.doctors d ON d.id=a.doctor_id LEFT JOIN hms.invoices i ON i.appointment_id=a.id
    WHERE a.organization_id=p_org AND a.branch_id=p_branch AND a.status='confirmed' AND (s.starts_at AT TIME ZONE tz)::date=day AND (p_doctor IS NULL OR a.doctor_id=p_doctor) AND (scope='reception' OR hms_private.is_assigned_doctor(p_org,p_branch,a.doctor_id))
    AND NOT EXISTS(SELECT 1 FROM hms.queue_entries e WHERE e.appointment_id=a.id) LIMIT 300) q),'[]'::jsonb),
  'summary',(SELECT jsonb_build_object(
    'booked',count(*) FILTER (WHERE a.status IN ('confirmed','checked_in','in_consultation','completed','no_show')),
    'expected',count(*) FILTER (WHERE a.status='confirmed'),'waiting',count(*) FILTER (WHERE a.status='checked_in'),'inConsultation',count(*) FILTER (WHERE a.status='in_consultation'),
    'completed',count(*) FILTER (WHERE a.status='completed'),'noShow',count(*) FILTER (WHERE a.status='no_show'),'cancelled',count(*) FILTER (WHERE a.status IN ('cancelled','expired','rescheduled')),
    'walkIns',count(*) FILTER (WHERE a.source='walk_in' AND a.status NOT IN ('cancelled','expired','rescheduled')),'online',count(*) FILTER (WHERE a.source='online' AND a.status NOT IN ('cancelled','expired','rescheduled')),
    'followUps',count(*) FILTER (WHERE a.source='follow_up' AND a.status NOT IN ('cancelled','expired','rescheduled')))
   FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id WHERE a.organization_id=p_org AND a.branch_id=p_branch AND (s.starts_at AT TIME ZONE tz)::date=day AND (p_doctor IS NULL OR a.doctor_id=p_doctor) AND (scope='reception' OR hms_private.is_assigned_doctor(p_org,p_branch,a.doctor_id))));
END; $$;

-- ==================================================================================================== queue operations
-- Moves one entry. Doctor actions need the assigned-doctor relationship; reception actions need the check-in permission.
-- Starting a consultation uses the normal status change (doctor permissions), so it can never bypass the care gate; completion is
-- only through finalisation.
CREATE FUNCTION hms_private.queue_actor(p_org uuid,p_branch uuid,p_doctor uuid) RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF hms_private.staff_permission(p_org,p_branch,'appointments.checkin') THEN RETURN 'reception'; END IF;
 IF hms_private.staff_permission(p_org,p_branch,'clinical.assigned.write') AND hms_private.is_assigned_doctor(p_org,p_branch,p_doctor) THEN RETURN 'doctor'; END IF;
 RETURN NULL;
END; $$;

-- Cancels an UNPAID confirmed or checked-in visit (the existing staff cancellation only handles bookings that have not started).
-- A visit with money taken goes through billing and the refund workflow, not through the queue.
CREATE FUNCTION hms_private.cancel_open_visit(p_id uuid,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a hms.appointments%ROWTYPE; i hms.invoices%ROWTYPE; old text;
BEGIN
 SELECT * INTO a FROM hms.appointments WHERE id=p_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM 1 FROM hms.appointment_slots WHERE id=a.slot_id FOR UPDATE;
 SELECT * INTO a FROM hms.appointments WHERE id=p_id FOR UPDATE; old:=a.status;
 SELECT * INTO i FROM hms.invoices WHERE appointment_id=a.id FOR UPDATE;
 IF old='cancelled' THEN RETURN; END IF;
 IF old NOT IN ('confirmed','checked_in') THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;
 IF EXISTS(SELECT 1 FROM hms.payments p WHERE p.invoice_id=i.id) OR i.order_claim IS NOT NULL OR (i.status='settled' AND i.total_paise>0) THEN RAISE EXCEPTION 'PAID_CANCEL'; END IF;
 UPDATE hms.appointments SET status='cancelled',updated_at=now() WHERE id=a.id;
 IF i.status='issued' THEN UPDATE hms.invoices SET status='void' WHERE id=i.id; END IF;
 UPDATE hms.care_assignments ca SET revoked_at=now() WHERE ca.organization_id=a.organization_id AND ca.branch_id=a.branch_id AND ca.patient_id=a.patient_id AND ca.doctor_id=a.doctor_id AND ca.revoked_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM hms.appointments a2 WHERE a2.id<>a.id AND a2.organization_id=a.organization_id AND a2.branch_id=a.branch_id AND a2.patient_id=a.patient_id AND a2.doctor_id=a.doctor_id AND a2.status IN ('confirmed','checked_in','in_consultation','completed'));
 INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,actor_user_id,reason_code) VALUES(a.organization_id,a.id,old,'cancelled',auth.uid(),'queue_cancel');
 INSERT INTO hms.audit_logs(organization_id,branch_id,actor_user_id,action,resource_type,resource_id,result) VALUES(a.organization_id,a.branch_id,auth.uid(),'appointment.cancel','appointment',a.id,'success');
END; $$;

CREATE FUNCTION public.hms_v5_queue_action(p_org uuid,p_branch uuid,p_entry uuid,p_action text,p_reason text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e hms.queue_entries%ROWTYPE; who text; ns text; reason text:=nullif(trim(coalesce(p_reason,'')),''); a hms.appointments%ROWTYPE;
BEGIN
 SELECT * INTO e FROM hms.queue_entries WHERE id=p_entry AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 who:=hms_private.queue_actor(p_org,p_branch,e.doctor_id);
 IF who IS NULL OR p_action IS NULL OR p_action NOT IN ('call','recall','skip','requeue','start','no_show','cancel') OR (reason IS NOT NULL AND length(reason)>200) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_action IN ('no_show','cancel','skip') AND (reason IS NULL OR length(reason)<3) THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 IF p_action='start' AND who<>'doctor' THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_action='cancel' AND who<>'reception' THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO a FROM hms.appointments WHERE id=e.appointment_id;
 IF p_action='call' THEN
  IF e.state NOT IN ('waiting','requeued') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE hms.queue_entries SET state='called',called_at=now(),call_count=call_count+1 WHERE id=e.id; ns:='called';
 ELSIF p_action='recall' THEN
  IF e.state<>'called' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE hms.queue_entries SET called_at=now(),call_count=call_count+1 WHERE id=e.id; ns:='called';
 ELSIF p_action='skip' THEN
  IF e.state NOT IN ('waiting','requeued','called') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE hms.queue_entries SET state='skipped' WHERE id=e.id; ns:='skipped';
 ELSIF p_action='requeue' THEN
  IF e.state NOT IN ('skipped','called','waiting') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE hms.queue_entries SET state='requeued',sort_at=now() WHERE id=e.id; ns:='requeued'; -- returns to the back of its priority band
 ELSIF p_action='start' THEN
  IF e.state NOT IN ('called','waiting','requeued') OR a.status<>'checked_in' THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  PERFORM public.hms_change_status(e.appointment_id,'in_consultation'); ns:='in_consultation'; -- the appointment trigger moves the entry
 ELSIF p_action='no_show' THEN
  IF e.state NOT IN ('waiting','requeued','called','skipped') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  UPDATE hms.appointments SET status='no_show',updated_at=now() WHERE id=e.appointment_id AND status='checked_in';
  INSERT INTO hms.appointment_status_history(organization_id,appointment_id,from_status,to_status,actor_user_id,reason_code) VALUES(p_org,e.appointment_id,'checked_in','no_show',auth.uid(),'queue_no_show'); ns:='no_show';
 ELSE
  IF e.state NOT IN ('waiting','requeued','called','skipped') THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
  PERFORM hms_private.cancel_open_visit(e.appointment_id,reason); ns:='cancelled';
 END IF;
 IF p_action<>'start' AND p_action<>'cancel' THEN PERFORM hms_private.queue_log(e.id,p_action,e.state,ns,auth.uid(),reason); END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'queue.'||p_action,'appointment',e.appointment_id);
 RETURN jsonb_build_object('ok',true,'state',(SELECT state FROM hms.queue_entries WHERE id=e.id));
END; $$;

-- The next person in a doctor's line by the branch's ordering rule: priority first, then the policy time (check-in, appointment or the earlier of the two).
CREATE FUNCTION public.hms_v5_queue_call_next(p_org uuid,p_branch uuid,p_doctor uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE who text; e hms.queue_entries%ROWTYPE; day date; tz text;
BEGIN
 who:=hms_private.queue_actor(p_org,p_branch,p_doctor);
 IF who IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT timezone INTO tz FROM hms.branches WHERE id=p_branch; day:=(now() AT TIME ZONE tz)::date;
 SELECT * INTO e FROM hms.queue_entries WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor AND service_date=day AND state='called' ORDER BY called_at LIMIT 1;
 IF FOUND THEN RETURN jsonb_build_object('ok',true,'alreadyCalled',true,'entryId',e.id,'tokenLabel','OPD-'||lpad(e.token::text,3,'0')); END IF;
 SELECT * INTO e FROM hms.queue_entries WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor AND service_date=day AND state IN ('waiting','requeued') ORDER BY priority DESC,sort_at,token LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'empty',true); END IF;
 UPDATE hms.queue_entries SET state='called',called_at=now(),call_count=call_count+1 WHERE id=e.id;
 PERFORM hms_private.queue_log(e.id,'call',e.state,'called',auth.uid(),NULL);
 PERFORM hms_private.v3_audit(p_org,p_branch,'queue.call','appointment',e.appointment_id);
 RETURN jsonb_build_object('ok',true,'entryId',e.id,'tokenLabel','OPD-'||lpad(e.token::text,3,'0'));
END; $$;

-- Clinical priority: set by the assigned doctor, with a reason, recorded. No automated triage.
CREATE FUNCTION public.hms_v5_queue_priority(p_org uuid,p_branch uuid,p_entry uuid,p_level integer,p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e hms.queue_entries%ROWTYPE;
BEGIN
 SELECT * INTO e FROM hms.queue_entries WHERE id=p_entry AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND OR NOT hms_private.staff_permission(p_org,p_branch,'clinical.assigned.write') OR NOT hms_private.is_assigned_doctor(p_org,p_branch,e.doctor_id) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_level IS NULL OR p_level NOT BETWEEN 0 AND 2 OR (p_level>0 AND (p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200)) OR e.state NOT IN ('waiting','requeued','skipped','called') THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.queue_entries SET priority=p_level,priority_reason=(CASE WHEN p_level>0 THEN trim(p_reason) END),priority_by=auth.uid() WHERE id=e.id;
 PERFORM hms_private.queue_log(e.id,'priority',e.state,e.state,auth.uid(),'level '||p_level||coalesce(': '||trim(p_reason),''));
 PERFORM hms_private.v3_audit(p_org,p_branch,'queue.priority','appointment',e.appointment_id);
END; $$;

-- Reassignment to another doctor: walk-in visits that are not yet paid only (a paid visit needs the billing/refund workflow).
-- The old visit is cancelled through the normal cancellation, a new walk-in is created and checked in for the target doctor
-- with its own token, and the old queue history is kept.
CREATE FUNCTION public.hms_v5_queue_transfer(p_org uuid,p_branch uuid,p_entry uuid,p_target uuid,p_reason text,p_request uuid,p_notice text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e hms.queue_entries%ROWTYPE; a hms.appointments%ROWTYPE; aid uuid; pr smallint; prr text; inv text;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.checkin') OR NOT hms_private.staff_permission(p_org,p_branch,'appointments.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 200 OR p_request IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO e FROM hms.queue_entries WHERE id=p_entry AND organization_id=p_org AND branch_id=p_branch FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO a FROM hms.appointments WHERE id=e.appointment_id;
 SELECT status INTO inv FROM hms.invoices WHERE appointment_id=a.id;
 IF a.source<>'walk_in' OR e.state NOT IN ('waiting','requeued','skipped','called') OR p_target=e.doctor_id THEN RAISE EXCEPTION 'INVALID_STATE'; END IF;
 IF inv IS DISTINCT FROM 'issued' AND NOT (a.fee_paise=0 AND inv='settled') THEN RAISE EXCEPTION 'PAID_TRANSFER'; END IF; -- cancel_open_visit re-checks
 pr:=e.priority; prr:=e.priority_reason;
 PERFORM hms_private.queue_log(e.id,'transfer',e.state,'cancelled',auth.uid(),trim(p_reason));

 PERFORM hms_private.cancel_open_visit(a.id,trim(p_reason));
 aid:=hms_private.create_walkin(p_org,p_branch,a.patient_id,p_target,auth.uid(),p_request,p_notice,pr);
 PERFORM public.hms_change_status(aid,'checked_in');
 IF pr>0 THEN UPDATE hms.queue_entries SET priority=pr,priority_reason=prr,priority_by=e.priority_by WHERE appointment_id=aid; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'queue.transfer','appointment',aid);
 RETURN hms_private.booking_view(aid)||jsonb_build_object('queue',hms_private.queue_view(aid));
END; $$;

-- ===================================================================================================== follow-up booking
CREATE FUNCTION public.hms_v5_followup_book(p_org uuid,p_branch uuid,p_from uuid,p_slot uuid,p_request uuid,p_notice text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f hms.appointments%ROWTYPE; s hms.appointment_slots%ROWTYPE; hs hms.hospital_settings%ROWTYPE; aid uuid; fee bigint; ago integer;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'appointments.create') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 SELECT * INTO f FROM hms.appointments WHERE id=p_from AND organization_id=p_org AND branch_id=p_branch AND status='completed';
 SELECT * INTO s FROM hms.appointment_slots WHERE id=p_slot AND organization_id=p_org AND branch_id=p_branch;
 IF f.id IS NULL OR s.id IS NULL OR s.doctor_id<>f.doctor_id OR p_request IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 SELECT * INTO hs FROM hms.hospital_settings WHERE organization_id=p_org AND branch_id=p_branch;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
 SELECT id INTO aid FROM hms.appointments WHERE booking_user_id=auth.uid() AND request_id=p_request AND organization_id=p_org AND branch_id=p_branch AND source='follow_up';
 IF aid IS NULL THEN
  ago:=(now()::date-f.updated_at::date);
  fee:=NULL;
  IF ago<=hs.followup_window_days THEN fee:=0; END IF; -- a follow-up inside the window carries no consultation fee
  aid:=hms_private.create_appointment(p_slot,f.patient_id,auth.uid(),p_request,'hospital','follow_up',p_notice,NULL,fee);
 END IF;
 RETURN hms_private.booking_view(aid);
END; $$;

-- ========================================================================================== schedule and capacity admin
CREATE FUNCTION public.hms_v5_schedule_overview(p_org uuid,p_branch uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT (hms_private.staff_permission(p_org,p_branch,'settings.manage') OR hms_private.staff_permission(p_org,p_branch,'appointments.read')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 RETURN jsonb_build_object(
  'settings',(SELECT jsonb_build_object('walkinEnabled',walkin_enabled,'walkinDailyLimit',walkin_daily_limit,'sameDayBooking',same_day_booking,'bookingCutoffMinutes',booking_cutoff_minutes,'maxAdvanceDays',max_advance_days,'followupWindowDays',followup_window_days,'queueOrdering',queue_ordering)
    FROM hms.hospital_settings WHERE organization_id=p_org AND branch_id=p_branch),
  'doctors',coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'name',d.display_name,'dailyLimit',db.daily_limit,'walkinLimit',db.walkin_limit,
     'schedules',coalesce((SELECT jsonb_agg(jsonb_build_object('id',sc.id,'weekday',sc.weekday,'start',sc.start_local,'end',sc.end_local,'minutes',sc.slot_minutes) ORDER BY sc.weekday,sc.start_local) FROM hms.doctor_schedules sc WHERE sc.organization_id=p_org AND sc.branch_id=p_branch AND sc.doctor_id=d.id AND sc.active),'[]'::jsonb),
     'breaks',coalesce((SELECT jsonb_agg(jsonb_build_object('id',br.id,'weekday',br.weekday,'start',br.start_local,'end',br.end_local,'label',br.label) ORDER BY br.weekday,br.start_local) FROM hms.doctor_breaks br WHERE br.organization_id=p_org AND br.branch_id=p_branch AND br.doctor_id=d.id),'[]'::jsonb),
     'availableNow',hms_private.doctor_available_now(p_org,p_branch,d.id)) ORDER BY d.display_name)
    FROM hms.doctors d JOIN hms.doctor_branches db ON db.organization_id=d.organization_id AND db.doctor_id=d.id AND db.branch_id=p_branch AND db.active WHERE d.organization_id=p_org AND d.active),'[]'::jsonb),
  'holidays',coalesce((SELECT jsonb_agg(jsonb_build_object('id',h.id,'date',h.on_date,'label',h.label) ORDER BY h.on_date) FROM hms.branch_holidays h WHERE h.organization_id=p_org AND h.branch_id=p_branch AND h.on_date>=current_date-1),'[]'::jsonb));
END; $$;

CREATE FUNCTION public.hms_v5_schedule_settings_set(p_org uuid,p_branch uuid,p_args jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF jsonb_typeof(p_args)<>'object' THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 UPDATE hms.hospital_settings SET
  walkin_enabled=coalesce((p_args->>'walkinEnabled')::boolean,walkin_enabled), walkin_daily_limit=coalesce((p_args->>'walkinDailyLimit')::integer,walkin_daily_limit),
  same_day_booking=coalesce((p_args->>'sameDayBooking')::boolean,same_day_booking), booking_cutoff_minutes=coalesce((p_args->>'bookingCutoffMinutes')::integer,booking_cutoff_minutes),
  max_advance_days=coalesce((p_args->>'maxAdvanceDays')::integer,max_advance_days), followup_window_days=coalesce((p_args->>'followupWindowDays')::integer,followup_window_days),
  queue_ordering=coalesce(nullif(p_args->>'queueOrdering',''),queue_ordering)
  WHERE organization_id=p_org AND branch_id=p_branch;
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.settings.update','branch',p_branch);
END; $$;
CREATE FUNCTION public.hms_v5_doctor_capacity_set(p_org uuid,p_branch uuid,p_doctor uuid,p_daily integer,p_walkin integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.doctor_branches SET daily_limit=p_daily,walkin_limit=p_walkin WHERE organization_id=p_org AND branch_id=p_branch AND doctor_id=p_doctor;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.capacity.update','doctor',p_doctor);
END; $$;

-- A break or holiday never deletes a booked visit. If one would fall inside it, the change is refused and the visits are listed
-- so an authorised person can move or cancel them first. Unbooked slots inside it are switched off.
CREATE FUNCTION hms_private.schedule_conflicts(p_org uuid,p_branch uuid,p_doctor uuid,p_weekday integer,p_start time,p_end time,p_date date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'reference',a.reference,'patient',p.full_name,'startsAt',s.starts_at,'doctor',d.display_name) ORDER BY s.starts_at),'[]'::jsonb)
 FROM hms.appointments a JOIN hms.appointment_slots s ON s.id=a.slot_id JOIN hms.branches b ON b.id=a.branch_id JOIN hms.patients p ON p.id=a.patient_id JOIN hms.doctors d ON d.id=a.doctor_id
 WHERE a.organization_id=p_org AND a.branch_id=p_branch AND s.starts_at>now() AND (a.status IN ('confirmed','checked_in') OR (a.status='held' AND a.hold_expires_at>now()))
  AND (p_doctor IS NULL OR a.doctor_id=p_doctor)
  AND ((p_date IS NOT NULL AND (s.starts_at AT TIME ZONE b.timezone)::date=p_date)
    OR (p_date IS NULL AND extract(dow FROM s.starts_at AT TIME ZONE b.timezone)=p_weekday AND (s.starts_at AT TIME ZONE b.timezone)::time<p_end AND (s.ends_at AT TIME ZONE b.timezone)::time>p_start)); $$;

CREATE FUNCTION public.hms_v5_break_add(p_org uuid,p_branch uuid,p_doctor uuid,p_weekday integer,p_start time,p_end time,p_label text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb; bid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_weekday NOT BETWEEN 0 AND 6 OR p_start IS NULL OR p_end IS NULL OR p_start>=p_end THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 c:=hms_private.schedule_conflicts(p_org,p_branch,p_doctor,p_weekday,p_start,p_end,NULL);
 IF jsonb_array_length(c)>0 THEN RETURN jsonb_build_object('ok',false,'conflicts',c); END IF;
 INSERT INTO hms.doctor_breaks(organization_id,branch_id,doctor_id,weekday,start_local,end_local,label) VALUES(p_org,p_branch,p_doctor,p_weekday,p_start,p_end,nullif(trim(p_label),'')) RETURNING id INTO bid;
 UPDATE hms.appointment_slots s SET enabled=false FROM hms.branches b WHERE b.id=s.branch_id AND s.organization_id=p_org AND s.branch_id=p_branch AND s.doctor_id=p_doctor AND s.kind='bookable' AND s.starts_at>now()
  AND extract(dow FROM s.starts_at AT TIME ZONE b.timezone)=p_weekday AND (s.starts_at AT TIME ZONE b.timezone)::time<p_end AND (s.ends_at AT TIME ZONE b.timezone)::time>p_start;
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.break.add','doctor',p_doctor);
 RETURN jsonb_build_object('ok',true,'id',bid);
END; $$;
CREATE FUNCTION public.hms_v5_break_remove(p_org uuid,p_branch uuid,p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE br hms.doctor_breaks%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 DELETE FROM hms.doctor_breaks WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch RETURNING * INTO br;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 -- switched-off, unbooked slots inside the former break come back (the generator re-checks everything else at the next run)
 UPDATE hms.appointment_slots s SET enabled=true FROM hms.branches b WHERE b.id=s.branch_id AND s.organization_id=p_org AND s.branch_id=p_branch AND s.doctor_id=br.doctor_id AND s.kind='bookable' AND NOT s.enabled AND s.starts_at>now()
  AND extract(dow FROM s.starts_at AT TIME ZONE b.timezone)=br.weekday AND (s.starts_at AT TIME ZONE b.timezone)::time<br.end_local AND (s.ends_at AT TIME ZONE b.timezone)::time>br.start_local
  AND NOT EXISTS(SELECT 1 FROM hms.doctor_leaves l WHERE l.organization_id=p_org AND l.doctor_id=s.doctor_id AND tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
  AND NOT EXISTS(SELECT 1 FROM hms.branch_holidays h WHERE h.organization_id=p_org AND h.branch_id=p_branch AND h.on_date=(s.starts_at AT TIME ZONE b.timezone)::date);
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.break.remove','doctor',br.doctor_id);
END; $$;
CREATE FUNCTION public.hms_v5_holiday_add(p_org uuid,p_branch uuid,p_date date,p_label text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c jsonb; hid uuid;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 IF p_date IS NULL OR p_date<current_date OR p_label IS NULL OR length(trim(p_label)) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
 c:=hms_private.schedule_conflicts(p_org,p_branch,NULL,0,'00:00','23:59',p_date);
 IF jsonb_array_length(c)>0 THEN RETURN jsonb_build_object('ok',false,'conflicts',c); END IF;
 INSERT INTO hms.branch_holidays(organization_id,branch_id,on_date,label) VALUES(p_org,p_branch,p_date,trim(p_label)) ON CONFLICT DO NOTHING RETURNING id INTO hid;
 UPDATE hms.appointment_slots s SET enabled=false FROM hms.branches b WHERE b.id=s.branch_id AND s.organization_id=p_org AND s.branch_id=p_branch AND s.kind='bookable' AND s.starts_at>now() AND (s.starts_at AT TIME ZONE b.timezone)::date=p_date;
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.holiday.add','branch',p_branch);
 RETURN jsonb_build_object('ok',true,'id',hid);
END; $$;
CREATE FUNCTION public.hms_v5_holiday_remove(p_org uuid,p_branch uuid,p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h hms.branch_holidays%ROWTYPE;
BEGIN
 IF NOT hms_private.staff_permission(p_org,p_branch,'settings.manage') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 DELETE FROM hms.branch_holidays WHERE id=p_id AND organization_id=p_org AND branch_id=p_branch RETURNING * INTO h;
 IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
 UPDATE hms.appointment_slots s SET enabled=true FROM hms.branches b WHERE b.id=s.branch_id AND s.organization_id=p_org AND s.branch_id=p_branch AND s.kind='bookable' AND NOT s.enabled AND s.starts_at>now() AND (s.starts_at AT TIME ZONE b.timezone)::date=h.on_date
  AND NOT EXISTS(SELECT 1 FROM hms.doctor_leaves l WHERE l.organization_id=p_org AND l.doctor_id=s.doctor_id AND tstzrange(l.starts_at,l.ends_at,'[)') && tstzrange(s.starts_at,s.ends_at,'[)'))
  AND NOT EXISTS(SELECT 1 FROM hms.doctor_breaks br WHERE br.organization_id=p_org AND br.branch_id=p_branch AND br.doctor_id=s.doctor_id AND br.weekday=extract(dow FROM h.on_date) AND br.start_local<(s.ends_at AT TIME ZONE b.timezone)::time AND br.end_local>(s.starts_at AT TIME ZONE b.timezone)::time);
 PERFORM hms_private.v3_audit(p_org,p_branch,'schedule.holiday.remove','branch',p_branch);
END; $$;

-- ================================================================================================= grants
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA hms_private FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN
  ('hms_v5_walkin_create','hms_v5_opd_board','hms_v5_queue_action','hms_v5_queue_call_next','hms_v5_queue_priority','hms_v5_queue_transfer','hms_v5_followup_book','hms_v5_schedule_overview','hms_v5_schedule_settings_set','hms_v5_doctor_capacity_set','hms_v5_break_add','hms_v5_break_remove','hms_v5_holiday_add','hms_v5_holiday_remove') LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated,service_role',r.sig);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.sig);
 END LOOP;
END $$;
COMMIT;
