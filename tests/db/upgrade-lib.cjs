'use strict';
// Shared by upgrade.cjs and upgrade-verify.test.cjs. Row hashes are taken over the columns a table had AT THE BASE
// version only, so a migration that ADDS columns (chain columns, lifecycle phase, ...) is not mistaken for a change
// to existing data, while any change to an existing value is still caught.
const L = require('./lib.cjs');

const TABLES_018 = [
  'organizations',
  'branches',
  'profiles',
  'memberships',
  'membership_branches',
  'user_roles',
  'doctors',
  'patients',
  'patient_branches',
  'appointments',
  'appointment_status_history',
  'invoices',
  'payments',
  'payment_orders',
  'care_assignments',
  'encounters',
  'clinical_notes',
  'audit_logs',
];
const TABLES_019_EXTRA = ['staff_onboarding', 'security_events', 'security_policy'];
const columnsOf = (t) =>
  L.rows(
    `select column_name c from information_schema.columns where table_schema='hms' and table_name='${t}' order by ordinal_position`,
  ).map((r) => r.c);
function project(table, cols) {
  const list = cols.map((c) => `'${c}'`).join(',');
  return L.one(
    `select count(*)::int as n, md5(coalesce(string_agg(x,',' order by x),'')) as h from (
       select (select jsonb_object_agg(k,v) from jsonb_each(to_jsonb(t)) e(k,v) where k in (${list}))::text x from hms.${table} t) q`,
  );
}
function snapshot(base) {
  const tables = base >= '202611240019' ? [...TABLES_018, ...TABLES_019_EXTRA] : TABLES_018;
  const out = {};
  for (const t of tables) {
    const cols = columnsOf(t);
    out[t] = { cols, ...project(t, cols) };
  }
  return out;
}
const latestMigration = () => {
  const fs = require('node:fs');
  const path = require('node:path');
  return fs
    .readdirSync(path.join(L.ROOT, 'supabase', 'migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .pop()
    .slice(0, 12);
};
module.exports = { snapshot, project, columnsOf, latestMigration, TABLES_018, TABLES_019_EXTRA };
