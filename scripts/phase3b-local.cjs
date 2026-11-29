'use strict';
// Isolated local preview. No .env values, hosted keys, external providers or database resets.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'),
  work = path.join(os.tmpdir(), 'rm-hospital-phase3b-local');
const env = { ...process.env };
for (const key of Object.keys(env))
  if (/SUPABASE|RAZORPAY|TURNSTILE|TWILIO|RESEND|SCANNER|HMS_/.test(key)) delete env[key];
if (process.argv.includes('--start')) {
  fs.mkdirSync(path.join(work, 'supabase', 'migrations'), { recursive: true });
  let config = fs
    .readFileSync(path.join(root, 'supabase', 'config.toml'), 'utf8')
    .replaceAll('hms-phase0-local', 'hms-phase3b-local')
    .replaceAll('553', '563');
  config = config.replace(/\[db.seed\][\s\S]*?(?=\n\[)/, '[db.seed]\nenabled = false\n');
  fs.writeFileSync(path.join(work, 'supabase', 'config.toml'), config);
  for (const file of fs.readdirSync(path.join(root, 'supabase', 'migrations')))
    fs.copyFileSync(
      path.join(root, 'supabase', 'migrations', file),
      path.join(work, 'supabase', 'migrations', file),
    );
}
if (process.argv.includes('--start')) {
  console.log('Starting isolated local Supabase on 56321/56322; existing databases are untouched.');
  const child = spawn(
    'supabase',
    ['start', '--workdir', work, '--exclude', 'studio,imgproxy,edge-runtime,logflare,vector,supavisor'],
    { env, windowsHide: true },
  );
  let errors = '';
  child.stdout.on('data', () => {});
  child.stderr.on('data', (b) => {
    errors += b.toString();
  });
  child.on('close', (code) => {
    if (code) {
      const lines = errors.split('\n').filter((x) => /error|ERROR|failed|syntax|does not exist/i.test(x));
      console.error(lines.slice(-12).join('\n'));
      process.exitCode = code;
    } else console.log('Local stack ready. Credentials remain in process memory; no providers activated.');
  });
} else if (process.argv.includes('--website') || process.argv.includes('--portal')) {
  const portal = process.argv.includes('--portal');
  const stat = spawnSync('supabase', ['status', '--workdir', work, '-o', 'json'], {
    env,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (stat.status !== 0) throw new Error('Start the isolated local stack first.');
  const local = JSON.parse(stat.stdout);
  if (new URL(local.API_URL).hostname !== '127.0.0.1' || new URL(local.API_URL).port !== '56321')
    throw new Error('Unexpected local stack.');
  // Empty every .env key before Next can load a local file, without reading or using its value.
  for (const dir of [root, path.join(root, 'apps', portal ? 'portal' : 'website')])
    for (const name of [
      '.env',
      '.env.local',
      '.env.development',
      '.env.development.local',
      '.env.production',
      '.env.production.local',
    ]) {
      const file = path.join(dir, name);
      if (fs.existsSync(file))
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
          const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=/);
          if (m) env[m[1]] = '';
        }
    }
  Object.assign(env, {
    NEXT_PUBLIC_SUPABASE_URL: local.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: portal ? local.SERVICE_ROLE_KEY : '',
    HMS_ORGANIZATION_SLUG: 'rm-local-synthetic',
    HMS_BRANCH_CODE: 'MAIN',
    HMS_LOCAL_PREVIEW: 'phase3b',
    NEXT_TELEMETRY_DISABLED: '1',
    HMS_DEMO_MODE: 'false',
    HMS_PUBLIC_LIVE: 'true',
    HMS_ALLOW_INDEXING: 'false',
    NEXT_PUBLIC_WEBSITE_URL: 'http://localhost:3600',
    NEXT_PUBLIC_PORTAL_URL: 'http://localhost:3601',
    HMS_ENABLE_REAL_PAYMENTS: 'false',
    HMS_RAZORPAY_MODE: 'disabled',
    HMS_CALLBACK_ENABLED: 'false',
    HMS_NOTIFY_SMS: 'false',
    HMS_NOTIFY_EMAIL: 'false',
    HMS_NOTIFY_WHATSAPP: 'false',
    HMS_AUTO_POLICY_REFUNDS: 'false',
    HMS_RECONCILIATION_ENABLED: 'false',
    HMS_PRIVATE_SCANNER_URL: '',
    HMS_PRIVATE_SCANNER_TOKEN: '',
    HMS_NOTICE_VERSION: 'synthetic-only',
    HMS_NOTICE_URL: 'http://localhost:3600/policies/privacy',
  });
  if (process.argv.includes('--build')) env.HMS_LOCAL_PREVIEW = 'phase3b-build';
  const next = path.join(
    root,
    'apps',
    portal ? 'portal' : 'website',
    'node_modules',
    'next',
    'dist',
    'bin',
    'next',
  );
  const child = spawn(
    process.execPath,
    process.argv.includes('--build') ? [next, 'build'] : [next, 'dev', '-p', portal ? '3601' : '3600'],
    { cwd: path.join(root, 'apps', portal ? 'portal' : 'website'), env, stdio: 'inherit', windowsHide: true },
  );
  child.on('close', (code) => {
    process.exitCode = code || 0;
  });
} else console.log('Use --start, then --website or --portal. No reset or production access is supported.');
