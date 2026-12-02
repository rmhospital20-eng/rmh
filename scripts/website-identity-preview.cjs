// Loopback-only website review; no database, real providers, secret use or portal mutations.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const portalReview = process.argv.includes('--portal-review');
if (portalReview && (process.argv.includes('--build') || process.argv.includes('--production')))
  throw new Error('Portal review is development-only and never enables a backend or demo booking.');
const app = path.join(root, portalReview ? 'apps/portal' : 'apps/website');
const build = process.argv.includes('--build');
const production = build || process.argv.includes('--production');
const media = process.argv.includes('--media');
const homepage = process.argv.includes('--homepage');
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (
    /SUPABASE|RAZORPAY|TURNSTILE|TWILIO|RESEND|SCANNER|HMS_|VERCEL|NETLIFY|RAILWAY|^CI$|GITHUB_ACTIONS|CF_PAGES/.test(
      key,
    )
  )
    delete env[key];
}
for (const dir of [root, app]) {
  for (const name of [
    '.env',
    '.env.local',
    '.env.development',
    '.env.development.local',
    '.env.production',
    '.env.production.local',
  ]) {
    const p = path.join(dir, name);
    if (fs.existsSync(p))
      for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
        const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=/);
        if (match) env[match[1]] = ''; // Ignore values; prevent Next auto-loading them.
      }
  }
}
Object.assign(env, {
  NODE_ENV: production ? 'production' : 'development',
  NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_WEBSITE_URL: `http://127.0.0.1:${production ? '3612' : '3610'}`,
  NEXT_PUBLIC_PORTAL_URL: `http://127.0.0.1:${portalReview ? '3613' : '3611'}`,
  NEXT_PUBLIC_SUPABASE_URL: '',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
  HMS_LOCAL_PREVIEW: portalReview
    ? 'phase3b'
    : production
      ? homepage
        ? 'website-homepage-build'
        : media
          ? 'website-media-build'
          : 'website-identity-build'
      : 'website-identity-dev',
  HMS_PUBLIC_SHOWCASE: 'true', // Deliberately true in production to validate fail-closed behavior.
  HMS_DEMO_MODE: 'false',
  HMS_ALLOW_INDEXING: 'false',
  HMS_ENABLE_REAL_PAYMENTS: 'false',
  HMS_CALLBACK_ENABLED: 'false',
  HMS_NOTIFY_SMS: 'false',
  HMS_NOTIFY_EMAIL: 'false',
  HMS_NOTIFY_WHATSAPP: 'false',
});
const next = path.join(app, 'node_modules/next/dist/bin/next');
const args = build
  ? [next, 'build']
  : [
      next,
      production ? 'start' : 'dev',
      ...(!production ? ['--webpack'] : []),
      '--hostname',
      '127.0.0.1',
      '-p',
      portalReview ? '3613' : production ? '3612' : '3610',
    ];
const child = spawn(process.execPath, args, { cwd: app, env, stdio: 'inherit', windowsHide: true });
child.on('close', (code) => {
  process.exitCode = code || 0;
});
