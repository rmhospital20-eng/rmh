'use strict';
// Clean, isolated Playwright run (Phase 1A, task A1).
//
// Why a copy: `next dev` allows one dev server per project directory, and the default ports (3000/3001) are
// usually held by the developer's own servers. This script never stops or reuses those. It copies the working
// tree (tracked + untracked, excluding ignored files and any .env* files) to a scratch directory, installs from
// the lockfile there (offline store first), and runs Playwright on free ports with HMS_E2E_ISOLATED=1 (no server reuse, demo mode).
//
// Usage: node scripts/e2e-isolated.cjs [--keep] [-- <playwright args>]
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const keep = args.includes('--keep');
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

function run(cmd, cmdArgs, opts) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', shell: process.platform === 'win32', ...opts });
  return r.status ?? 1;
}

(async () => {
  // Next to the repository (same drive): pnpm can then reuse its content store instead of re-downloading everything.
  const dest = fs.mkdtempSync(path.join(path.dirname(ROOT), 'hms-e2e-'));
  console.log('Isolated copy:', dest);
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
  })
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    // Never copy environment files into the scratch tree: the demo run needs none and must hold no secrets.
    .filter((f) => !/(^|\/)\.env(\.|$)/.test(f) || /\.example$/.test(f))
    .filter((f) => fs.existsSync(path.join(ROOT, f)));
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dest, f)), { recursive: true });
    fs.copyFileSync(path.join(ROOT, f), path.join(dest, f));
  }
  console.log(`Copied ${files.length} files.`);
  if (run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], { cwd: dest }) !== 0) process.exit(2);

  const website = await freePort(3400);
  const portal = await freePort(website + 1);
  console.log(`Ports: website ${website}, portal ${portal} (existing servers on 3000/3001 are untouched)`);
  const env = {
    ...process.env,
    HMS_E2E_ISOLATED: '1',
    HMS_E2E_WEBSITE_PORT: String(website),
    HMS_E2E_PORTAL_PORT: String(portal),
    HMS_DEMO_MODE: 'true',
  };
  delete env.CI;
  const code = run('pnpm', ['exec', 'playwright', 'test', ...pwArgs], { cwd: dest, env });
  console.log(`Playwright exit code ${code}. Report: ${path.join(dest, 'playwright-report')}`);
  if (!keep && code === 0) fs.rmSync(dest, { recursive: true, force: true });
  process.exit(code);
})().catch((e) => {
  console.error('ISOLATED RUN FAILED:', e.message);
  process.exit(2);
});
