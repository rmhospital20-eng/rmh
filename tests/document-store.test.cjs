const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

// Run with `--conditions=react-server` and the ts-resolve import (see the test:scan script).
const {
  b2Config,
  b2Enabled,
  b2State,
  isB2Path,
  b2Put,
  b2Get,
  b2Delete,
} = require('../apps/portal/lib/server/document-store.ts');

const KEY_ID = 'TESTKEYID0001';
const uuid = () => crypto.randomUUID();
const objectKey = () => `${uuid()}/${uuid()}/b2-${uuid()}`;
let server, port, store, seen, mode;
const keys = [
  'HMS_B2_ENDPOINT',
  'HMS_B2_REGION',
  'HMS_B2_BUCKET',
  'HMS_B2_KEY_ID',
  'HMS_B2_APPLICATION_KEY',
  'NODE_ENV',
  'HMS_LOCAL_PREVIEW',
  'HMS_ORGANIZATION_SLUG',
  'NEXT_PUBLIC_SUPABASE_URL',
];
const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
const isolated = () => {
  process.env.NODE_ENV = 'development';
  process.env.HMS_LOCAL_PREVIEW = 'phase3b';
  process.env.HMS_ORGANIZATION_SLUG = 'rm-local-synthetic';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:56321';
};
const configure = () => {
  isolated();
  process.env.HMS_B2_ENDPOINT = `http://127.0.0.1:${port}`;
  process.env.HMS_B2_REGION = 'us-east-005';
  process.env.HMS_B2_BUCKET = 'rm-hospital';
  process.env.HMS_B2_KEY_ID = KEY_ID;
  process.env.HMS_B2_APPLICATION_KEY = 'unit-test-application-key';
};

before(async () => {
  // A tiny S3: path-style PUT/GET/DELETE of whole objects, just enough to see what the client sends.
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks) });
      if (mode === 'down')
        return res
          .writeHead(503, { 'content-type': 'application/xml' })
          .end('<Error><Code>ServiceUnavailable</Code></Error>');
      if (mode === 'denied')
        return res
          .writeHead(403, { 'content-type': 'application/xml' })
          .end('<Error><Code>AccessDenied</Code></Error>');
      const key = decodeURIComponent((req.url || '').split('?')[0]);
      if (req.method === 'PUT') {
        store.set(key, { body: Buffer.concat(chunks), type: req.headers['content-type'] });
        return res.writeHead(200, { etag: '"x"' }).end();
      }
      if (req.method === 'GET') {
        const hit = store.get(key);
        if (!hit)
          return res
            .writeHead(404, { 'content-type': 'application/xml' })
            .end('<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>');
        return res
          .writeHead(200, { 'content-type': hit.type, 'content-length': hit.body.length })
          .end(hit.body);
      }
      if (req.method === 'DELETE') {
        store.delete(key);
        return res.writeHead(204).end();
      }
      res.writeHead(405).end();
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});
after(() => {
  server.close();
  for (const k of keys) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(() => {
  store = new Map();
  seen = [];
  mode = 'ok';
  for (const k of keys) delete process.env[k];
});

test('B2 is off unless every setting is present, so the current Supabase behaviour is the default', () => {
  assert.equal(b2Enabled(), false);
  configure();
  assert.equal(b2Enabled(), true);
  for (const k of [
    'HMS_B2_ENDPOINT',
    'HMS_B2_REGION',
    'HMS_B2_BUCKET',
    'HMS_B2_KEY_ID',
    'HMS_B2_APPLICATION_KEY',
  ]) {
    configure();
    process.env[k] = '';
    assert.equal(b2Config(), null, `${k} empty`);
  }
});

test('the endpoint must be https; plain http only to 127.0.0.1 on the isolated synthetic stack', () => {
  configure();
  process.env.HMS_B2_ENDPOINT = 'https://s3.us-east-005.backblazeb2.com';
  assert.notEqual(b2Config(), null);
  for (const bad of ['http://s3.us-east-005.backblazeb2.com', 'ftp://example.test', 'not a url']) {
    process.env.HMS_B2_ENDPOINT = bad;
    assert.equal(b2Config(), null, bad);
  }
  process.env.HMS_B2_ENDPOINT = `http://127.0.0.1:${port}`;
  assert.notEqual(b2Config(), null, 'loopback allowed on the isolated stack');
  process.env.NODE_ENV = 'production';
  assert.equal(b2Config(), null, 'never in a production build');
  isolated();
  process.env.HMS_B2_ENDPOINT = `http://localhost:${port}`;
  assert.equal(b2Config(), null, 'only 127.0.0.1');
});

test('put, get and delete round-trip binary bytes and the content type', async () => {
  configure();
  const key = objectKey(),
    bytes = new Uint8Array(crypto.randomBytes(5000));
  bytes[0] = 0xff;
  await b2Put(key, bytes, 'application/pdf');
  const got = await b2Get(key);
  assert.equal(got.contentType, 'application/pdf');
  assert.deepEqual(Buffer.from(got.bytes), Buffer.from(bytes));
  await b2Delete(key);
  assert.equal(await b2Get(key), null, 'deleted object is gone');
  await b2Delete(key); // deleting what is not there is not an error
});

test('requests are signed with the key id and carry none of the checksum features that B2 rejects', async () => {
  configure();
  const key = objectKey();
  await b2Put(key, new Uint8Array([1, 2, 3]), 'application/pdf');
  await b2Get(key);
  await b2Delete(key);
  assert.equal(seen.length, 3);
  for (const r of seen) {
    assert.match(
      r.headers.authorization,
      new RegExp(`^AWS4-HMAC-SHA256 Credential=${KEY_ID}/\\d{8}/us-east-005/s3/aws4_request`),
    );
    assert.ok(
      r.url.startsWith('/rm-hospital/'),
      'bucket addressed in the path on the loopback stub: ' + r.url,
    );
    for (const h of Object.keys(r.headers))
      assert.doesNotMatch(h, /^x-amz-(checksum-|sdk-checksum-algorithm|trailer)/, `${r.method} sent ${h}`);
    assert.notEqual(r.headers['content-encoding'], 'aws-chunked', `${r.method} must not be aws-chunked`);
    assert.doesNotMatch(
      String(r.headers['x-amz-content-sha256'] || ''),
      /STREAMING/,
      `${r.method} must not stream-sign`,
    );
  }
  assert.deepEqual(
    [...seen[0].body],
    [1, 2, 3],
    'the stored body is exactly the bytes, not a chunk-framed copy',
  );
});

test('a missing object is null, but errors are never mistaken for "missing"', async () => {
  configure();
  assert.equal(await b2Get(objectKey()), null);
  mode = 'denied';
  await assert.rejects(
    b2Get(objectKey()),
    { message: 'STORAGE_UNAVAILABLE' },
    'AccessDenied is an outage, not "not found"',
  );
  await assert.rejects(b2Put(objectKey(), new Uint8Array([1]), 'application/pdf'), {
    message: 'STORAGE_UNAVAILABLE',
  });
});

test('a provider outage or an unreachable endpoint fails closed with STORAGE_UNAVAILABLE', async () => {
  configure();
  mode = 'down';
  await assert.rejects(b2Put(objectKey(), new Uint8Array([1]), 'application/pdf'), {
    message: 'STORAGE_UNAVAILABLE',
  });
  await assert.rejects(b2Get(objectKey()), { message: 'STORAGE_UNAVAILABLE' });
  await assert.rejects(b2Delete(objectKey()), { message: 'STORAGE_UNAVAILABLE' });
  assert.equal(store.size, 0);
  process.env.HMS_B2_ENDPOINT = 'http://127.0.0.1:1';
  await assert.rejects(b2Get(objectKey()), { message: 'STORAGE_UNAVAILABLE' }, 'connection refused');
});

test('B2 not configured is an outage for callers that need it, never a silent no-op', async () => {
  await assert.rejects(b2Put(objectKey(), new Uint8Array([1]), 'application/pdf'), {
    message: 'STORAGE_UNAVAILABLE',
  });
  await assert.rejects(b2Get(objectKey()), { message: 'STORAGE_UNAVAILABLE' });
});

test('only keys of the documented shape are accepted, so a stored path can never walk elsewhere', async () => {
  configure();
  const bad = [
    '',
    '../secret',
    '/abs/path',
    `${uuid()}/${uuid()}/plain-${uuid()}`,
    `${uuid()}/${uuid()}/b2-${uuid()}/extra`,
    'a/b/b2-c',
    `${uuid()}/../b2-${uuid()}`,
  ];
  for (const key of bad) {
    await assert.rejects(b2Get(key), { message: 'INVALID_REQUEST' }, JSON.stringify(key));
    await assert.rejects(b2Put(key, new Uint8Array([1]), 'application/pdf'), { message: 'INVALID_REQUEST' });
    await assert.rejects(b2Delete(key), { message: 'INVALID_REQUEST' });
  }
  assert.equal(seen.length, 0, 'nothing reached the provider');
});

test('keys set but settings unusable is "misconfigured" (callers refuse), not "off" (which means use Supabase)', () => {
  assert.equal(b2State(), 'off');
  configure();
  assert.equal(b2State(), 'on');
  process.env.HMS_B2_ENDPOINT = 'http://s3.us-east-005.backblazeb2.com';
  assert.equal(b2State(), 'misconfigured', 'a typo in the endpoint must not silently switch stores');
  delete process.env.HMS_B2_BUCKET;
  assert.equal(b2State(), 'misconfigured');
  // The pre-filled .env.local: non-secret settings present, both keys still empty = simply not enabled yet.
  for (const k of keys) delete process.env[k];
  Object.assign(process.env, {
    HMS_B2_ENDPOINT: 'https://s3.us-east-005.backblazeb2.com',
    HMS_B2_REGION: 'us-east-005',
    HMS_B2_BUCKET: 'rm-hospital',
    HMS_B2_KEY_ID: '',
    HMS_B2_APPLICATION_KEY: '',
  });
  assert.equal(b2State(), 'off');
});

test('isB2Path recognises only the paths this store writes', () => {
  assert.equal(isB2Path(objectKey()), true);
  assert.equal(isB2Path(`${uuid()}/${uuid()}/${uuid()}`), false, 'legacy Supabase path');
  assert.equal(isB2Path(`${uuid()}/${uuid()}/b2-not-a-uuid`), false);
  assert.equal(isB2Path('healthcheck/' + uuid()), false, 'health-check objects are not documents');
});
