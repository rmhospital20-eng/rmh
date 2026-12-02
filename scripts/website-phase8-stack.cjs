// New, isolated Supabase stack only. No link, push, reset, hosted credentials or existing DB data.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'),
  statePath = path.join(root, 'review/website-phase8/stack-workspace.json');
const cleanEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !/^SUPABASE|RAZORPAY|HMS_|TWILIO|RESEND|TURNSTILE|WHATSAPP/.test(k),
    ),
  );
function state() {
  const s = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const dir = path.resolve(s.workspace);
  if (
    !dir.startsWith(path.resolve(os.tmpdir()) + path.sep) ||
    !path.basename(dir).startsWith('rm-hospital-phase8-') ||
    !fs.readFileSync(path.join(dir, 'phase8-disposable.txt'), 'utf8').includes(s.project)
  )
    throw Error('Unowned stack');
  return s;
}
let verifiedLocal;
function local() {
  if (verifiedLocal) return verifiedLocal;
  const s = state(),
    r = spawnSync('supabase', ['status', '--workdir', s.workspace, '-o', 'json'], {
      env: cleanEnv(),
      encoding: 'utf8',
      windowsHide: true,
    });
  if (r.status !== 0) throw Error('Owned Phase 8 Supabase is not running');
  const e = JSON.parse(r.stdout);
  if (new URL(e.API_URL).hostname !== '127.0.0.1' || new URL(e.API_URL).port !== '58321')
    throw Error('Unexpected local endpoint');
  const p = spawnSync(
    'docker',
    ['inspect', 'supabase_db_' + s.project, '--format', '{{json .NetworkSettings.Ports}}'],
    { encoding: 'utf8', windowsHide: true },
  );
  if (p.status !== 0 || !JSON.parse(p.stdout)['5432/tcp']?.some((p) => p.HostPort === '58322'))
    throw Error('Container mismatch');
  verifiedLocal = e;
  return e;
}
function sql(query) {
  const s = state();
  local();
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_' + s.project,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-qAt',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: query, encoding: 'utf8', windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
  ).trim();
}
module.exports = { root, state, statePath, local, sql, cleanEnv };
if (require.main === module && process.argv.includes('--stop')) {
  const s = state();
  local();
  const r = spawnSync('supabase', ['stop', '--workdir', s.workspace], {
    env: cleanEnv(),
    encoding: 'utf8',
    windowsHide: true,
  });
  if (r.status !== 0) throw Error('Owned stack stop failed');
  fs.writeFileSync(statePath, JSON.stringify({ ...s, stopped: true }, null, 2) + '\n');
  console.log('Stopped only the owned Phase 8 stack; volumes and synthetic records retained.');
}
if (require.main === module && process.argv.includes('--migrate')) {
  const s = state();
  local();
  for (const file of fs
    .readdirSync(path.join(root, 'supabase/migrations'))
    .filter((f) => f.endsWith('.sql'))) {
    const from = path.join(root, 'supabase/migrations', file),
      to = path.join(s.workspace, 'supabase/migrations', file);
    if (fs.existsSync(to) && !fs.readFileSync(to).equals(fs.readFileSync(from)))
      throw Error('An accepted migration changed; refusing overwrite');
    if (!fs.existsSync(to)) fs.copyFileSync(from, to);
  }
  const r = spawnSync('supabase', ['migration', 'up', '--local', '--workdir', s.workspace], {
    env: cleanEnv(),
    encoding: 'utf8',
    windowsHide: true,
  });
  if (r.status !== 0)
    throw Error(
      'Owned local migration failed: ' +
        r.stderr
          .split('\n')
          .filter((l) => /ERROR|error|failed/i.test(l))
          .slice(-3)
          .join('\n')
          .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted connection]'),
    );
  console.log('Missing migrations applied to the verified owned local Supabase; no reset or hosted command.');
}
if (require.main === module && process.argv.includes('--start')) {
  if (fs.existsSync(statePath)) {
    const previous = state();
    if (!previous.stopped) throw Error('Stop the existing owned Phase 8 stack before creating another.');
    const archive = path.join(root, 'review/website-phase8/stack-attempts.json');
    const items = fs.existsSync(archive) ? JSON.parse(fs.readFileSync(archive, 'utf8')) : [];
    fs.writeFileSync(archive, JSON.stringify([...items, previous], null, 2) + '\n');
  }
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-hospital-phase8-')),
    project = 'hms-phase8-' + crypto.randomBytes(5).toString('hex');
  fs.mkdirSync(path.join(workspace, 'supabase/migrations'), { recursive: true });
  let config = fs
    .readFileSync(path.join(root, 'supabase/config.toml'), 'utf8')
    .replaceAll('hms-phase0-local', project)
    .replaceAll('553', '583')
    .replace(/\[db.seed\][\s\S]*?(?=\n\[)/, '[db.seed]\nenabled = false\n');
  fs.writeFileSync(path.join(workspace, 'supabase/config.toml'), config);
  fs.writeFileSync(path.join(workspace, 'phase8-disposable.txt'), project + '; synthetic only; no reset');
  for (const file of fs.readdirSync(path.join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')))
    fs.copyFileSync(
      path.join(root, 'supabase/migrations', file),
      path.join(workspace, 'supabase/migrations', file),
    );
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(
    statePath,
    JSON.stringify(
      { workspace, project, apiPort: 58321, dbPort: 58322, createdOn: '2026-12-02', existingData: false },
      null,
      2,
    ) + '\n',
  );
  console.log(
    'Starting new owned disposable Supabase on 58321/58322; real Auth/Storage enabled, external messaging/payment providers disabled.',
  );
  const child = spawn(
    'supabase',
    ['start', '--workdir', workspace, '--exclude', 'studio,imgproxy,edge-runtime,logflare,vector,supavisor'],
    { env: cleanEnv(), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let stderr = '';
  child.stderr.on('data', (b) => {
    stderr = (stderr + b.toString()).slice(-100000);
  });
  const progress = setInterval(
    () =>
      console.log('Local Supabase startup is running; container images/migrations may take several minutes.'),
    45000,
  );
  child.on('close', (code) => {
    clearInterval(progress);
    if (code) {
      console.error('Local Supabase startup failed; no hosted target or existing database was used.');
      console.error(
        stderr
          .split('\n')
          .filter((l) => /ERROR:|error running|syntax error|failed to/.test(l))
          .map((l) =>
            l
              .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted connection]')
              .replace(/eyJ\S+/g, '[redacted token]'),
          )
          .slice(-5)
          .join('\n'),
      );
      process.exitCode = code;
    } else {
      const e = local();
      console.log('Local Supabase ready; API loopback verified. Credentials stay in process memory.');
      fs.writeFileSync(
        path.join(root, 'review/website-phase8/stack-start.json'),
        JSON.stringify(
          { ready: true, actualSupabase: true, auth: true, storage: true, hosted: false },
          null,
          2,
        ) + '\n',
      );
      void e;
    }
  });
}
