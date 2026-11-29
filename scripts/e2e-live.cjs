'use strict';
// LIVE-mode browser tests against the DISPOSABLE local Supabase stack (Phase 1B.6).
//
// What it does, in order:
//   1. Runs the same guard the database tests use (opt-in, ports, container, database identity). Refuses otherwise.
//   2. Seeds synthetic fixtures (tests/db/setup.cjs; destructive, disposable stack only).
//   3. Copies the working tree (tracked + untracked, NO .env files) next to the repository, installs from the lockfile.
//   4. Starts the portal there with `next dev` on a free port in LIVE mode with the local stack's own keys, fake provider
//      credentials, no scanner and a CAPTCHA site key that is a public test value (the widget script is stubbed by the
//      spec, so nothing contacts Cloudflare or any other external service).
//   5. Runs playwright.live.config.ts, then stops the portal and removes the copy (keep with --keep).
// Existing dev servers on 3000/3001 are never touched. Usage:
//   HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local node scripts/e2e-live.cjs [--keep] [-- <playwright args>]
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const L = require('../tests/db/lib.cjs');
const args = process.argv.slice(2);
const keep = args.includes('--keep');
// --reuse=<dir>: iterate on the specs without recopying and reinstalling (only tests/ and the live config are refreshed).
const reuse = (args.find((a) => a.startsWith('--reuse=')) || '').slice(8);
const pwArgs = args.includes('--') ? args.slice(args.indexOf('--') + 1) : [];

function freePort(start) {
  return new Promise((resolve, reject) => {
    const tryPort = (p) => {
      if (p > start + 200) return reject(new Error('no free port found'));
      const s = net.createServer();
      s.once('error', () => tryPort(p + 1));
      s.once('listening', () => s.close(() => resolve(p)));
      s.listen(p, '127.0.0.1');
    };
    tryPort(start);
  });
}
const run = (cmd, a, opts) =>
  spawnSync(cmd, a, { stdio: 'inherit', shell: process.platform === 'win32', ...opts }).status ?? 1;

(async () => {
  const e = L.stackEnv(); // guard: refuses anything but the identified disposable stack
  console.log('Target (identified disposable stack):', e.API_URL);
  if (run('node', ['tests/db/setup.cjs'], { cwd: ROOT }) !== 0) process.exit(2);
  const st = L.loadState();

  const dest = reuse || fs.mkdtempSync(path.join(path.dirname(ROOT), 'hms-e2e-live-'));
  console.log('Isolated copy:', dest, reuse ? '(reused)' : '');
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .filter((f) => !/(^|\/)\.env(\.|$)/.test(f) || /\.example$/.test(f))
    .filter((f) => fs.existsSync(path.join(ROOT, f)));
  for (const f of reuse
    ? files.filter((x) => /^(tests\/|apps\/portal\/|playwright\.live\.config\.ts)/.test(x))
    : files) {
    fs.mkdirSync(path.dirname(path.join(dest, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dest, f));
  }
  // The seeded fixture state is git-ignored; the spec needs it.
  fs.mkdirSync(path.join(dest, 'tests', 'db', '.state'), { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, 'tests', 'db', '.state', 'fixtures.json'),
    path.join(dest, 'tests', 'db', '.state', 'fixtures.json'),
  );
  if (!reuse && run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], { cwd: dest }) !== 0)
    process.exit(2);

  const port = await freePort(3500);
  const origin = `http://localhost:${port}`;
  const portalEnv = {
    ...process.env,
    HMS_DEMO_MODE: 'false',
    NEXT_PUBLIC_PORTAL_URL: origin,
    NEXT_PUBLIC_WEBSITE_URL: 'http://localhost:3000',
    NEXT_PUBLIC_SUPABASE_URL: e.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: e.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: e.SERVICE_ROLE_KEY,
    // Cloudflare's published always-pass TEST site key; the spec replaces the widget script, so no request leaves the machine.
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    HMS_ORGANIZATION_SLUG: st.org1.slug,
    HMS_BRANCH_CODE: 'MAIN',
    HMS_NOTICE_VERSION: 'qa-notice-v1',
    HMS_NOTICE_URL: 'http://localhost:3000/privacy',
    HMS_RAZORPAY_MODE: 'test',
    HMS_ENABLE_REAL_PAYMENTS: 'false',
    HMS_CALLBACK_ENABLED: 'false',
    HMS_RECONCILIATION_ENABLED: 'false',
    HMS_AUTO_POLICY_REFUNDS: 'false',
    HMS_NOTIFY_EMAIL: 'false',
    HMS_NOTIFY_SMS: 'false',
    HMS_NOTIFY_WHATSAPP: 'false',
    HMS_PRIVATE_SCANNER_URL: '',
    HMS_PRIVATE_SCANNER_TOKEN: '',
  };
  delete portalEnv.CI;
  const portal = spawn('pnpm', ['--filter', '@hms/portal', 'exec', 'next', 'dev', '-p', String(port)], {
    cwd: dest,
    env: portalEnv,
    shell: process.platform === 'win32',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  portal.stdout.on('data', (d) => (log += d));
  portal.stderr.on('data', (d) => (log += d));
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    try {
      up = (await fetch(origin + '/login')).status < 500;
    } catch {
      /* starting */
    }
    if (!up) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!up) {
    console.error('portal did not start:\n' + log.slice(-2000));
    portal.kill();
    process.exit(2);
  }
  console.log('Portal (live mode) on', origin);
  const code = run('pnpm', ['exec', 'playwright', 'test', '-c', 'playwright.live.config.ts', ...pwArgs], {
    cwd: dest,
    env: { ...process.env, HMS_LIVE_PORTAL_URL: origin },
  });
  spawnSync(
    process.platform === 'win32' ? 'taskkill' : 'kill',
    process.platform === 'win32' ? ['/pid', String(portal.pid), '/T', '/F'] : [String(portal.pid)],
    { stdio: 'ignore' },
  );
  console.log(`Playwright (live) exit code ${code}. Report: ${path.join(dest, 'playwright-report-live')}`);
  if (!keep && code === 0) fs.rmSync(dest, { recursive: true, force: true });
  process.exit(code);
})().catch((err) => {
  console.error('LIVE RUN FAILED:', err.message);
  process.exit(2);
});
