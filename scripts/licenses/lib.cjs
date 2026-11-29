'use strict';
// Shared helpers for the dependency licence inventory (Phase 0). Read-only: uses `pnpm licenses` and the lockfile.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../..');
const policy = JSON.parse(fs.readFileSync(path.join(__dirname, 'policy.json'), 'utf8'));

/** Installed packages flattened from pnpm's { license: [{name, versions, paths, homepage}] } output. */
function installed({ prodOnly }) {
  const args = ['licenses', 'list', '--json'];
  if (prodOnly) args.splice(2, 0, '--prod');
  const r = spawnSync('pnpm', args, {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error('pnpm licenses failed: ' + r.stderr);
  const out = [];
  for (const [license, list] of Object.entries(JSON.parse(r.stdout)))
    for (const p of list)
      for (const v of p.versions)
        out.push({ name: p.name, version: v, license, paths: p.paths, homepage: p.homepage || '' });
  return out;
}

/** Packages the lockfile marks as platform specific (os/cpu fields); not all are installed on every machine. */
function lockfilePlatformPackages() {
  const text = fs.readFileSync(path.join(ROOT, 'pnpm-lock.yaml'), 'utf8').replace(/\r\n/g, '\n');
  const section = text.split('\npackages:\n')[1].split('\nsnapshots:')[0];
  const out = [];
  for (const block of section.split(/\n\n/)) {
    const m = block.match(/^\s*'?((?:@[^/@']+\/)?[^@'\s]+)@([^':\s]+)'?:/);
    if (m && /\n\s+(os|cpu):/.test(block)) out.push({ name: m[1], version: m[2] });
  }
  return out;
}

async function registryLicense(name, version) {
  const res = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}/${version}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) return null;
  const j = await res.json();
  return typeof j.license === 'string' ? j.license : j.license && j.license.type ? j.license.type : null;
}

const RANK = { allow: 0, review: 1, deny: 2 };
function classifyId(id) {
  id = id.trim();
  if (policy.allow.includes(id)) return 'allow';
  if (policy.deny.some((d) => id.startsWith(d))) return 'deny';
  return 'review'; // LGPL/MPL/... and anything unrecognised need a human decision
}
/** 'allow' | 'review' | 'deny' for an SPDX-style expression. AND = worst of parts, OR = best option. */
function classify(expr) {
  if (!expr || /unknown|unlicensed|see license/i.test(expr)) return 'deny';
  const options = expr.replace(/[()]/g, ' ').split(/\s+OR\s+/i);
  const perOption = options.map((o) =>
    o
      .split(/\s+AND\s+/i)
      .map(classifyId)
      .reduce((a, b) => (RANK[b] > RANK[a] ? b : a), 'allow'),
  );
  return perOption.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), 'deny');
}
const exceptionFor = (name) => policy.exceptions.find((e) => new RegExp(e.match).test(name));

async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

module.exports = {
  ROOT,
  policy,
  installed,
  lockfilePlatformPackages,
  registryLicense,
  classify,
  exceptionFor,
  pool,
};
