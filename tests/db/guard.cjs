'use strict';
// Fail-closed safety guard for the destructive database test harness (Phase 1A, task A1).
//
// A loopback address alone does not prove a database is the disposable test stack: another local project's
// database, or a port-forwarded remote database, is also reachable through localhost. Every check below must
// pass independently, and any mismatch aborts before anything is changed:
//   1. explicit opt-in  (HMS_TEST_DESTRUCTIVE_OK must equal the expected project id)
//   2. expected endpoints (loopback host AND the exact API and database ports of this project's stack)
//   3. expected project identity in supabase/config.toml
//   4. Docker identity (the project's database container publishes exactly the connected port)
//   5. database identity (the server behind the connection has the same system identifier as that container)
//   6. a test-only marker inside the database, required before any truncation or reset
// There is no override for checks 2-6. Nothing here reads hosted-project credentials.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const EXPECTED = Object.freeze({
  projectId: 'hms-phase0-local',
  apiPort: '55321',
  dbPort: '55322',
  dbName: 'postgres',
  dbContainer: 'supabase_db_hms-phase0-local',
  markerNote: 'hms-disposable-test-database:v1',
});
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

function run(cmd, args, input) {
  return spawnSync(cmd, args, { encoding: 'utf8', input, timeout: 30000, windowsHide: true });
}
const hostOf = (u) => new URL(u).hostname.replace(/^\[|\]$/g, '');
const portOf = (u) => new URL(u).port;
function psql(dbUrl, sql) {
  const r = run('psql', [dbUrl, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (r.status !== 0) throw new Error((r.stderr || String(r.error) || 'psql failed').trim());
  return r.stdout.trim();
}

/** Returns the list of failed checks (empty = this really is the disposable stack). Never throws. */
function problems(e, { requireMarker = false } = {}) {
  const bad = [];
  if (process.env.HMS_TEST_DESTRUCTIVE_OK !== EXPECTED.projectId)
    bad.push(
      `opt-in missing: set HMS_TEST_DESTRUCTIVE_OK=${EXPECTED.projectId} to allow destructive test setup`,
    );
  try {
    if (!LOOPBACK.has(hostOf(e.API_URL))) bad.push(`API host ${hostOf(e.API_URL)} is not loopback`);
    if (!LOOPBACK.has(hostOf(e.DB_URL))) bad.push(`DB host ${hostOf(e.DB_URL)} is not loopback`);
    if (portOf(e.API_URL) !== EXPECTED.apiPort)
      bad.push(`API port ${portOf(e.API_URL)} is not the expected ${EXPECTED.apiPort}`);
    if (portOf(e.DB_URL) !== EXPECTED.dbPort)
      bad.push(`DB port ${portOf(e.DB_URL)} is not the expected ${EXPECTED.dbPort}`);
    if (new URL(e.DB_URL).pathname.replace(/^\//, '') !== EXPECTED.dbName)
      bad.push(`DB name is not ${EXPECTED.dbName}`);
  } catch (err) {
    bad.push('stack URLs are not parseable: ' + err.message);
  }
  try {
    const cfg = fs.readFileSync(path.join(ROOT, 'supabase', 'config.toml'), 'utf8');
    const m = cfg.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
    if (!m || m[1] !== EXPECTED.projectId)
      bad.push(
        `supabase/config.toml project_id is "${m ? m[1] : 'missing'}", expected ${EXPECTED.projectId}`,
      );
  } catch (err) {
    bad.push('cannot read supabase/config.toml: ' + err.message);
  }
  // Never open a connection to an endpoint that already failed the static checks (it may be a remote database).
  if (bad.length) return bad;
  // Docker identity: the project's DB container must publish exactly the connected port.
  const insp = run('docker', [
    'inspect',
    EXPECTED.dbContainer,
    '--format',
    '{{json .NetworkSettings.Ports}}',
  ]);
  let containerOk = false;
  if (insp.status !== 0) bad.push(`Docker container ${EXPECTED.dbContainer} not found (is the stack up?)`);
  else {
    try {
      const ports = JSON.parse(insp.stdout.trim())['5432/tcp'] || [];
      containerOk = ports.some((p) => p.HostPort === EXPECTED.dbPort);
      if (!containerOk)
        bad.push(`container ${EXPECTED.dbContainer} does not publish port ${EXPECTED.dbPort}`);
    } catch {
      bad.push('cannot parse Docker port mapping');
    }
  }
  // Database identity: same server (system identifier) behind the connection and inside that container.
  if (containerOk) {
    try {
      const viaUrl = psql(e.DB_URL, 'select system_identifier from pg_control_system()');
      const inside = run('docker', [
        'exec',
        EXPECTED.dbContainer,
        'psql',
        '-U',
        'postgres',
        '-d',
        EXPECTED.dbName,
        '-X',
        '-q',
        '-t',
        '-A',
        '-c',
        'select system_identifier from pg_control_system()',
      ]);
      if (inside.status !== 0 || !viaUrl || inside.stdout.trim() !== viaUrl)
        bad.push('database system identifier does not match the project container');
      const dbname = psql(e.DB_URL, 'select current_database()');
      if (dbname !== EXPECTED.dbName) bad.push(`connected database is ${dbname}`);
    } catch (err) {
      bad.push('cannot verify database identity: ' + err.message);
    }
  }
  if (requireMarker && bad.length === 0) {
    try {
      const note = psql(
        e.DB_URL,
        `select coalesce((select note from hms_test.marker where note like 'hms-disposable-test-database:%' limit 1),'')`,
      );
      if (note !== EXPECTED.markerNote) bad.push('disposable-test marker missing in the database');
    } catch {
      bad.push('disposable-test marker missing in the database');
    }
  }
  return bad;
}

function assertDisposable(e, opts) {
  const bad = problems(e, opts);
  if (bad.length)
    throw new Error(
      'REFUSING to run destructive test setup. This is not positively identified as the disposable test stack:\n - ' +
        bad.join('\n - '),
    );
}

/** Writes the marker. Only reachable after every identity check passed. */
function initMarker(e) {
  assertDisposable(e);
  psql(
    e.DB_URL,
    `create schema if not exists hms_test; create table if not exists hms_test.marker(created_at timestamptz default now(), note text);
     delete from hms_test.marker where note like 'hms-disposable-test-database:%';
     insert into hms_test.marker(note) values ('${EXPECTED.markerNote}')`,
  );
}

/**
 * The only place that deletes synthetic data. Re-verifies everything including the marker immediately before.
 * Keeps the reference tables (roles, permissions, role_permissions) that migrations seed.
 */
function destroySyntheticData(e) {
  assertDisposable(e, { requireMarker: true });
  psql(
    e.DB_URL,
    // Migration 022 blocks TRUNCATE/DELETE on protected tables for everyone. This guarded, disposable-database-only
    // routine is the one place that legitimately resets synthetic data, so it switches ordinary triggers off for ITS
    // session (requires the superuser of the local stack; refused by assertDisposable above on anything else).
    `set session_replication_role = replica;
     do $$ declare t record; begin
       for t in select tablename from pg_tables where schemaname='hms' and tablename not in ('roles','permissions','role_permissions') loop
         execute format('truncate table hms.%I restart identity cascade', t.tablename);
       end loop;
     end $$;
     -- back to normal for the Auth cleanup so its cascades (identities, factors, sessions) still run
     reset session_replication_role;
     delete from auth.users where email like '%@qa.example.test' or phone like '919000%'`,
  );
}

module.exports = { EXPECTED, problems, assertDisposable, initMarker, destroySyntheticData };
