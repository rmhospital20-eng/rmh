const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const request = (pathname) =>
  new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port: 3612,
        path: pathname,
        headers: { cookie: 'hms-language=en; HMS_PUBLIC_SHOWCASE=true', 'x-hms-content-mode': 'development' },
      },
      (res) => {
        let body = '';
        res.on('data', (b) => (body += b));
        res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
      },
    );
    req.setTimeout(10000, () => req.destroy(new Error('HTTP timeout')));
    req.on('error', reject);
  });
const forbidden =
  /Dr\. (?:Ananya Sharma|Arjun Mehta|Meera Rao)|PGDGM|7870596004|care@rmhospital\.example|CONFLICTING_INFORMATION|SRC-OWNER-CHAT-PHASE3/;
(async () => {
  const checks = [];
  for (const route of [
    '/',
    '/en',
    '/hi/doctors/dr-ambedkar-ranjan',
    '/doctors',
    '/about',
    '/health-library',
    '/request-callback',
    '/sitemap.xml',
    '/robots.txt',
  ]) {
    const result = await request(route);
    assert.ok(result.status < 500, route + ' server error');
    assert.ok(!forbidden.test(result.body), route + ' leaked development data');
    if (route === '/') assert.equal(result.status, 200);
    checks.push(route + ': ' + result.status + '; no draft data');
  }
  for (const route of [
    '/images/ananya-sharma.webp',
    '/_next/image?url=%2Fimages%2Fananya-sharma.webp&w=640&q=75',
    '/%69mages/arjun-mehta.webp',
  ]) {
    const result = await request(route);
    assert.equal(result.status, 404, route);
    assert.ok(!forbidden.test(result.body));
    checks.push(route + ': blocked');
  }
  // With launchReady false, the existing layout renders its neutral unavailable
  // shell even for unknown paths (HTTP 200). Assert HTML/unavailable rather than
  // mistake that shell for a publicly served evidence/JSON file.
  for (const route of [
    '/docs/website-content/identity-evidence/unknown.jpeg',
    '/docs/website-content/master-information.json',
  ]) {
    const result = await request(route);
    assert.ok(
      result.status === 404 ||
        (result.status === 200 &&
          result.body.includes('The hospital website is temporarily unavailable') &&
          /^text\/html/.test(result.headers['content-type'])),
    );
    assert.ok(!forbidden.test(result.body));
    checks.push(route + ': no file served; safe unavailable/404 response');
  }
  const files = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith('.js')) files.push(p);
    }
  }
  walk(path.resolve('apps/website/.next-phase3b-identity-build/static'));
  for (const file of files)
    assert.ok(!forbidden.test(fs.readFileSync(file, 'utf8')), 'Client bundle leaked drafts: ' + file);
  const out = path.resolve('review/website-phase3');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, 'production-isolation.json'),
    JSON.stringify(
      {
        reviewedOn: '2026-12-01',
        configuration:
          'Actual production build, HMS_PUBLIC_SHOWCASE=true, no backend; malicious browser toggle attempts ignored',
        checks,
        clientJavaScriptFilesScanned: files.length,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    `PASS: ${checks.length} production HTTP checks; ${files.length} client JavaScript bundles contain no fixture identities, new phone/credentials or source markers.`,
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
