'use strict';
// Guards the test run itself: every test file is classified, the blocking list is what the package script runs, and no
// file can be added without being run. (Phase 1B.6: "a newly created test file cannot be silently excluded".)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('./suites.cjs');

test('every database test file is either a blocking suite or explicitly classified as not blocking', () => {
  assert.deepEqual(S.inventoryProblems(), []);
});

test('the package script runs the inventory-checked runner, not a hand-written glob', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(S.DIR, '..', '..', 'package.json'), 'utf8'));
  assert.match(pkg.scripts['test:db'], /run-suites\.cjs/);
  assert.doesNotMatch(
    pkg.scripts['test:db'],
    /\*\.test\.cjs|\[0-9/,
    'a glob here is how a new suite gets silently skipped',
  );
});

test('the defect reproductions are run by the manifest runner and every manifest id maps to a test', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(S.DIR, 'defects.manifest.json'), 'utf8'));
  const src = fs.readFileSync(path.join(S.DIR, '07-defect-repro.test.cjs'), 'utf8');
  for (const d of manifest.defects)
    assert.ok(src.includes(d.match), `no reproduction contains ${d.match} (${d.id})`);
  for (const d of manifest.defects.filter((x) => x.status === 'fixed')) {
    assert.ok(
      S.allTestFiles().includes(d.regression),
      `${d.id}: regression suite ${d.regression} is missing`,
    );
    assert.ok(
      S.blockingFiles().includes(d.regression),
      `${d.id}: its regression suite is not in the blocking run`,
    );
  }
});
