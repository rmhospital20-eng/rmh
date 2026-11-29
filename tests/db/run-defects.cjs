'use strict';
// Runs the defect reproductions (07) and checks every outcome against tests/db/defects.manifest.json.
// "Failed" is not "reproduced": an open defect counts only if its test fails WITH its expected signature.
// Exit code 0 means every defect is in its expected state; anything else is a distinct, named violation.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// HMS_DEFECTS_MANIFEST lets the runner's own negative-control test point at a deliberately wrong manifest.
const manifest = JSON.parse(
  fs.readFileSync(process.env.HMS_DEFECTS_MANIFEST || path.join(__dirname, 'defects.manifest.json'), 'utf8'),
);
// A node:test parent sets NODE_TEST_CONTEXT, which would make this child emit a binary reporter stream, not TAP.
const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;
const run = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=tap', '--test-concurrency=1', path.join(__dirname, '07-defect-repro.test.cjs')],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: childEnv },
);
const out = (run.stdout || '') + '\n' + (run.stderr || '');

// Parse top-level TAP results with their YAML-ish diagnostics.
const results = [];
for (const block of out.split(/\n(?=(?:not ok|ok) \d+ - )/)) {
  const m = block.match(/^(not ok|ok) (\d+) - ([^\n]*)/);
  if (!m) continue;
  const skip = /# SKIP|# TODO/i.test(m[3]) || /\n\s+skip:|\n\s+todo:/i.test(block);
  const err = block.match(/\n\s+error: \|?-?\n?([\s\S]*?)(?=\n\s+code:|\n\s+stack:|\n\s+\.\.\.|$)/);
  results.push({
    passed: m[1] === 'ok',
    name: m[3].replace(/\s+# (SKIP|TODO).*/i, ''),
    skipped: skip,
    failureType: (block.match(/failureType: '([^']*)'/) || [])[1] || '',
    error: err ? err[1] : block,
  });
}

const rows = [];
let violations = 0;
const seen = new Set();
for (const d of manifest.defects) {
  const hits = results.filter((r) => r.name.startsWith(d.match));
  let status;
  if (hits.length !== 1) status = `VIOLATION: expected exactly 1 test for "${d.match}", found ${hits.length}`;
  else {
    const r = hits[0];
    seen.add(r.name);
    if (r.skipped) status = 'VIOLATION: SKIPPED (skips are not reproductions)';
    else if (d.status === 'open') {
      if (r.passed)
        status = 'VIOLATION: UNEXPECTEDLY PASSES, defect looks fixed: set status "fixed" with its evidence';
      else if (r.failureType !== 'testCodeFailure')
        status = `VIOLATION: CRASH/SETUP (${r.failureType || 'unknown'}), not a reproduction`;
      else if (!r.error.includes(d.signature))
        status = `VIOLATION: UNRELATED FAILURE (expected "${d.signature}")`;
      else status = 'reproduced';
    } else if (d.status === 'fixed') {
      status = r.passed
        ? 'fixed (regression guard passes)'
        : 'VIOLATION: REGRESSION, a fixed defect fails again';
    } else status = 'VIOLATION: unknown manifest status ' + d.status;
  }
  if (status.startsWith('VIOLATION')) violations++;
  rows.push([d.id, d.status, status]);
}
for (const r of results) {
  if (!seen.has(r.name)) {
    rows.push(['?', '-', `VIOLATION: test not in manifest: ${r.name}`]);
    violations++;
  }
}
if (!results.length) {
  rows.push(['-', '-', 'VIOLATION: no test results parsed (suite crashed before running)']);
  violations++;
}
for (const [id, st, msg] of rows) console.log(`${id.padEnd(5)} ${st.padEnd(6)} ${msg}`);
const open = manifest.defects.filter((d) => d.status === 'open').length;
const fixed = manifest.defects.filter((d) => d.status === 'fixed').length;
console.log(
  `\n${open} open defects reproduced as expected, ${fixed} fixed with guard, ${violations} violation(s).`,
);
process.exit(violations ? 1 : 0);
