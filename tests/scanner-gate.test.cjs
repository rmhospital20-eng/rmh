const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

// Run with `--conditions=react-server` so `server-only` resolves to its empty server build (see the test:scan script).
const { scannerConfig, uploadsEnabled, scanIsClean } = require('../apps/portal/lib/server/scanner.ts');

const TOKEN = 'unit-test-token';
let server, port, mode, seenAuth;
const keys = [
  'HMS_PRIVATE_SCANNER_URL',
  'HMS_PRIVATE_SCANNER_TOKEN',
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
const bytes = (text) => new Uint8Array(Buffer.from(text));

before(async () => {
  server = http.createServer((req, res) => {
    seenAuth = req.headers.authorization;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (mode === 'down') return res.writeHead(503).end();
      if (seenAuth !== 'Bearer ' + TOKEN) return res.writeHead(401).end();
      const body = Buffer.concat(chunks).toString('latin1');
      res.setHeader('content-type', 'application/json');
      if (mode === 'garbage') return res.end('not json');
      res.end(JSON.stringify({ clean: !body.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') }));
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
  mode = 'ok';
  seenAuth = undefined;
  for (const k of keys) delete process.env[k];
  process.env.HMS_PRIVATE_SCANNER_TOKEN = TOKEN;
});

test('no scanner configured means uploads are off and scanning throws, never passes', async () => {
  delete process.env.HMS_PRIVATE_SCANNER_TOKEN;
  process.env.HMS_PRIVATE_SCANNER_URL = 'https://scanner.example.test/scan';
  assert.equal(scannerConfig(), null, 'a URL without a token is not a scanner');
  assert.equal(uploadsEnabled(), false);
  await assert.rejects(scanIsClean(bytes('x')), { message: 'SCANNER_UNAVAILABLE' });
});

test('https scanners are accepted anywhere; plain http and look-alike URLs are not', () => {
  process.env.HMS_PRIVATE_SCANNER_URL = 'https://scanner.example.test/scan';
  assert.equal(uploadsEnabled(), true);
  for (const bad of ['http://scanner.example.test/scan', 'ftp://scanner.example.test', 'not a url', '']) {
    process.env.HMS_PRIVATE_SCANNER_URL = bad;
    assert.equal(scannerConfig(), null, bad);
  }
});

test('the loopback http stub is honoured only on the isolated synthetic stack', () => {
  process.env.HMS_PRIVATE_SCANNER_URL = `http://127.0.0.1:${port}/scan`;
  assert.equal(scannerConfig(), null, 'outside the isolated stack a loopback http scanner is refused');
  isolated();
  assert.notEqual(scannerConfig(), null);
  process.env.HMS_PRIVATE_SCANNER_URL = `http://localhost:${port}/scan`;
  assert.equal(scannerConfig(), null, 'only 127.0.0.1, not other hostnames');
  isolated();
  process.env.NODE_ENV = 'production';
  process.env.HMS_PRIVATE_SCANNER_URL = `http://127.0.0.1:${port}/scan`;
  assert.equal(scannerConfig(), null, 'never in a production build');
});

test('a clean file passes and the bearer token is sent', async () => {
  isolated();
  process.env.HMS_PRIVATE_SCANNER_URL = `http://127.0.0.1:${port}/scan`;
  assert.equal(await scanIsClean(bytes('an ordinary prescription')), true);
  assert.equal(seenAuth, 'Bearer ' + TOKEN);
});

test('the EICAR test file is rejected (false, not an error)', async () => {
  isolated();
  process.env.HMS_PRIVATE_SCANNER_URL = `http://127.0.0.1:${port}/scan`;
  const eicar = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
  assert.equal(await scanIsClean(bytes(eicar)), false);
});

test('a wrong token, an outage and an unreadable answer never count as clean', async () => {
  isolated();
  process.env.HMS_PRIVATE_SCANNER_URL = `http://127.0.0.1:${port}/scan`;
  process.env.HMS_PRIVATE_SCANNER_TOKEN = 'wrong';
  assert.equal(await scanIsClean(bytes('x')), false, '401 is a rejection');
  process.env.HMS_PRIVATE_SCANNER_TOKEN = TOKEN;
  mode = 'down';
  await assert.rejects(scanIsClean(bytes('x')), { message: 'SCANNER_UNAVAILABLE' });
  mode = 'garbage';
  assert.equal(await scanIsClean(bytes('x')), false);
  server.close();
  await assert.rejects(
    scanIsClean(bytes('x')),
    { message: 'SCANNER_UNAVAILABLE' },
    'unreachable is an outage',
  );
});
