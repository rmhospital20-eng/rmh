'use strict';
// `pnpm test:db`: setup, then every blocking suite in numeric order, one process, no concurrency.
const { spawnSync } = require('node:child_process');
const S = require('./suites.cjs');
const problems = S.inventoryProblems();
if (problems.length) {
  console.error('TEST INVENTORY PROBLEMS:\n - ' + problems.join('\n - '));
  process.exit(2);
}
const files = S.blockingFiles().map((f) => S.rel(f));
console.log(`Running ${files.length} suites: ${S.blockingFiles().join(' ')}`);
const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], { stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);
