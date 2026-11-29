'use strict';
// Shared helpers for the real-database test suite (Phase 0).
// Targets the LOCAL disposable Supabase stack (`supabase start`, project hms-phase0-local) or the identical
// CI-provided stack. guard.cjs refuses to run unless that exact stack is positively identified, and nothing
// here ever reads hosted-project credentials.
const { spawnSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { createHmac, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const STATE_DIR = path.join(__dirname, '.state');
const STATE_FILE = path.join(STATE_DIR, 'fixtures.json');
const portalRequire = createRequire(path.join(ROOT, 'apps/portal/package.json'));
const { createClient } = portalRequire('@supabase/supabase-js');

const guard = require('./guard.cjs');
let cachedEnv;

function parseEnvOutput(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/** Stack coordinates. Override with HMS_TEST_API_URL / HMS_TEST_DB_URL / HMS_TEST_ANON_KEY / HMS_TEST_SERVICE_KEY. */
function stackEnv() {
  if (cachedEnv) return cachedEnv;
  let e = {
    API_URL: process.env.HMS_TEST_API_URL,
    DB_URL: process.env.HMS_TEST_DB_URL,
    ANON_KEY: process.env.HMS_TEST_ANON_KEY,
    SERVICE_ROLE_KEY: process.env.HMS_TEST_SERVICE_KEY,
  };
  if (!e.API_URL || !e.DB_URL || !e.ANON_KEY || !e.SERVICE_ROLE_KEY) {
    const wd = process.env.HMS_SUPABASE_WORKDIR ? ['--workdir', process.env.HMS_SUPABASE_WORKDIR] : [];
    const r = spawnSync('supabase', ['status', '-o', 'env', ...wd], {
      cwd: ROOT,
      encoding: 'utf8',
      shell: process.platform === 'win32',
    });
    if (r.status !== 0)
      throw new Error(
        'Local Supabase stack not running (supabase status failed): ' + (r.stderr || '').trim(),
      );
    e = { ...parseEnvOutput(r.stdout), ...Object.fromEntries(Object.entries(e).filter(([, v]) => v)) };
  }
  for (const k of ['API_URL', 'DB_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY'])
    if (!e[k]) throw new Error('Missing stack setting ' + k);
  assertDisposable(e);
  cachedEnv = e;
  return e;
}

/** Positive identification of the disposable stack (opt-in, ports, container, DB identity). See guard.cjs. */
function assertDisposable(e) {
  guard.assertDisposable(e);
}

function psqlRaw(sql, { input } = {}) {
  const e = stackEnv();
  const args = [e.DB_URL, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'];
  if (input === undefined) args.push('-c', sql);
  else args.push('-f', '-');
  const r = spawnSync('psql', args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('psql failed: ' + (r.stderr || r.error || '').toString().trim());
  return r.stdout.trim();
}

/** Run SQL as the database owner. Returns text. */
const sql = (text) => psqlRaw(text);
/** Run a SELECT and return rows as objects. */
function rows(select) {
  const out = psqlRaw(`select coalesce(json_agg(t),'[]'::json) from (${select}) t`);
  return JSON.parse(out || '[]');
}
const one = (select) => rows(select)[0];
const scalar = (select) => {
  const r = one(select);
  return r ? Object.values(r)[0] : undefined;
};
const script = (text) => psqlRaw('', { input: text });

function base32Decode(s) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits). */
function totp(secret, offsetSteps = 0) {
  const counter = Math.floor(Date.now() / 30000) + offsetSteps;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
  return code;
}

function newClient(key) {
  const e = stackEnv();
  return createClient(e.API_URL, key || e.ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
const serviceClient = () => newClient(stackEnv().SERVICE_ROLE_KEY);
const anonClient = () => newClient();

function strongPassword() {
  return 'Qa-' + randomBytes(12).toString('base64url') + '-9z!';
}

function loadState() {
  if (!fs.existsSync(STATE_FILE)) throw new Error('Fixtures missing. Run: node tests/db/setup.cjs');
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
}
function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

/** Sign in with a password (email or phone). Returns an AAL1 client. */
async function signIn(user) {
  const c = newClient();
  const creds = user.email
    ? { email: user.email, password: user.password }
    : { phone: user.phone, password: user.password };
  const { error } = await c.auth.signInWithPassword(creds);
  if (error) throw new Error(`sign-in failed for ${user.key}: ${error.message}`);
  return c;
}
/** Sign in and satisfy TOTP. Returns an AAL2 client. Requires an enrolled factor (done in setup). */
async function signInAal2(user) {
  const c = await signIn(user);
  const factors = await c.auth.mfa.listFactors();
  const f = factors.data?.totp?.find((x) => x.status === 'verified');
  if (!f) throw new Error(`no verified TOTP factor for ${user.key}`);
  const ch = await c.auth.mfa.challenge({ factorId: f.id });
  if (ch.error) throw new Error('mfa challenge: ' + ch.error.message);
  let v = await c.auth.mfa.verify({ factorId: f.id, challengeId: ch.data.id, code: totp(user.totpSecret) });
  if (v.error) {
    // allow one step of clock skew
    const ch2 = await c.auth.mfa.challenge({ factorId: f.id });
    v = await c.auth.mfa.verify({
      factorId: f.id,
      challengeId: ch2.data.id,
      code: totp(user.totpSecret, -1),
    });
  }
  if (v.error) throw new Error('mfa verify: ' + v.error.message);
  return c;
}

/** Call an RPC and normalise the outcome. */
async function rpc(client, name, args = {}) {
  const { data, error } = await client.rpc(name, args);
  return error
    ? { ok: false, data: null, message: String(error.message || ''), code: error.code || '' }
    : { ok: true, data, message: '', code: '' };
}
const AUTHZ_MESSAGES = new Set(['FORBIDDEN', 'AUTH_REQUIRED', 'FORBIDDEN_OR_INVALID_TRANSITION']);
/** True when the outcome is an authorization refusal (not a business-rule error). */
const isDenied = (r) =>
  !r.ok && (AUTHZ_MESSAGES.has(r.message) || r.code === '42501' || /permission denied/i.test(r.message));

/** Raw REST call to a table in a given schema, to prove direct table access is closed. */
async function restTable(token, schema, table) {
  const e = stackEnv();
  const res = await fetch(`${e.API_URL}/rest/v1/${table}?select=*&limit=1`, {
    headers: { apikey: e.ANON_KEY, Authorization: `Bearer ${token}`, 'Accept-Profile': schema },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  return { status: res.status, body };
}

async function parallel(n, fn) {
  return Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
}

module.exports = {
  ROOT,
  stackEnv,
  assertDisposable,
  guard,
  sql,
  rows,
  one,
  scalar,
  script,
  totp,
  newClient,
  serviceClient,
  anonClient,
  strongPassword,
  loadState,
  saveState,
  signIn,
  signInAal2,
  rpc,
  isDenied,
  restTable,
  parallel,
  createClient,
};
