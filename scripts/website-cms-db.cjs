// Disposable local PostgreSQL harness. Never reads application credentials or accepts a hosted target.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const configPath = path.resolve('review/website-phase7/database-workspace.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
const workspace = path.resolve(config.workspace),
  temp = path.resolve(os.tmpdir());
if (
  config.port !== 57432 ||
  !workspace.startsWith(temp + path.sep) ||
  !path.basename(workspace).startsWith('rm-hospital-phase7-') ||
  !fs
    .readFileSync(path.join(workspace, 'phase7-disposable.txt'), 'utf8')
    .includes('hms website phase7 disposable PostgreSQL; synthetic only')
)
  throw Error('Not an owned disposable database.');
const binary = process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin/psql.exe' : 'psql';
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^PG[A-Z_]|SUPABASE|HMS_/.test(key)),
);
Object.assign(env, { PGCLIENTENCODING: 'UTF8', PGPASSFILE: path.join(workspace, 'no-password-file') });
function sql(query, database = config.database || 'postgres') {
  if (database !== 'postgres' && !/^phase7_[a-z0-9_]+$/.test(database))
    throw Error('Only a disposable Phase 7 database is accepted.');
  return execFileSync(
    binary,
    [
      '-X',
      '-w',
      '-h',
      '127.0.0.1',
      '-p',
      '57432',
      '-U',
      'postgres',
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-qAt',
    ],
    { input: query, encoding: 'utf8', env, stdio: ['pipe', 'pipe', 'pipe'] },
  ).trim();
}
const actual = sql("SELECT current_setting('data_directory');", 'postgres');
if (path.resolve(actual) !== path.resolve(config.dataDir))
  throw Error('The listening database does not match this owned disposable cluster.');
const quote = (value) => "'" + String(value).replaceAll("'", "''") + "'";
const actors = {
  editor: '70000000-0000-4000-8000-000000000101',
  reviewer: '70000000-0000-4000-8000-000000000102',
  publisher: '70000000-0000-4000-8000-000000000103',
  outsider: '70000000-0000-4000-8000-000000000104',
  mixed: '70000000-0000-4000-8000-000000000105',
};
const sessions = Object.fromEntries(
  Object.keys(actors).map((name, i) => [
    name,
    `70000000-0000-4000-8000-${String(201 + i).padStart(12, '0')}`,
  ]),
);
const org = '70000000-0000-4000-8000-000000000001',
  branch = '70000000-0000-4000-8000-000000000011';
function asActor(actor, query, role = 'authenticated') {
  if (!['anon', 'authenticated', 'service_role'].includes(role)) throw Error('Unsupported test role.');
  const claims = {
    role,
    aal: 'aal2',
    ...(actors[actor] ? { sub: actors[actor], session_id: sessions[actor] } : {}),
  };
  return sql(
    `DO $$ BEGIN PERFORM set_config('request.jwt.claims',${quote(JSON.stringify(claims))},false); END $$; SET ROLE ${role}; ${query}`,
  );
}
function rpc(actor, name, args = {}, role = 'authenticated') {
  if (!/^hms_[a-z0-9_]+$/.test(name)) throw Error('Unsupported test function.');
  const values = {
    ...(name.startsWith('hms_website_public_') || name.startsWith('hms_public_') || name === 'hms_catalog'
      ? {}
      : { p_org: org, p_branch: branch }),
    ...args,
  };
  const sqlValue = (value) =>
    value === null
      ? 'NULL'
      : typeof value === 'object'
        ? quote(JSON.stringify(value)) + '::jsonb'
        : typeof value === 'number'
          ? String(value)
          : quote(value);
  const result = asActor(
    actor,
    `SELECT public.${name}(${Object.entries(values)
      .map(([key, value]) => `${key} => ${sqlValue(value)}`)
      .join(',')});`,
    role,
  );
  if (result === '') return null;
  try {
    return JSON.parse(result);
  } catch {
    return result;
  }
}
module.exports = { sql, asActor, rpc, quote, config, configPath, actors, sessions, org, branch, workspace };
if (require.main === module && process.argv.includes('--initialize')) {
  const database = 'phase7_contracts_' + Date.now();
  sql('CREATE DATABASE ' + database + ';', 'postgres');
  config.database = database;
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
  sql(fs.readFileSync('tests/website-cms-bootstrap.sql', 'utf8'));
  for (const file of fs
    .readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    sql(fs.readFileSync(path.join('supabase/migrations', file), 'utf8'));
  console.log(
    'PASS: all baseline and Phase 7 migrations applied to a new owned disposable PostgreSQL database. No hosted system was accessed.',
  );
}
