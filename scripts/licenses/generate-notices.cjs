'use strict';
// Generates a third-party dependency licence inventory and notices file.
//   node scripts/licenses/generate-notices.cjs <output.md> [--registry]
// Section A: production packages installed on THIS machine, with the licence text shipped in each package.
// Section B: development tooling (inventory only; not shipped to users).
// Section C: platform-specific optional packages in the lockfile that are not installed here (licence read from
//            the npm registry with --registry; otherwise listed as "not checked").
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib.cjs');

const out = process.argv[2];
if (!out) {
  console.error('usage: generate-notices.cjs <output.md> [--registry]');
  process.exit(2);
}
const registry = process.argv.includes('--registry');

function licenseText(paths) {
  for (const dir of paths) {
    try {
      const real = fs.realpathSync(dir);
      const f = fs.readdirSync(real).find((n) => /^(licen[sc]e|copying|notice)(\..*)?$/i.test(n));
      if (f) return fs.readFileSync(path.join(real, f), 'utf8').replace(/\r\n/g, '\n').trim();
    } catch {
      /* try next path */
    }
  }
  return null;
}

(async () => {
  const all = L.installed({ prodOnly: false });
  const prod = L.installed({ prodOnly: true });
  const prodKeys = new Set(prod.map((p) => `${p.name}@${p.version}`));
  const dev = all.filter((p) => !prodKeys.has(`${p.name}@${p.version}`));
  const byLicense = {};
  for (const p of all) byLicense[p.license] = (byLicense[p.license] || 0) + 1;

  const lines = [];
  lines.push('# Third-party dependency licence inventory and notices', '');
  lines.push(
    `Generated: ${new Date().toISOString().slice(0, 10)} by scripts/licenses/generate-notices.cjs from \`pnpm licenses list\` and pnpm-lock.yaml.`,
  );
  lines.push(
    'Platform: ' +
      process.platform +
      '/' +
      process.arch +
      ' (installed-package lists differ per OS; see Section C). This file is an engineering inventory, not legal advice.',
    '',
  );
  lines.push('## Summary', '', '| Licence | Installed packages (all) |', '|---|---|');
  for (const [k, v] of Object.entries(byLicense).sort((a, b) => b[1] - a[1])) lines.push(`| ${k} | ${v} |`);
  lines.push('', '## Obligations that need a human decision', '');
  for (const e of L.policy.exceptions)
    lines.push(`- **${e.match}** (${e.license}) - ${e.decision}: ${e.reason}`);
  lines.push(
    '',
    '## A. Production packages installed on this machine',
    '',
    '| Package | Version | Licence | Homepage |',
    '|---|---|---|---|',
  );
  for (const p of prod.sort((a, b) => a.name.localeCompare(b.name)))
    lines.push(`| ${p.name} | ${p.version} | ${p.license} | ${p.homepage} |`);

  lines.push(
    '',
    '## B. Development tooling (not shipped to users)',
    '',
    '| Package | Version | Licence |',
    '|---|---|---|',
  );
  for (const p of dev.sort((a, b) => a.name.localeCompare(b.name)))
    lines.push(`| ${p.name} | ${p.version} | ${p.license} |`);

  const have = new Set(all.map((r) => `${r.name}@${r.version}`));
  const extra = L.lockfilePlatformPackages().filter((p) => !have.has(`${p.name}@${p.version}`));
  lines.push(
    '',
    '## C. Platform-specific optional packages in the lockfile not installed on this machine',
    '',
    '| Package | Version | Licence (npm registry) |',
    '|---|---|---|',
  );
  const looked = registry
    ? await L.pool(extra, 8, async (p) => ({
        ...p,
        license: await L.registryLicense(p.name, p.version).catch(() => null),
      }))
    : extra;
  for (const p of looked.sort((a, b) => a.name.localeCompare(b.name)))
    lines.push(
      `| ${p.name} | ${p.version} | ${registry ? p.license || 'UNVERIFIED (lookup failed)' : 'not checked (run with --registry)'} |`,
    );

  lines.push('', '## D. Licence texts shipped with production packages', '');
  let missing = 0;
  for (const p of prod.sort((a, b) => a.name.localeCompare(b.name))) {
    const t = licenseText(p.paths);
    lines.push(`### ${p.name} ${p.version} - ${p.license}`, '');
    if (t) lines.push('```text', t.slice(0, 6000), '```', '');
    else {
      missing++;
      lines.push(
        '_No licence file found in the installed package; licence taken from package metadata._',
        '',
      );
    }
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, lines.join('\n'));
  console.log(
    `wrote ${out}: ${all.length} installed (${prod.length} production), ${extra.length} platform variants, ${missing} production packages without a licence file`,
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
