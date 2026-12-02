// Isolated production compilation; ignore all application dotenv values and external services.
const fs = require('node:fs'),
  path = require('node:path'),
  { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..'),
  app = path.join(root, 'apps/portal'),
  env = { ...process.env };
for (const key of Object.keys(env))
  if (
    /SUPABASE|RAZORPAY|TURNSTILE|TWILIO|RESEND|SCANNER|HMS_|VERCEL|NETLIFY|RAILWAY|^CI$|GITHUB_ACTIONS|CF_PAGES/.test(
      key,
    )
  )
    delete env[key];
for (const dir of [root, app])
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
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
  HMS_LOCAL_PREVIEW: 'phase3b-build',
  NEXT_PUBLIC_PORTAL_URL: 'http://127.0.0.1:3613',
  NEXT_PUBLIC_WEBSITE_URL: 'http://127.0.0.1:3610',
  NEXT_PUBLIC_SUPABASE_URL: '',
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
  HMS_DEMO_MODE: 'false',
  HMS_ENABLE_REAL_PAYMENTS: 'false',
  HMS_NOTIFY_SMS: 'false',
  HMS_NOTIFY_EMAIL: 'false',
  HMS_NOTIFY_WHATSAPP: 'false',
});
const child = spawn(process.execPath, [path.join(app, 'node_modules/next/dist/bin/next'), 'build'], {
  cwd: app,
  env,
  stdio: 'inherit',
  windowsHide: true,
});
child.on('close', (code) => {
  process.exitCode = code || 0;
});
