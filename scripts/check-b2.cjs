'use strict';
// Owner connectivity check for the Backblaze B2 settings in apps/portal/.env.local (or the environment).
//
//   pnpm check:b2
//
// Writes one tiny synthetic object under healthcheck/, reads it back, deletes it and confirms it is gone, using exactly the code
// the portal uses for staff-scanned prescriptions (apps/portal/lib/server/document-store.ts). It never prints a setting or a secret
// and touches no patient data. It reads only the HMS_B2_* names from the env file. It needs the real bucket, so it is run by the
// owner (or by Claude only when asked) after the application key has been added.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');

const envFile = path.join(__dirname, '..', 'apps', 'portal', '.env.local');
try {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(HMS_B2_[A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {
  /* No env file: rely on the process environment. */
}

const { b2State, b2Put, b2Get, b2Delete } = require('../apps/portal/lib/server/document-store.ts');
const step = (name, ok, detail = '') =>
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' - ' + detail : ''}`);

(async () => {
  const state = b2State();
  step(
    'settings present',
    state === 'on',
    state === 'on'
      ? ''
      : state === 'off'
        ? 'HMS_B2_KEY_ID / HMS_B2_APPLICATION_KEY are empty'
        : 'a key is set but the endpoint (https), region or bucket is missing',
  );
  if (state !== 'on') process.exit(1);
  const key = `healthcheck/${crypto.randomUUID()}`,
    bytes = new Uint8Array(Buffer.from('hms-b2-healthcheck ' + new Date().toISOString())),
    hint =
      'see the error name above; 403 usually means the key lacks a capability or is not restricted to this bucket';
  let failed = false;
  const run = async (name, fn) => {
    try {
      const detail = await fn();
      step(name, true, detail || '');
    } catch (error) {
      failed = true;
      step(name, false, error instanceof Error ? error.message + ' (' + hint + ')' : 'error');
    }
  };
  await run('write an object', () => b2Put(key, bytes, 'text/plain'));
  await run('read it back unchanged', async () => {
    const got = await b2Get(key);
    if (!got || Buffer.compare(Buffer.from(got.bytes), Buffer.from(bytes)) !== 0)
      throw new Error('content mismatch');
  });
  await run('delete it', () => b2Delete(key));
  await run('it is gone for the portal', async () => {
    if ((await b2Get(key)) !== null) throw new Error('still readable');
  });
  console.log(
    failed
      ? 'Result: NOT ready. Fix the failing step; nothing sensitive was stored.'
      : 'Result: ready. Note: while the bucket keeps all file versions a delete only hides the file; set the lifecycle rule to purge hidden versions.',
  );
  process.exit(failed ? 1 : 0);
})();
