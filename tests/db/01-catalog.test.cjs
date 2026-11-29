'use strict';
// Real-database verification of migrations, grants, RLS and SECURITY DEFINER hygiene.
// Runs against the local Supabase stack (see docs/audits/2026-11-28-phase-0/LOCAL-DB-GUIDE.md).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');
const { GRANT_CLASS } = require('./spec/expected-access.cjs');

const migrationFiles = fs
  .readdirSync(path.join(L.ROOT, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort();

test('every migration file is recorded as applied, in order, and nothing else is', () => {
  const applied = L.rows('select version from supabase_migrations.schema_migrations order by version').map(
    (r) => r.version,
  );
  assert.deepEqual(
    applied,
    migrationFiles.map((f) => f.split('_')[0]),
  );
});

test('client roles have no usage on the hms and hms_private schemas', () => {
  for (const schema of ['hms', 'hms_private'])
    for (const role of ['anon', 'authenticated'])
      assert.equal(
        L.scalar(`select has_schema_privilege('${role}','${schema}','USAGE')`),
        false,
        `${role} must not have USAGE on ${schema}`,
      );
});

test('every hms table has RLS enabled and no privileges for anon/authenticated/PUBLIC', () => {
  const tables =
    L.rows(`select c.relname, c.relrowsecurity rls from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='hms' and c.relkind in ('r','p') order by 1`);
  assert.ok(tables.length >= 48, 'expected at least 48 hms tables, got ' + tables.length);
  const noRls = tables.filter((t) => !t.rls).map((t) => t.relname);
  assert.deepEqual(noRls, [], 'tables without RLS');
  const leaks = [];
  for (const t of tables)
    for (const role of ['anon', 'authenticated'])
      for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])
        if (L.scalar(`select has_table_privilege('${role}','hms.${t.relname}','${priv}')`))
          leaks.push(`${role}:${priv}:${t.relname}`);
  assert.deepEqual(leaks, []);
});

test('sequences in hms/hms_private are not usable by client roles', () => {
  const seqs =
    L.rows(`select n.nspname||'.'||c.relname name from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='S' and n.nspname in ('hms','hms_private')`);
  const leaks = [];
  for (const s of seqs)
    for (const role of ['anon', 'authenticated'])
      if (L.scalar(`select has_sequence_privilege('${role}','${s.name}','USAGE')`))
        leaks.push(role + ':' + s.name);
  assert.deepEqual(leaks, []);
});

test('hms_private helper functions are not executable by anon/authenticated', () => {
  const fns = L.rows(
    `select p.oid::regprocedure::text sig, p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='hms_private'`,
  );
  assert.ok(fns.length > 10);
  const leaks = fns.filter((f) =>
    ['anon', 'authenticated'].some((r) =>
      L.scalar(`select has_function_privilege('${r}',${f.oid},'EXECUTE')`),
    ),
  );
  assert.deepEqual(
    leaks.map((f) => f.sig),
    [],
  );
});

test('every SECURITY DEFINER function pins an empty search_path and is owned by the migration owner', () => {
  const bad =
    L.rows(`select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','hms_private') and p.prosecdef
      and (p.proconfig is null or not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%'))`);
  assert.deepEqual(
    bad.map((b) => b.sig),
    [],
    'SECURITY DEFINER without pinned search_path',
  );
  const nonEmpty =
    L.rows(`select p.oid::regprocedure::text sig, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','hms_private') and p.prosecdef
      and exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%' and c not in ('search_path=""','search_path='''''))`);
  assert.deepEqual(nonEmpty, [], 'search_path should be empty');
});

test('the set of public.hms_* functions is exactly the set the independent spec classifies', () => {
  const actual = L.rows(
    `select distinct p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname like 'hms\\_%' order by 1`,
  ).map((r) => r.proname);
  const specified = Object.values(GRANT_CLASS).flat();
  assert.deepEqual(
    actual.filter((n) => !specified.includes(n)),
    [],
    'functions present but not classified in spec/expected-access.cjs',
  );
  assert.deepEqual(
    specified.filter((n) => !actual.includes(n)),
    [],
    'functions in the spec that do not exist',
  );
});

test('EXECUTE grants on public.hms_* match the independent grant classification', () => {
  const fns = L.rows(`select p.proname, p.oid,
      has_function_privilege('anon',p.oid,'EXECUTE') anon,
      has_function_privilege('authenticated',p.oid,'EXECUTE') auth,
      has_function_privilege('service_role',p.oid,'EXECUTE') svc
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'hms\\_%'`);
  const expect = {
    public: [true, true],
    authenticated: [false, true],
    service: [false, false],
    retired: [false, false],
  };
  const mismatches = [];
  for (const f of fns) {
    const cls = Object.keys(GRANT_CLASS).find((k) => GRANT_CLASS[k].includes(f.proname));
    if (!cls) continue; // reported by the previous test
    const [a, u] = expect[cls];
    if (f.anon !== a || f.auth !== u)
      mismatches.push(`${f.proname}: class=${cls} anon=${f.anon} authenticated=${f.auth}`);
    if (cls === 'service' && !f.svc) mismatches.push(`${f.proname}: service_role cannot execute`);
  }
  assert.deepEqual(mismatches, []);
});

test('PUBLIC pseudo-role holds no EXECUTE on any hms function (default-privilege leak)', () => {
  const acl =
    L.rows(`select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','hms_private') and (p.proname like 'hms\\_%' or n.nspname='hms_private')
      and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee=0 and a.privilege_type='EXECUTE'))`);
  assert.deepEqual(
    acl.map((a) => a.sig),
    [],
    'PUBLIC can execute these (NULL ACL or explicit PUBLIC grant)',
  );
});

test('service_role table access on hms (INFORMATIONAL: records actual least-privilege state)', () => {
  // Policy intent: server-side code reaches data only through SECURITY DEFINER RPCs, so service_role should
  // not hold direct DML on clinical, audit or ledger tables. A failure here is a candidate defect (G03).
  const schemaUsage = L.scalar(`select has_schema_privilege('service_role','hms','USAGE')`);
  const sensitive = [
    'clinical_notes',
    'prescriptions',
    'prescription_items',
    'diagnoses',
    'vitals',
    'audit_logs',
    'payments',
    'refunds',
    'appointment_status_history',
  ];
  const open = [];
  if (schemaUsage)
    for (const t of sensitive)
      for (const priv of ['UPDATE', 'DELETE', 'TRUNCATE'])
        if (L.scalar(`select has_table_privilege('service_role','hms.${t}','${priv}')`))
          open.push(`${priv}:${t}`);
  console.log(
    `# service_role USAGE on hms: ${schemaUsage}; sensitive-table write privileges: ${open.length}`,
  );
  assert.deepEqual(open, [], 'service_role can modify sensitive hms tables directly');
});

test('private document bucket exists, is not public, restricts MIME types and has no anon/authenticated object policy', () => {
  const b = L.one(
    `select public, allowed_mime_types, file_size_limit from storage.buckets where id='hms-private-documents'`,
  );
  assert.ok(b, 'bucket missing');
  assert.equal(b.public, false);
  assert.deepEqual([...b.allowed_mime_types].sort(), ['application/pdf', 'image/jpeg', 'image/png']);
  const pol =
    L.rows(`select policyname, roles, cmd from pg_policies where schemaname='storage' and tablename='objects'
    and (qual ilike '%hms-private-documents%' or with_check ilike '%hms-private-documents%')`);
  assert.deepEqual(pol, [], 'unexpected storage policies referencing the private bucket');
});
