'use strict';
// The destructive-setup guard must fail closed. These tests prove that wrong or remote targets are refused
// without any connection being opened, and that a missing disposable-test marker blocks truncation.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./lib.cjs');
const { guard } = L;

const real = () => L.stackEnv();
const withEnv = (patch, fn) => {
  const saved = {};
  for (const k of Object.keys(patch)) {
    saved[k] = process.env[k];
    if (patch[k] === undefined) delete process.env[k];
    else process.env[k] = patch[k];
  }
  try {
    return fn();
  } finally {
    for (const k of Object.keys(saved)) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
};

test('guard: the real disposable stack is positively identified', () => {
  assert.deepEqual(guard.problems(real()), []);
});

test('guard: refuses without the explicit destructive opt-in', () => {
  const bad = withEnv({ HMS_TEST_DESTRUCTIVE_OK: undefined }, () => guard.problems(real()));
  assert.ok(
    bad.some((m) => /opt-in missing/.test(m)),
    bad.join('; '),
  );
  assert.throws(
    () => withEnv({ HMS_TEST_DESTRUCTIVE_OK: 'yes' }, () => guard.assertDisposable(real())),
    /REFUSING/,
  );
});

test('guard: refuses another local project (wrong ports) without connecting to it', () => {
  const other = {
    API_URL: 'http://127.0.0.1:54321',
    DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
  };
  const bad = guard.problems(other);
  assert.ok(
    bad.some((m) => /API port 54321/.test(m)),
    bad.join('; '),
  );
  assert.ok(
    bad.some((m) => /DB port 54322/.test(m)),
    bad.join('; '),
  );
  assert.ok(
    !bad.some((m) => /system identifier|container/.test(m)),
    'must stop before any identity connection',
  );
});

test('guard: refuses a non-loopback (hosted/port-forwarded style) host before connecting', () => {
  const t0 = Date.now();
  const remote = {
    API_URL: 'https://example.invalid:55321',
    DB_URL: 'postgresql://postgres:x@db.example.invalid:55322/postgres',
  };
  const bad = guard.problems(remote);
  assert.ok(
    bad.some((m) => /DB host db\.example\.invalid is not loopback/.test(m)),
    bad.join('; '),
  );
  assert.ok(Date.now() - t0 < 5000, 'must not attempt a network connection');
});

test('guard: refuses a wrong database name on the right port', () => {
  const e = real();
  const wrong = { ...e, DB_URL: e.DB_URL.replace(/\/postgres$/, '/template1') };
  assert.ok(guard.problems(wrong).some((m) => /DB name is not postgres/.test(m)));
});

test('guard: destructive reset is blocked when the disposable-test marker is missing', () => {
  const e = real();
  guard.initMarker(e);
  const orgsBefore = L.scalar('select count(*) from hms.organizations');
  L.sql(`update hms_test.marker set note='tampered' where note like 'hms-disposable-test-database:%'`);
  try {
    assert.throws(() => guard.destroySyntheticData(e), /marker missing/);
    assert.equal(L.scalar('select count(*) from hms.organizations'), orgsBefore, 'nothing may be deleted');
  } finally {
    guard.initMarker(e);
  }
});
