'use strict';
// V-1: the project's four SQL verification scripts must pass on a correctly migrated database AND must fail when
// a grant regresses. The retired RPCs (migration 018) are asserted closed, never re-granted to satisfy a script.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');

const dir = path.join(L.ROOT, 'supabase', 'tests');
const read = (n) => fs.readFileSync(path.join(dir, n), 'utf8');
const SCRIPTS = [
  'verify_baseline.sql',
  'verify_live.sql',
  'verify_clinical_notifications.sql',
  'verify_cancellation_history.sql',
];

for (const name of SCRIPTS)
  test(`${name} passes on a freshly migrated database`, () => {
    L.script(read(name)); // throws on any non-zero psql exit (ON_ERROR_STOP)
  });

test('verify_live.sql fails when a retired RPC is re-granted to a browser role (negative control)', () => {
  assert.throws(
    () =>
      L.script(
        `begin; grant execute on function public.hms_book_self(text,text,uuid,text,text,uuid,text,boolean,bigint) to authenticated;\n${read('verify_live.sql')}\nrollback;`,
      ),
    /Retired RPC is executable by a browser role/,
  );
});

test('verify_live.sql fails when a payment gateway function is opened to authenticated (negative control)', () => {
  assert.throws(
    () =>
      L.script(
        `begin; do $$ declare f record; begin for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='hms_capture_payment' loop execute format('grant execute on function %s to authenticated', f.sig); end loop; end $$;\n${read('verify_live.sql')}\nrollback;`,
      ),
    /Invalid gateway privilege: hms_capture_payment/,
  );
});

test('verify_live.sql fails when a staff RPC is opened to anon (negative control)', () => {
  assert.throws(
    () =>
      L.script(
        `begin; do $$ declare f record; begin for f in select p.oid::regprocedure sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='hms_staff_patients' loop execute format('grant execute on function %s to anon', f.sig); end loop; end $$;\n${read('verify_live.sql')}\nrollback;`,
      ),
    /Invalid workforce\/patient RPC privilege: hms_staff_patients/,
  );
});
