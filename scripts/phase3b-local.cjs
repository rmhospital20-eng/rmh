'use strict';
// Isolated local preview. No .env values, hosted keys, external providers or database resets.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'),
  work = path.join(os.tmpdir(), 'rm-hospital-phase3b-local');
const env = { ...process.env };
// Opt-in Razorpay TEST keys for the preview, read from the gitignored scripts/.env.local-preview before the
// inherited environment is stripped. Anything that is not a rzp_test_ key is refused; values are never printed.
// The staff sign-in form needs a Turnstile widget, so the same file may carry Cloudflare's published DUMMY site key
// (1x...AA always passes); a real site key is refused.
const razorpay = {};
let turnstileDummyKey = '';
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env.local-preview'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(RAZORPAY_(?:KEY_ID|KEY_SECRET|WEBHOOK_SECRET))\s*=\s*(.*?)\s*$/);
    if (m && m[2]) razorpay[m[1]] = m[2];
    const t = line.match(/^\s*NEXT_PUBLIC_TURNSTILE_SITE_KEY\s*=\s*(.*?)\s*$/);
    if (t && t[1]) turnstileDummyKey = t[1];
  }
} catch {
  /* file is optional */
}
if (razorpay.RAZORPAY_KEY_ID && !razorpay.RAZORPAY_KEY_ID.startsWith('rzp_test_'))
  throw new Error('scripts/.env.local-preview: only rzp_test_ keys are allowed in the local preview.');
if (turnstileDummyKey && !/^[123]x0{20}(AA|AB|FF)$/.test(turnstileDummyKey))
  throw new Error(
    'scripts/.env.local-preview: only Cloudflare dummy Turnstile site keys are allowed in the local preview.',
  );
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
    HMS_LOCAL_PREVIEW: 'phase3b',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_WEBSITE_URL: 'http://localhost:3600',
    NEXT_PUBLIC_PORTAL_URL: 'http://localhost:3601',
    HMS_PRIVATE_SCANNER_URL: '',
    HMS_PRIVATE_SCANNER_TOKEN: '',
    HMS_NOTICE_VERSION: 'synthetic-only',
    HMS_NOTICE_URL: 'http://localhost:3600/policies/privacy',
  });
  if (portal && razorpay.RAZORPAY_KEY_ID && razorpay.RAZORPAY_KEY_SECRET) Object.assign(env, razorpay);
  if (portal && turnstileDummyKey) env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = turnstileDummyKey;
  if (process.argv.includes('--build')) env.HMS_LOCAL_PREVIEW = 'phase3b-build';
  // The portal refuses patient-document uploads without an approved private scanner. For this disposable stack only, run a
  // loopback stub in this process (random per-run token). It reports clean unless the body has the EICAR test string.
  let stub = null;
  if (portal && !process.argv.includes('--build')) {
    const token = require('node:crypto').randomBytes(24).toString('hex');
    stub = require('node:http').createServer((req, res) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size <= 8 * 1024 * 1024) chunks.push(c);
      });
      req.on('end', () => {
        const ok =
          req.method === 'POST' && req.headers.authorization === 'Bearer ' + token && size <= 8 * 1024 * 1024;
        const clean = ok && !Buffer.concat(chunks).includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
        res.writeHead(ok ? 200 : 401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ clean }));
      });
    });
    stub.listen(56399, '127.0.0.1');
    env.HMS_PRIVATE_SCANNER_URL = 'http://127.0.0.1:56399/scan';
    env.HMS_PRIVATE_SCANNER_TOKEN = token;
  }
  // Opt-in (--b2-stub): a loopback stand-in for Backblaze B2's S3 API, so the Backblaze storage path of the staff prescription
  // scanner can be tried without any account. Memory only; random per-run key id and secret; it checks the key id in the
  // request's SigV4 header but does not verify the signature. Test controls: GET /__stub/objects lists what is stored,
  // POST /__stub/down and /__stub/up simulate an outage. Never used unless the flag is given.
  let s3 = null;
  if (portal && process.argv.includes('--b2-stub') && !process.argv.includes('--build')) {
    const crypto = require('node:crypto'),
      keyId = 'stub' + crypto.randomBytes(6).toString('hex'),
      bucket = 'rm-hospital',
      objects = new Map();
    let down = false;
    s3 = require('node:http').createServer((req, res) => {
      const chunks = [];
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size <= 8 * 1024 * 1024) chunks.push(c);
      });
      req.on('end', () => {
        const reply = (status, body, type = 'application/xml', extra = {}) =>
          res.writeHead(status, { 'Content-Type': type, ...extra }).end(body);
        const url = decodeURIComponent((req.url || '').split('?')[0]);
        if (url === '/__stub/objects')
          return reply(
            200,
            JSON.stringify([...objects].map(([k, v]) => ({ key: k, bytes: v.body.length, type: v.type }))),
            'application/json',
          );
        if (url === '/__stub/down' || url === '/__stub/up') {
          down = url.endsWith('down');
          return reply(200, JSON.stringify({ down }), 'application/json');
        }
        if (down) return reply(503, '<Error><Code>ServiceUnavailable</Code></Error>');
        if (
          !String(req.headers.authorization || '').includes('Credential=' + keyId + '/') ||
          size > 8 * 1024 * 1024
        )
          return reply(403, '<Error><Code>AccessDenied</Code></Error>');
        const key = url.startsWith('/' + bucket + '/') ? url.slice(bucket.length + 2) : '';
        if (!key) return reply(404, '<Error><Code>NoSuchBucket</Code></Error>');
        if (req.method === 'PUT') {
          objects.set(key, {
            body: Buffer.concat(chunks),
            type: req.headers['content-type'] || 'application/octet-stream',
          });
          return reply(200, '', 'application/xml', { ETag: '"stub"' });
        }
        if (req.method === 'GET') {
          const hit = objects.get(key);
          return hit
            ? reply(200, hit.body, hit.type)
            : reply(404, '<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>');
        }
        if (req.method === 'DELETE') {
          objects.delete(key);
          return reply(204, '');
        }
        return reply(405, '');
      });
    });
    s3.listen(56398, '127.0.0.1');
    Object.assign(env, {
      HMS_B2_ENDPOINT: 'http://127.0.0.1:56398',
      HMS_B2_REGION: 'us-east-005',
      HMS_B2_BUCKET: bucket,
      HMS_B2_KEY_ID: keyId,
      HMS_B2_APPLICATION_KEY: crypto.randomBytes(16).toString('hex'),
    });
  }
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
    if (stub) stub.close();
    if (s3) s3.close();
    process.exitCode = code || 0;
  });
} else console.log('Use --start, then --website or --portal. No reset or production access is supported.');
