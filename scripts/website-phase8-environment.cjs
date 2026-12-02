// Read-only configuration classification. Never prints values, project refs, tokens or passwords.
const fs = require('node:fs'),
  path = require('node:path'),
  { spawnSync } = require('node:child_process');
const output = path.resolve('review/website-phase8');
fs.mkdirSync(output, { recursive: true });
const files = [];
for (const dir of ['.', 'apps/portal', 'apps/website'])
  for (const name of ['.env', '.env.local', '.env.development.local']) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    const values = {};
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z][A-Z_0-9]*)\s*=\s*(.*)$/);
      if (m) values[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
    let backend = 'unconfigured';
    try {
      const host = new URL(values.NEXT_PUBLIC_SUPABASE_URL).hostname;
      backend = ['localhost', '127.0.0.1', '[::1]'].includes(host)
        ? 'loopback; ownership/data require verification'
        : 'remote backend; not authorized for access';
    } catch {
      /* no URL */
    }
    const populated = Object.keys(values)
      .filter((k) => /SUPABASE|RAZORPAY|TWILIO|RESEND|TURNSTILE|WHATSAPP|HMS_/.test(k) && values[k])
      .map((key) => ({ key, present: true }));
    files.push({ file, backend, configuredKeys: populated });
  }
const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
  encoding: 'utf8',
  windowsHide: true,
});
const containers =
  docker.status === 0
    ? spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8', windowsHide: true })
        .stdout.trim()
        .split('\n')
        .filter(Boolean)
    : [];
const result = {
  reviewedOn: '2026-12-02',
  files,
  dockerEngineAvailable: docker.status === 0,
  runningContainers: containers.length,
  existingContainersAccessed: false,
  hostedAccess: false,
  importantExistingData:
    'Unknown; no existing database inspected or changed. Use a newly created owned disposable stack.',
};
fs.writeFileSync(path.join(output, 'environment-preflight.json'), JSON.stringify(result, null, 2) + '\n');
console.log(
  JSON.stringify({
    dockerEngineAvailable: result.dockerEngineAvailable,
    backends: files.map(({ file, backend }) => ({ file, backend })),
    runningContainers: containers.length,
    hostedAccess: false,
  }),
);
