'use strict';
// The single list of database test files and what happens to each. A test file that is not classified here makes
// the inventory test (00-inventory) and the runner FAIL, so a new suite cannot be silently left out of the blocking run.
const fs = require('node:fs');
const path = require('node:path');

const DIR = __dirname;
// Blocking run: executed in order, in one process (they share one database). 07 is deliberately NOT here.
const NOT_BLOCKING = {
  '07-defect-repro.test.cjs':
    'known-defect reproductions: executed by tests/db/run-defects.cjs against defects.manifest.json (open defects must fail with their signature, fixed ones must pass)',
  'upgrade-verify.test.cjs':
    'runs only after tests/db/upgrade.cjs has migrated a populated older database (separate CI step)',
};

function allTestFiles() {
  return fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.test.cjs'))
    .sort();
}
function blockingFiles() {
  return allTestFiles().filter((f) => !(f in NOT_BLOCKING));
}
/** Problems with the classification itself. */
function inventoryProblems() {
  const problems = [];
  const files = allTestFiles();
  for (const f of Object.keys(NOT_BLOCKING))
    if (!files.includes(f)) problems.push(`classified but missing: ${f}`);
  for (const f of blockingFiles())
    if (!/^\d{2}-[a-z0-9-]+\.test\.cjs$/.test(f))
      problems.push(`unclassified test file (name it NN-name.test.cjs or list it in NOT_BLOCKING): ${f}`);
  return problems;
}
module.exports = {
  DIR,
  NOT_BLOCKING,
  allTestFiles,
  blockingFiles,
  inventoryProblems,
  rel: (f) => path.join('tests', 'db', f),
};
