'use strict';
// The defect runner must distinguish a real reproduction from an unexpected pass, an unrelated failure,
// a regression of a fixed defect and an unlisted test. One run against a deliberately wrong manifest.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('runner reports each kind of violation separately and exits non-zero', () => {
  const real = JSON.parse(fs.readFileSync(path.join(__dirname, 'defects.manifest.json'), 'utf8'));
  const m = JSON.parse(JSON.stringify(real));
  const by = (id) => m.defects.find((d) => d.id === id);
  by('D-4').signature = 'a message this defect does not produce'; // an OPEN defect failing for another reason -> UNRELATED FAILURE
  by('D-11').status = 'open';
  by('D-11').signature = 'x'; // passes though listed open -> UNEXPECTEDLY PASSES
  by('D-6').status = 'fixed'; // an OPEN defect (still failing) claimed fixed -> REGRESSION
  m.defects = m.defects.filter((d) => d.id !== 'D-3'); // -> test not in manifest
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hms-defects-')), 'manifest.json');
  fs.writeFileSync(tmp, JSON.stringify(m));
  const r = spawnSync(process.execPath, [path.join(__dirname, 'run-defects.cjs')], {
    encoding: 'utf8',
    env: { ...process.env, HMS_DEFECTS_MANIFEST: tmp },
    maxBuffer: 16 * 1024 * 1024,
  });
  const out = r.stdout + r.stderr;
  assert.notEqual(r.status, 0, out);
  assert.match(out, /D-4\s+open\s+VIOLATION: UNRELATED FAILURE/);
  assert.match(out, /D-11\s+open\s+VIOLATION: UNEXPECTEDLY PASSES/);
  assert.match(out, /D-6\s+fixed\s+VIOLATION: REGRESSION/);
  assert.match(out, /VIOLATION: test not in manifest: \[G01\/CLN-1\]/);
  assert.match(out, /D-7\s+open\s+reproduced/, 'untouched defects are still recognised');
});
