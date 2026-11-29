'use strict';
// Direct table / storage access through the real PostgREST and Storage APIs, as each kind of caller.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const { GRANT_CLASS } = require('./spec/expected-access.cjs');

let st, pr, tokens;
before(async () => {
  st = L.loadState();
  pr = await S.principals(st);
  const tok = async (c) => (await c.auth.getSession()).data.session.access_token;
  tokens = {
    anon: L.stackEnv().ANON_KEY,
    pA: await tok(pr.pA),
    rec1: await tok(pr.rec1),
    admin1: await tok(pr.admin1),
    service: L.stackEnv().SERVICE_ROLE_KEY,
  };
});

const sensitive = [
  'patients',
  'appointments',
  'audit_logs',
  'prescriptions',
  'clinical_notes',
  'payments',
  'patient_documents',
  'patient_contacts',
];

test('hms tables are unreachable through the Data API for every caller (including service_role)', async () => {
  const leaks = [];
  for (const [who, token] of Object.entries(tokens))
    for (const table of sensitive)
      for (const schema of ['hms', 'public']) {
        const r = await L.restTable(token, schema, table);
        const rowsReturned = r.status === 200 && Array.isArray(r.body) && r.body.length > 0;
        if (rowsReturned || (schema === 'hms' && r.status === 200))
          leaks.push(`${who}:${schema}.${table}:${r.status}`);
      }
  assert.deepEqual(leaks, []);
});

test('hms_private schema is not exposed through the Data API', async () => {
  for (const [who, token] of Object.entries(tokens)) {
    const r = await L.restTable(token, 'hms_private', 'anything');
    assert.notEqual(r.status, 200, who);
  }
});

test('Data API writes to hms tables are refused for every caller', async () => {
  const e = L.stackEnv();
  const results = [];
  for (const [who, token] of Object.entries(tokens)) {
    const res = await fetch(`${e.API_URL}/rest/v1/audit_logs`, {
      method: 'POST',
      headers: {
        apikey: e.ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Profile': 'hms',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'qa.injected', resource_type: 'x', result: 'success' }),
    });
    results.push(`${who}:${res.status}`);
    assert.ok(res.status >= 400, `${who} write returned ${res.status}`);
  }
  assert.equal(
    L.scalar(`select count(*) from hms.audit_logs where action='qa.injected'`),
    0,
    results.join(' '),
  );
});

test('anonymous Data API exposes only the public RPCs', async () => {
  const e = L.stackEnv();
  const res = await fetch(`${e.API_URL}/rest/v1/`, {
    headers: { apikey: e.ANON_KEY, Authorization: `Bearer ${e.ANON_KEY}` },
  });
  if (res.status !== 200) {
    console.log('# anon OpenAPI not served (status ' + res.status + '); treated as closed');
    return;
  }
  const spec = await res.json();
  const rpcs = Object.keys(spec.paths || {})
    .filter((p) => p.startsWith('/rpc/'))
    .map((p) => p.slice(5))
    .sort();
  assert.deepEqual(rpcs, [...GRANT_CLASS.public].sort());
});

test('Storage: private bucket cannot be listed, read or written by anon or a patient session', async () => {
  const e = L.stackEnv();
  const attempts = [];
  for (const [who, token] of [
    ['anon', tokens.anon],
    ['pA', tokens.pA],
    ['rec1', tokens.rec1],
  ]) {
    const list = await fetch(`${e.API_URL}/storage/v1/object/list/hms-private-documents`, {
      method: 'POST',
      headers: { apikey: e.ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: '', limit: 10 }),
    });
    const body = await list.json().catch(() => null);
    attempts.push(`${who} list:${list.status}`);
    assert.ok(!(list.status === 200 && Array.isArray(body) && body.length > 0), `${who} listed objects`);
    const up = await fetch(`${e.API_URL}/storage/v1/object/hms-private-documents/qa/${who}.pdf`, {
      method: 'POST',
      headers: { apikey: e.ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/pdf' },
      body: '%PDF-1.4 qa',
    });
    attempts.push(`${who} upload:${up.status}`);
    assert.ok(up.status >= 400, `${who} could upload (${up.status})`);
    const pub = await fetch(`${e.API_URL}/storage/v1/object/public/hms-private-documents/qa/${who}.pdf`);
    assert.ok(pub.status >= 400, 'public URL served an object');
  }
  assert.equal(
    L.scalar(`select count(*) from storage.objects where bucket_id='hms-private-documents'`),
    0,
    attempts.join(' '),
  );
});
