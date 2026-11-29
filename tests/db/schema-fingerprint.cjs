'use strict';
// Deterministic fingerprint of the application schema (tables, columns, constraints, indexes, function bodies,
// triggers, policies and privileges). Used to prove that applying the migrations from scratch is reproducible.
const L = require('./lib.cjs');

const parts = {
  columns: `select table_schema||'.'||table_name||'.'||column_name||':'||data_type||':'||is_nullable||':'||coalesce(column_default,'') x
    from information_schema.columns where table_schema in ('hms','hms_private') order by 1`,
  constraints: `select conrelid::regclass::text||'.'||conname||':'||pg_get_constraintdef(oid) x from pg_constraint
    where connamespace in ('hms'::regnamespace,'hms_private'::regnamespace) order by 1`,
  indexes: `select indexdef x from pg_indexes where schemaname in ('hms','hms_private') order by 1`,
  functions: `select p.oid::regprocedure::text||':'||md5(pg_get_functiondef(p.oid))||':'||coalesce(p.proacl::text,'') x
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','hms_private') and (p.proname like 'hms_%' or n.nspname='hms_private') order by 1`,
  triggers: `select tgrelid::regclass::text||':'||tgname||':'||pg_get_triggerdef(oid) x from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'hms.%' order by 1`,
  policies: `select schemaname||'.'||tablename||':'||policyname||':'||coalesce(qual,'')||':'||coalesce(with_check,'') x from pg_policies where schemaname in ('hms','storage') and (schemaname='hms' or policyname ilike '%hms%') order by 1`,
  tableAcl: `select c.oid::regclass::text||':'||coalesce(c.relacl::text,'')||':'||c.relrowsecurity x from pg_class c where c.relnamespace in ('hms'::regnamespace,'hms_private'::regnamespace) and c.relkind in ('r','S') order by 1`,
  refdata: `select 'role:'||key x from hms.roles union all select 'perm:'||key from hms.permissions union all select 'rp:'||role_key||'/'||permission_key from hms.role_permissions order by 1`,
  migrations: `select version x from supabase_migrations.schema_migrations order by 1`,
};
function fingerprint() {
  const out = {};
  for (const [k, q] of Object.entries(parts)) {
    const rows = L.rows(q).map((r) => r.x);
    out[k] = {
      count: rows.length,
      md5: require('node:crypto').createHash('md5').update(rows.join('\n')).digest('hex'),
    };
  }
  return out;
}
if (require.main === module) console.log(JSON.stringify(fingerprint(), null, 2));
module.exports = { fingerprint };
