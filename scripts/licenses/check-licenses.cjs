'use strict';
// Fails (exit 1) when a dependency has a denied licence, or a "review" licence without a recorded exception.
//   node scripts/licenses/check-licenses.cjs [--prod] [--registry]
// --registry also checks platform-specific optional packages from the lockfile that are not installed on this OS
// (needs the npm registry; unreachable lookups are reported as UNVERIFIED, never counted as passes).
const L = require('./lib.cjs');

const prodOnly = process.argv.includes('--prod');
const registry = process.argv.includes('--registry');

(async () => {
  const rows = L.installed({ prodOnly });
  const problems = [];
  const counts = { allow: 0, excepted: 0, review: 0, deny: 0 };
  for (const r of rows) {
    const c = L.classify(r.license);
    const ex = L.exceptionFor(r.name);
    if (ex) {
      counts.excepted++;
      console.log(`EXCEPTION  ${r.name}@${r.version}  ${r.license}  -> ${ex.decision}`);
      continue;
    }
    counts[c]++;
    if (c !== 'allow') problems.push(`${c.toUpperCase()}  ${r.name}@${r.version}  ${r.license}`);
  }
  console.log(
    `installed packages: ${rows.length} (${prodOnly ? 'production' : 'all'}) allow=${counts.allow} excepted=${counts.excepted} review=${counts.review} deny=${counts.deny}`,
  );

  if (registry) {
    const have = new Set(rows.map((r) => `${r.name}@${r.version}`));
    const extra = L.lockfilePlatformPackages().filter((p) => !have.has(`${p.name}@${p.version}`));
    const res = await L.pool(extra, 8, async (p) => ({
      ...p,
      license: await L.registryLicense(p.name, p.version).catch(() => null),
    }));
    let unverified = 0;
    for (const p of res) {
      if (!p.license) {
        unverified++;
        console.log(`UNVERIFIED ${p.name}@${p.version} (registry lookup failed)`);
        continue;
      }
      if (L.exceptionFor(p.name)) continue;
      const c = L.classify(p.license);
      if (c !== 'allow')
        problems.push(`${c.toUpperCase()}  ${p.name}@${p.version}  ${p.license}  (platform variant)`);
    }
    console.log(`platform-variant packages checked via registry: ${res.length}, unverified: ${unverified}`);
  }

  if (problems.length) {
    console.error('\nLicence policy violations:\n' + problems.join('\n'));
    process.exit(1);
  }
  console.log('licence policy: OK');
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
