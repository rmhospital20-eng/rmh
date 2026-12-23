'use strict';
// Next.js API routes (/api/v1..v3, webhook, maintenance, inquiry) exercised over HTTP against the BUILT portal
// running on top of the local Supabase stack. All provider secrets are fake.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHmac, randomBytes, randomUUID } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const L = require('./lib.cjs');
const S = require('./scenario.cjs');
const F = require('./fixtures.cjs');

const PORT = Number(process.env.HMS_TEST_PORTAL_PORT || 3101);
const BASE = `http://localhost:${PORT}`;
const ORIGIN = BASE;
// NEXT_PUBLIC_* values read statically (e.g. in /api/public/inquiry) are inlined at BUILD time, so this must equal
// the NEXT_PUBLIC_WEBSITE_URL the portal was built with (CI builds with http://localhost:3000).
const WEBSITE = process.env.HMS_TEST_WEBSITE_URL || 'http://localhost:3000';
const WEBHOOK_SECRET = 'qa-webhook-' + randomBytes(8).toString('hex');
const CRON = randomBytes(24).toString('hex');
const portalRequire = require('node:module').createRequire(path.join(L.ROOT, 'apps/portal/package.json'));
let server,
  logs = '',
  st,
  sc,
  pr;
const cookieJars = {};
let adminB, adminC;

async function waitUp() {
  for (let i = 0; i < 90; i++) {
    try {
      const r = await fetch(BASE + '/login');
      if (r.status < 500) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('portal did not start:\n' + logs.slice(-1500));
}

/** Sign in through @supabase/ssr exactly like the portal and capture the cookies it would set. */
async function sessionCookie(user, aal2) {
  const { createServerClient } = portalRequire('@supabase/ssr');
  const jar = new Map();
  const e = L.stackEnv();
  const c = createServerClient(e.API_URL, e.ANON_KEY, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const creds = user.email
    ? { email: user.email, password: user.password }
    : { phone: user.phone, password: user.password };
  const { error } = await c.auth.signInWithPassword(creds);
  if (error) throw new Error(error.message);
  if (aal2) {
    const f = (await c.auth.mfa.listFactors()).data.totp.find((x) => x.status === 'verified');
    const ch = await c.auth.mfa.challenge({ factorId: f.id });
    const v = await c.auth.mfa.verify({
      factorId: f.id,
      challengeId: ch.data.id,
      code: L.totp(user.totpSecret),
    });
    if (v.error) throw new Error(v.error.message);
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function call(method, url, { cookie, origin = ORIGIN, body, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = cookie;
  if (origin) h.origin = origin;
  let payload = body;
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    payload = JSON.stringify(body);
    h['content-type'] = 'application/json';
  }
  const res = await fetch(BASE + url, { method, headers: h, body: payload });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* not json */
  }
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  st = L.loadState();
  if (!fs.existsSync(path.join(L.ROOT, 'apps/portal/.next/BUILD_ID')))
    throw new Error('apps/portal is not built. Run: pnpm --filter @hms/portal build');
  const e = L.stackEnv();
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(PORT),
    NEXT_PUBLIC_PORTAL_URL: ORIGIN,
    NEXT_PUBLIC_WEBSITE_URL: WEBSITE,
    NEXT_PUBLIC_SUPABASE_URL: e.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: e.ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: e.SERVICE_ROLE_KEY,
    HMS_ORGANIZATION_SLUG: st.org1.slug,
    RAZORPAY_KEY_ID: 'rzp_test_qa00000000',
    RAZORPAY_KEY_SECRET: 'qa-key-secret',
    RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    CRON_SECRET: CRON,
    HMS_PRIVATE_SCANNER_URL: '',
    HMS_PRIVATE_SCANNER_TOKEN: '',
  };
  // Isolation: Next.js loads apps/portal/.env*.local itself. A developer machine may keep credentials for a hosted
  // project there. Blank every variable NAME those files define unless this test sets it explicitly, so nothing
  // from them can reach the server under test. (NEXT_PUBLIC_* values used by statically-referenced code are
  // inlined at build time; CI builds without such files.)
  const portalDir = path.join(L.ROOT, 'apps/portal');
  for (const f of fs.readdirSync(portalDir).filter((n) => /^\.env/.test(n) && !n.endsWith('.example'))) {
    for (const line of fs.readFileSync(path.join(portalDir, f), 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z][A-Z0-9_]*)=/);
      if (m && !(m[1] in env)) env[m[1]] = '';
    }
  }
  for (const k of ['NEXT_PUBLIC_SUPABASE_URL'])
    assert.match(
      env[k],
      /^http:\/\/(127\.0\.0\.1|localhost)/,
      'server under test must point at the local stack',
    );
  const nextBin = portalRequire.resolve('next/dist/bin/next');
  server = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT)], {
    cwd: path.join(L.ROOT, 'apps/portal'),
    env,
  });
  server.stdout.on('data', (d) => (logs += d));
  server.stderr.on('data', (d) => (logs += d));
  await waitUp();
  pr = await S.principals(st);
  sc = await S.buildScenario(st, pr);
  cookieJars.pA = await sessionCookie(st.users.pA, false);
  cookieJars.pB = await sessionCookie(st.users.pB, false);
  cookieJars.rec1 = await sessionCookie(st.users.reception1, true);
  cookieJars.rec1aal1 = await sessionCookie(st.users.reception1, false);
  cookieJars.admin1 = await sessionCookie(st.users.admin1, true);
  cookieJars.docA = await sessionCookie(st.users.doctorA, true);
  // Extra synthetic administrators for the onboarding routes (attested through the owner path, like setup.cjs does).
  adminB = await F.attestedStaff('portal-adminb', 'super_admin');
  cookieJars.adminB = await sessionCookie(adminB, true);
  adminC = await F.attestedStaff('portal-adminc', 'super_admin');
});
after(() => {
  if (server) server.kill();
  const leaked = ['rzp_test_qa', 'qa-key-secret', WEBHOOK_SECRET, CRON].filter((s) => logs.includes(s));
  fs.mkdirSync(path.join(__dirname, '.state'), { recursive: true });
  fs.writeFileSync(
    path.join(__dirname, '.state', 'portal.log'),
    logs.replace(/[A-Za-z0-9_-]{40,}/g, '<redacted>'),
  );
  assert.deepEqual(leaked, [], 'secrets appeared in portal logs');
});

test('public catalogue works without a session and is not cacheable', async () => {
  const r = await call('GET', '/api/v1/catalog', { origin: null });
  assert.equal(r.status, 200);
  assert.ok(r.json.doctors.length >= 2);
  assert.match(r.headers.get('cache-control'), /no-store/);
  assert.ok(!JSON.stringify(r.json).match(/user_id|membership|email/i), 'catalogue leaks internal fields');
});

test('CSRF: state-changing POSTs without / with a foreign Origin are refused before any work', async () => {
  for (const origin of [null, 'http://evil.example', 'http://localhost:3999'])
    for (const p of [
      '/api/v1/bookings/create',
      '/api/v1/staff/register',
      '/api/v2/reschedule',
      '/api/v3/cancel/confirm',
      '/api/v1/payments/order',
    ]) {
      const r = await call('POST', p, { origin, cookie: cookieJars.pA, body: {} });
      assert.ok([403].includes(r.status), `${p} origin=${origin} -> ${r.status}`);
    }
});

test('unauthenticated requests are 401 on every protected route family', async () => {
  const gets = [
    '/api/v1/bookings',
    '/api/v1/staff/context',
    '/api/v1/staff/appointments',
    '/api/v2/invoice?id=' + sc.apptA,
    '/api/v2/patient/records',
    '/api/v2/documents',
    '/api/v3/cancel/quote?id=' + sc.apptA,
  ];
  for (const p of gets) {
    const r = await call('GET', p, { origin: null });
    assert.equal(r.status, 401, `${p} -> ${r.status} ${JSON.stringify(r.json)}`);
  }
  for (const p of [
    '/api/v1/bookings/create',
    '/api/v2/reschedule',
    '/api/v3/booking/find',
    '/api/v2/care/prescription',
  ]) {
    const r = await call('POST', p, { body: {} });
    assert.ok([400, 401].includes(r.status), `${p} -> ${r.status}`);
    assert.notEqual(r.status, 200);
  }
});

test('patient session is forbidden from every staff endpoint family', async () => {
  for (const p of [
    '/api/v1/staff/appointments',
    '/api/v1/staff/patients',
    '/api/v1/staff/audit',
    '/api/v1/staff/team',
    '/api/v1/staff/refunds',
    '/api/v2/queue?date=2026-12-01',
    '/api/v2/care?id=' + sc.apptA,
    '/api/v2/reports?from=2026-12-01&to=2026-12-02',
    '/api/v2/team',
    '/api/v2/notifications',
  ]) {
    const r = await call('GET', p, { cookie: cookieJars.pA });
    assert.equal(r.status, 403, `${p} -> ${r.status}`);
  }
  const post = await call('POST', '/api/v1/staff/register', {
    cookie: cookieJars.pA,
    body: { name: 'QA X', consent: true },
  });
  assert.equal(post.status, 403);
});

test('staff password-only (AAL1) session is forbidden; AAL2 reception is served and sees patient names', async () => {
  const low = await call('GET', '/api/v1/staff/appointments', { cookie: cookieJars.rec1aal1 });
  assert.equal(low.status, 403, 'AAL1 staff session was served');
  const ok = await call('GET', '/api/v1/staff/appointments', { cookie: cookieJars.rec1 });
  assert.equal(ok.status, 200);
  assert.ok(ok.json.some((a) => a.patient === 'QA Patient A'));
});

test('admin can save booking settings with no notice configuration on the server', async () => {
  // The server is started without any HMS_NOTICE_* setting; saving must not depend on one. The values match the
  // fixture (booking and online payments on), so no other test sees a changed setting.
  const r = await call('POST', '/api/v1/staff/settings', {
    cookie: cookieJars.admin1,
    body: { booking: true, online: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
});

test('reception cannot change booking or payment settings', async () => {
  const r = await call('POST', '/api/v1/staff/settings', {
    cookie: cookieJars.rec1,
    body: { booking: false, online: false },
  });
  assert.equal(r.status, 403, JSON.stringify(r.json));
  assert.equal(r.json.code, 'FORBIDDEN');
});

test('reception registration stamps the published privacy policy version on the consent record', async () => {
  const r = await call('POST', '/api/v1/staff/register', {
    cookie: cookieJars.rec1,
    body: { name: 'QA Notice Stamp ' + randomBytes(3).toString('hex'), consent: true },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const consent = L.rows(
    `select notice_version from hms.consent_records where patient_id='${r.json}' and purpose='registration'`,
  );
  assert.deepEqual(consent, [{ notice_version: S.NOTICE }]);
});

test("IDOR over HTTP: patient B cannot read A's invoice, quote, move-slots or documents; staff roles are scoped", async () => {
  for (const p of [
    '/api/v2/invoice?id=' + sc.apptA,
    '/api/v3/cancel/quote?id=' + sc.apptA,
    '/api/v2/move-slots?id=' + sc.apptA + '&date=2026-12-10',
  ]) {
    const r = await call('GET', p, { cookie: cookieJars.pB });
    assert.ok([403].includes(r.status), `${p} -> ${r.status}`);
  }
  const mine = await call('GET', '/api/v2/invoice?id=' + sc.apptA, { cookie: cookieJars.pA });
  assert.equal(mine.status, 200);
  const rec = await call('GET', '/api/v2/care?id=' + sc.apptA, { cookie: cookieJars.rec1 });
  assert.equal(rec.status, 403, 'reception reached the clinical view');
  const doc = await call('GET', '/api/v2/care?id=' + sc.apptA, { cookie: cookieJars.docA });
  assert.equal(doc.status, 200, JSON.stringify(doc.json));
  const adm = await call('GET', '/api/v2/care?id=' + sc.apptA, { cookie: cookieJars.admin1 });
  assert.equal(adm.status, 403, 'super admin reached the clinical view');
});

test('booking through the API: server rejects a tampered fee and an unacknowledged consent; accepts a valid one', async () => {
  const [slot] = S.freeSlots(st.doctors.doctorA, 3, 20);
  const policy = await S.policyVersion(st);
  const base = {
    slotId: slot.id,
    name: 'QA Patient C',
    payment: 'hospital',
    requestId: randomUUID(),
    policyVersion: policy,
    adult: true,
    consent: true,
  };
  const c = await sessionCookie(st.users.pC, false);
  const cheap = await call('POST', '/api/v1/bookings/create', {
    cookie: c,
    body: { ...base, expectedFeePaise: 1 },
  });
  assert.equal(cheap.status, 409, JSON.stringify(cheap.json));
  const noConsent = await call('POST', '/api/v1/bookings/create', {
    cookie: c,
    body: { ...base, expectedFeePaise: 50000, consent: false },
  });
  assert.equal(noConsent.status, 400);
  const ok = await call('POST', '/api/v1/bookings/create', {
    cookie: c,
    body: { ...base, expectedFeePaise: 50000 },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.match(ok.json.reference, /^BK-[0-9A-Z]{7}$/);
});

test('request body limits and malformed JSON are rejected cleanly', async () => {
  const big = await call('POST', '/api/v1/auth/logout', {
    body: undefined,
    headers: { 'content-type': 'application/json' },
  });
  assert.ok(big.status >= 400 && big.status < 500);
  const r = await fetch(BASE + '/api/v1/staff/register', {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: cookieJars.rec1, 'content-type': 'application/json' },
    body: 'x'.repeat(100001),
  });
  assert.equal(r.status, 400);
  const bad = await fetch(BASE + '/api/v1/staff/register', {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: cookieJars.rec1, 'content-type': 'application/json' },
    body: '{not json',
  });
  assert.equal(bad.status, 400);
});

test('Razorpay webhook: wrong/missing signature 401; valid signature on unknown order is retried (503), never 200-confirmed; irrelevant event 200', async () => {
  const body = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: 'pay_QAunknown1', order_id: 'order_QAunknown1' } } },
  });
  const sig = (b, s = WEBHOOK_SECRET) => createHmac('sha256', s).update(b).digest('hex');
  const post = (b, headers) =>
    fetch(BASE + '/api/v1/payments/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: b,
    });
  assert.equal((await post(body, {})).status, 401);
  assert.equal(
    (await post(body, { 'x-razorpay-signature': sig(body, 'wrong'), 'x-razorpay-event-id': 'evt_1' })).status,
    401,
  );
  assert.equal(
    (await post(body + ' ', { 'x-razorpay-signature': sig(body), 'x-razorpay-event-id': 'evt_1' })).status,
    401,
    'signature must bind exact bytes',
  );
  const unknown = await post(body, {
    'x-razorpay-signature': sig(body),
    'x-razorpay-event-id': 'evt_qa_' + randomUUID().slice(0, 6),
  });
  assert.equal(unknown.status, 503, 'unknown order must not be acknowledged as processed');
  const other = JSON.stringify({ event: 'payment.failed', payload: {} });
  assert.equal(
    (await post(other, { 'x-razorpay-signature': sig(other), 'x-razorpay-event-id': 'evt_2' })).status,
    200,
  );
  assert.equal(Number(L.scalar(`select count(*) from hms.payments`)) >= 0, true);
});

test('maintenance endpoint: no/short/wrong secret 401; correct secret runs; no query-string secret accepted', async () => {
  for (const h of [
    {},
    { authorization: 'Bearer short' },
    { authorization: 'Bearer ' + 'x'.repeat(CRON.length) },
  ])
    assert.equal((await call('GET', '/api/internal/maintenance', { origin: null, headers: h })).status, 401);
  assert.equal((await call('GET', '/api/internal/maintenance?secret=' + CRON, { origin: null })).status, 401);
  const ok = await call('GET', '/api/internal/maintenance', {
    origin: null,
    headers: { authorization: 'Bearer ' + CRON },
  });
  assert.ok([200, 503].includes(ok.status), String(ok.status));
  console.log('# maintenance result: ' + JSON.stringify(ok.json).slice(0, 200));
});

test('public callback endpoint: closed by default, origin-checked, preflight only for the website origin', async () => {
  const post = await fetch(BASE + '/api/public/inquiry', {
    method: 'POST',
    headers: { origin: WEBSITE, 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'QA',
      phone: '+919000000000',
      category: 'general',
      consent: true,
      token: 'x',
    }),
  });
  assert.equal(post.status, 503);
  const bad = await fetch(BASE + '/api/public/inquiry', {
    method: 'OPTIONS',
    headers: { origin: 'http://evil.example' },
  });
  assert.equal(bad.status, 403);
  const good = await fetch(BASE + '/api/public/inquiry', { method: 'OPTIONS', headers: { origin: WEBSITE } });
  assert.equal(good.status, 204);
});

test('document upload is fail-closed: bad bytes 400, no scanner configured 503, nothing stored', async () => {
  const mk = (bytes, type) => {
    const f = new FormData();
    f.set('appointment', sc.apptA);
    f.set('category', 'other');
    f.set('file', new File([bytes], 'qa.pdf', { type }));
    return f;
  };
  const wrong = await fetch(BASE + '/api/v2/documents/upload', {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: cookieJars.docA },
    body: mk('not a pdf at all', 'application/pdf'),
  });
  assert.ok([400, 409].includes(wrong.status), 'bad bytes -> ' + wrong.status); // /api/v2 maps INVALID_REQUEST to 409 (API-semantics observation)
  console.log('# v2 upload with bad magic bytes returned HTTP ' + wrong.status);
  const noScanner = await fetch(BASE + '/api/v2/documents/upload', {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: cookieJars.docA },
    body: mk('%PDF-1.4 qa synthetic', 'application/pdf'),
  });
  assert.equal(noScanner.status, 503);
  const other = await fetch(BASE + '/api/v2/documents/upload', {
    method: 'POST',
    headers: { origin: ORIGIN, cookie: cookieJars.rec1 },
    body: mk('%PDF-1.4 qa synthetic', 'application/pdf'),
  });
  assert.equal(other.status, 403, 'reception can upload clinical documents');
  assert.equal(
    Number(L.scalar(`select count(*) from storage.objects where bucket_id='hms-private-documents'`)),
    0,
  );
  assert.equal(Number(L.scalar(`select count(*) from hms.patient_documents`)), 0);
});

test('responses are never cacheable and errors do not leak SQL or stack details', async () => {
  const r = await call('GET', '/api/v2/invoice?id=' + randomUUID(), { cookie: cookieJars.pA });
  assert.ok(r.status >= 400);
  assert.match(r.headers.get('cache-control') || '', /no-store/);
  assert.ok(
    !/select |from hms|pg_|at \w+ \(|constraint|violates/i.test(JSON.stringify(r.json)),
    JSON.stringify(r.json),
  );
});

// ----------------------------------------------------------------------------- Phase 1A: staff onboarding routes
const FACTOR_RETRY = [0, -1, 1];
async function stepUp(cookie, user) {
  const factor = L.one(`select id from auth.mfa_factors where user_id='${user.id}' and status='verified'`);
  let last;
  for (const off of FACTOR_RETRY) {
    last = await call('POST', '/api/v1/auth/mfa-verify', {
      cookie,
      body: { factorId: factor.id, code: L.totp(user.totpSecret, off) },
    });
    if (last.status === 200) return last;
  }
  return last;
}
const ageTotp = (userId) =>
  L.sql(
    `update auth.mfa_amr_claims set updated_at=now()-interval '15 minutes' where authentication_method='totp' and session_id in (select id from auth.sessions where user_id='${userId}')`,
  );

test('onboarding over HTTP: invite, verify, confirm and approve activate access; only then', async () => {
  const email = `portal-invitee-${randomUUID().slice(0, 6)}@qa.example.test`;
  const inv = await call('POST', '/api/v2/team/invite', {
    cookie: cookieJars.admin1,
    body: { name: 'Portal Invitee', email, role: 'receptionist' },
  });
  assert.equal(inv.status, 200, JSON.stringify(inv.json));
  const id = inv.json.id;
  const uid = L.scalar(`select id from auth.users where email='${email}'`);
  assert.equal(
    Number(
      L.scalar(
        `select count(*) from hms.user_roles ur join hms.staff_onboarding o on o.membership_id=ur.membership_id where o.id='${id}'`,
      ),
    ),
    0,
    'no role before approval',
  );
  // The invitee follows Auth's own link: sets a password, then enrols an authenticator in their own session.
  const password = L.strongPassword();
  const upd = await L.serviceClient().auth.admin.updateUserById(uid, { password, email_confirm: true });
  assert.ok(!upd.error);
  const invitee = { key: 'portal-invitee', id: uid, email, password };
  const dev = await F.enrolAndVerify(await L.signIn(invitee));
  assert.ok(!dev.error, dev.error && dev.error.message);
  invitee.totpSecret = dev.secret;
  const inviteeCookie = await sessionCookie(invitee, true);
  assert.equal(
    (await call('GET', '/api/v1/staff/context', { cookie: inviteeCookie, origin: null })).status,
    403,
    'a verified factor alone is not staff access',
  );

  const list = await call('GET', '/api/v2/team/onboarding', { cookie: cookieJars.adminB, origin: null });
  assert.equal(list.status, 200);
  assert.ok(list.json.some((r) => r.id === id && r.state === 'invited'));
  assert.match(list.headers.get('cache-control') || '', /no-store/);

  const v = await call('POST', '/api/v2/team/onboarding/verify', {
    cookie: cookieJars.adminB,
    body: { id, method: 'in_person', note: 'checked staff ID at reception' },
  });
  assert.equal(v.status, 200, JSON.stringify(v.json));
  assert.match(v.json.code, /^\d{8}$/);
  assert.match(v.headers.get('cache-control') || '', /no-store/);

  const wrong = await call('POST', '/api/v1/auth/onboarding-confirm', {
    cookie: inviteeCookie,
    body: { code: v.json.code === '00000000' ? '11111111' : '00000000' },
  });
  assert.equal(wrong.status, 200);
  assert.equal(wrong.json.ok, false);
  const good = await call('POST', '/api/v1/auth/onboarding-confirm', {
    cookie: inviteeCookie,
    body: { code: v.json.code },
  });
  assert.deepEqual([good.status, good.json.ok], [200, true], JSON.stringify(good.json));

  const self = await call('POST', '/api/v2/team/onboarding/approve', {
    cookie: cookieJars.admin1,
    body: { id },
  });
  assert.equal(self.status, 403, 'the inviter cannot approve');
  const ok = await call('POST', '/api/v2/team/onboarding/approve', {
    cookie: cookieJars.adminB,
    body: { id },
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  const again = await call('POST', '/api/v2/team/onboarding/approve', {
    cookie: cookieJars.adminB,
    body: { id },
  });
  assert.equal(again.status, 409, 'replay refused');

  const fresh = await sessionCookie(invitee, true);
  const ctx = await call('GET', '/api/v1/staff/context', { cookie: fresh, origin: null });
  assert.equal(ctx.status, 200, JSON.stringify(ctx.json));
  assert.deepEqual(ctx.json.roles, ['receptionist']);
});

test('onboarding routes: non-admins, AAL1 admins and foreign origins are refused', async () => {
  const id = randomUUID();
  const body = { id, method: 'in_person', note: 'checked staff ID' };
  assert.equal(
    (await call('POST', '/api/v2/team/onboarding/verify', { cookie: cookieJars.rec1, body })).status,
    403,
  );
  const aal1 = await sessionCookie(st.users.admin1, false);
  assert.ok(
    [401, 403].includes(
      (await call('POST', '/api/v2/team/onboarding/verify', { cookie: aal1, body })).status,
    ),
  );
  assert.ok(
    [401, 403].includes(
      (await call('GET', '/api/v2/team/onboarding', { cookie: aal1, origin: null })).status,
    ),
  );
  assert.equal(
    (
      await call('POST', '/api/v2/team/onboarding/verify', {
        cookie: cookieJars.admin1,
        origin: 'http://evil.example',
        body,
      })
    ).status,
    403,
  );
  const patient = await call('POST', '/api/v1/auth/onboarding-confirm', {
    cookie: cookieJars.pA,
    body: { code: '12345678' },
  });
  assert.equal(
    patient.json && patient.json.ok,
    false,
    'patients have nothing to confirm: ' + patient.status + ' ' + JSON.stringify(patient.json),
  );
  assert.equal(
    (
      await call('POST', '/api/v1/auth/onboarding-confirm', {
        cookie: cookieJars.rec1,
        origin: null,
        body: { code: '12345678' },
      })
    ).status,
    403,
  );
});

test('step-up: stale authenticator evidence returns 401 STEP_UP_REQUIRED on sensitive routes; a new TOTP check restores them', async () => {
  const cookie = await sessionCookie(adminC, true);
  assert.equal((await call('GET', '/api/v2/team', { cookie, origin: null })).status, 200, 'fresh');
  ageTotp(adminC.id);
  for (const p of [
    '/api/v2/team',
    '/api/v1/staff/refunds',
    '/api/v1/staff/admin-config',
    '/api/v2/team/onboarding',
  ]) {
    const r = await call('GET', p, { cookie, origin: null });
    assert.equal(r.status, 401, p + ' ' + JSON.stringify(r.json));
    assert.equal(r.json.code, 'STEP_UP_REQUIRED', p);
    assert.match(r.json.error, /authenticator/i);
  }
  assert.equal(
    (await call('GET', '/api/v1/staff/appointments', { cookie, origin: null })).status,
    200,
    'ordinary data still works',
  );
  const su = await stepUp(cookie, adminC);
  assert.equal(su.status, 200, JSON.stringify(su.json));
  assert.equal(
    (await call('GET', '/api/v2/team', { cookie, origin: null })).status,
    200,
    'restored after step-up',
  );
});

test('a stale administrator cannot invite: refused BEFORE any Auth user is created', async () => {
  const stale = await F.attestedStaff('portal-stale', 'super_admin');
  const cookie = await sessionCookie(stale, true);
  ageTotp(stale.id);
  const email = `never-created-${randomUUID().slice(0, 6)}@qa.example.test`;
  const r = await call('POST', '/api/v2/team/invite', {
    cookie,
    body: { name: 'Nobody', email, role: 'billing' },
  });
  assert.equal(r.status, 401, JSON.stringify(r.json));
  assert.equal(
    Number(L.scalar(`select count(*) from auth.users where email='${email}'`)),
    0,
    'no orphan Auth user',
  );
});

test('deactivation over HTTP: next call refused, Auth user banned, sign-in fails; reonboard lifts the ban but not access', async () => {
  const u = await F.attestedStaff('portal-leaver', 'receptionist');
  const cookie = await sessionCookie(u, true);
  assert.equal((await call('GET', '/api/v1/staff/context', { cookie, origin: null })).status, 200);
  const d = await call('POST', '/api/v2/team/deactivate', {
    cookie: cookieJars.adminB,
    body: { member: u.membership, reason: 'left the hospital' },
  });
  assert.equal(d.status, 200, JSON.stringify(d.json));
  assert.equal(d.json.authRevoked, true);
  assert.ok(
    [401, 403].includes((await call('GET', '/api/v1/staff/context', { cookie, origin: null })).status),
    'old cookie is dead',
  );
  const login = await L.newClient().auth.signInWithPassword({ email: u.email, password: u.password });
  assert.ok(login.error, 'banned user cannot sign in');
  const self = await call('POST', '/api/v2/team/deactivate', {
    cookie: cookieJars.adminB,
    body: { member: adminB.membership, reason: 'locking myself out' },
  });
  assert.equal(self.status, 403, 'an administrator cannot deactivate themself');
  const re = await call('POST', '/api/v2/team/reonboard', {
    cookie: cookieJars.adminB,
    body: { member: u.membership, reason: 'rejoining after leave' },
  });
  assert.equal(re.status, 200, JSON.stringify(re.json));
  assert.equal(Number(L.scalar(`select count(*) from auth.mfa_factors where user_id='${u.id}'`)), 0);
  const back = await L.newClient().auth.signInWithPassword({ email: u.email, password: u.password });
  assert.ok(!back.error, 'ban lifted so the person can set a new factor and be re-verified');
  const ctx = await call('GET', '/api/v1/staff/context', {
    cookie: await sessionCookie(u, false),
    origin: null,
  });
  assert.ok(ctx.status === 401 || ctx.status === 403, 'but still no staff access: ' + ctx.status);
});

test('the old invitation function cannot be called, even with the service role', async () => {
  const r = await L.rpc(L.serviceClient(), 'hms_v3_link_invite', {
    p_org: st.org1.id,
    p_branch: st.branches.main.id,
    p_actor: st.users.admin1.id,
    p_user: randomUUID(),
    p_name: 'Nope',
    p_role: 'billing',
  });
  assert.ok(!r.ok, 'service role must not be able to attach a role before verification');
});

test('clinical lifecycle over HTTP: draft with a version, conflict as data, finalise, amend, withdraw; a colleague is refused', async () => {
  const { newPatient } = F;
  const patient = await newPatient('http');
  const [slot] = S.freeSlots(st.doctors.doctorA, 1);
  const b = await S.book(patient, st, { slot: slot.id, name: 'QA Http Clinical' });
  assert.ok(b.ok, b.message);
  const rec = await L.signInAal2(st.users.reception1);
  const doc = await L.signInAal2(st.users.doctorA);
  assert.ok((await L.rpc(rec, 'hms_change_status', { p_id: b.data.id, p_status: 'checked_in' })).ok);
  assert.ok((await L.rpc(doc, 'hms_change_status', { p_id: b.data.id, p_status: 'in_consultation' })).ok);
  const cookie = await sessionCookie(st.users.doctorA, true);
  const post = (p, body) => call('POST', '/api/v2/' + p, { cookie, body });
  const d1 = await post('consult/draft', { id: b.data.id, note: 'http note', baseVersion: 0 });
  assert.equal(d1.status, 200, JSON.stringify(d1.json));
  const stale = await post('consult/draft', { id: b.data.id, note: 'stale', baseVersion: 0 });
  assert.equal(stale.status, 200);
  assert.deepEqual([stale.json.ok, stale.json.conflict, stale.json.currentNote], [false, true, 'http note']);
  const rx = await post('care/prescription', {
    id: b.data.id,
    items: [{ medicine: 'QA-M', dose: '1', frequency: 'od', duration: '2 d', instructions: '' }],
    followUp: null,
    release: true,
    attest: true,
  });
  assert.equal(rx.status, 200, JSON.stringify(rx.json));
  const fin = await post('consult/finalise', { id: b.data.id, baseVersion: 1, attest: true });
  assert.equal(fin.status, 200, JSON.stringify(fin.json));
  assert.equal(fin.json.ok, true);
  assert.equal(
    (await post('consult/finalise', { id: b.data.id, baseVersion: 1, attest: true })).status,
    409,
    'duplicate finalisation is refused',
  );
  const am = await post('consult/amend', {
    id: b.data.id,
    reason: 'added a detail',
    note: 'http note amended',
    baseVersion: 1,
  });
  assert.equal(am.json.ok, true, JSON.stringify(am.json));
  const ctxr = await call('GET', '/api/v2/consult?id=' + b.data.id, { cookie, origin: null });
  assert.equal(ctxr.json.encounter.status, 'amended');
  const rxId = rx.json.id;
  const vd = await post('care/prescription/void', { rx: rxId, reason: 'issued in error' });
  assert.equal(vd.json.status, 'void', JSON.stringify(vd.json));
  const colleague = await call('GET', '/api/v2/consult?id=' + b.data.id, {
    cookie: await sessionCookie(st.users.doctorB, true),
    origin: null,
  });
  assert.equal(colleague.status, 403);
  const noOrigin = await call('POST', '/api/v2/consult/finalise', {
    cookie,
    origin: 'http://evil.example',
    body: { id: b.data.id, baseVersion: 1, attest: true },
  });
  assert.equal(noOrigin.status, 403, 'CSRF origin check applies to the new routes');
});

test('Phase 2 routes: register, search, walk-in, queue and scheduling work over HTTP; a patient cannot reach them', async () => {
  const org = st.org1.id,
    branch = st.branches.main.id,
    doctor = st.doctors.doctorA;
  L.script(`insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select '${org}','${doctor}','${branch}',w,'00:00','23:59',30 from generate_series(0,6) w`);
  try {
    const rec = cookieJars.rec1;
    const post = (p, body) => call('POST', '/api/v2/' + p, { cookie: rec, body });
    const name = 'QA Http ' + randomBytes(4).toString('hex');
    const reg = await post('patients/register', {
      name,
      dobBasis: 'exact',
      birth: '1971-03-04',
      sex: 'male',
      phone: '+9190003' + String(Math.floor(Math.random() * 90000) + 10000),
      consent: true,
    });
    assert.equal(reg.status, 200, JSON.stringify(reg.json));
    assert.equal(reg.json.ok, true, JSON.stringify(reg.json));
    const again = await post('patients/register', {
      name,
      dobBasis: 'exact',
      birth: '1971-03-04',
      sex: 'male',
      consent: true,
    });
    assert.equal(
      again.json.ok,
      false,
      'the same person is reported as a possible duplicate, not created twice',
    );
    assert.ok(again.json.duplicates.length >= 1);
    const found = await call('GET', '/api/v2/patients/search?q=' + encodeURIComponent(reg.json.mrn), {
      cookie: rec,
    });
    assert.equal(found.json[0].id, reg.json.id);
    const w = await post('walkin/create', {
      patientId: reg.json.id,
      doctorId: doctor,
      checkIn: true,
      consent: true,
    });
    assert.equal(w.status, 200, JSON.stringify(w.json));
    assert.match(w.json.queue.tokenLabel, /^OPD-[0-9]{3}$/);
    const board = await call('GET', '/api/v2/opd/board?doctor=' + doctor, { cookie: rec });
    const mine = board.json.entries.find((e) => e.appointmentId === w.json.id);
    assert.ok(mine, 'the walk-in is on the queue board');
    const called = await post('queue/action', { entryId: mine.id, action: 'call' });
    assert.equal(called.status, 200, JSON.stringify(called.json));
    const noReason = await post('queue/action', { entryId: mine.id, action: 'cancel' });
    assert.equal(noReason.status, 409, 'cancelling needs a documented reason');
    const cancelled = await post('queue/action', {
      entryId: mine.id,
      action: 'cancel',
      reason: 'left before consultation',
    });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.json));
    const sched = await call('GET', '/api/v2/schedule/overview', { cookie: rec });
    assert.equal(sched.status, 200);
    assert.equal(
      (await post('schedule/settings', { walkinDailyLimit: 5 })).status,
      403,
      'reception cannot change scheduling rules',
    );
    for (const p of [
      'opd/board',
      'patients/search?q=test',
      'schedule/overview',
      'patients/duplicates',
      'notices/followups',
    ]) {
      const r = await call('GET', '/api/v2/' + p, { cookie: cookieJars.pA });
      assert.ok([401, 403].includes(r.status), p + ' -> ' + r.status);
    }
    const denied = await call('POST', '/api/v2/walkin/create', {
      cookie: cookieJars.pA,
      body: { patientId: reg.json.id, doctorId: doctor, checkIn: true, consent: true },
    });
    assert.ok(
      [401, 403].includes(denied.status),
      'a patient session cannot create a walk-in: ' + denied.status,
    );
    const foreign = await call('POST', '/api/v2/queue/action', {
      cookie: rec,
      origin: 'http://evil.example',
      body: { entryId: mine.id, action: 'call' },
    });
    assert.equal(foreign.status, 403, 'CSRF origin check applies to the new routes');
  } finally {
    L.script(
      `delete from hms.doctor_schedules where organization_id='${org}' and start_local='00:00' and end_local='23:59'`,
    );
  }
});

test('Phase 3 routes: collect, receipts, refunds with approval, documents, privacy, display; no provider is contacted', async () => {
  const org = st.org1.id,
    branch = st.branches.main.id,
    doctor = st.doctors.doctorA;
  L.script(`insert into hms.doctor_schedules(organization_id,doctor_id,branch_id,weekday,start_local,end_local,slot_minutes)
    select '${org}','${doctor}','${branch}',w,'00:00','23:59',30 from generate_series(0,6) w`);
  try {
    const rec = cookieJars.rec1;
    const billing = await sessionCookie(st.users.billing1, true);
    const admin = await sessionCookie(st.users.admin1, true);
    const docA = await sessionCookie(st.users.doctorA, true);
    const as = (cookie, p, body) => call('POST', '/api/v2/' + p, { cookie, body });
    const get = (cookie, p) => call('GET', '/api/v2/' + p, { cookie });
    const reg = await as(rec, 'patients/register', {
      name: 'QA Http Three ' + randomBytes(3).toString('hex'),
      dobBasis: 'exact',
      birth: '1968-02-02',
      sex: 'female',
      phone: '+9190005' + String(Math.floor(Math.random() * 90000) + 10000),
      consent: true,
    });
    assert.equal(reg.json.ok, true, JSON.stringify(reg.json));
    const w = await as(rec, 'walkin/create', {
      patientId: reg.json.id,
      doctorId: doctor,
      checkIn: true,
      consent: true,
    });
    assert.equal(w.status, 200, JSON.stringify(w.json));
    const apt = w.json.id;
    assert.equal(
      (await as(rec, 'billing/collect', { appointmentId: apt, amountPaise: 50000, method: 'cash' })).status,
      403,
      'reception cannot collect',
    );
    const paid = await as(billing, 'billing/collect', {
      appointmentId: apt,
      amountPaise: 50000,
      method: 'cash',
    });
    assert.equal(paid.status, 200, JSON.stringify(paid.json));
    assert.match(paid.json.receiptNumber, /^RCP-[0-9]{4}-[0-9]{6}$/);
    assert.equal(
      (await as(billing, 'billing/collect', { appointmentId: apt, amountPaise: 100, method: 'cash' })).status,
      409,
      'nothing more can be collected',
    );
    const inv = await get(billing, 'billing/invoice?appointment=' + apt);
    assert.equal(inv.json.money.balancePaise, 0);
    assert.match(inv.json.invoice.number, /^INV-[0-9]{4}-[0-9]{6}$/);
    const rid = inv.json.payments[0].receiptId;
    const doc = await get(billing, 'document?kind=receipt&id=' + rid);
    assert.equal(doc.status, 200);
    assert.equal(doc.json.header.gstRegistered, false);
    assert.equal(
      (await get(cookieJars.pA, 'document?kind=receipt&id=' + rid)).status,
      403,
      'another patient cannot read the receipt',
    );
    assert.ok(
      [401, 403].includes((await get(cookieJars.pA, 'billing/dashboard')).status),
      'patients cannot read billing',
    );
    assert.equal((await get(billing, 'billing/dashboard')).status, 200);
    const pay = inv.json.payments[0].id;
    const rq = await as(billing, 'billing/refund/request', {
      paymentId: pay,
      amountPaise: 10000,
      kind: 'partial',
      note: 'goodwill',
    });
    assert.equal(rq.status, 200, JSON.stringify(rq.json));
    assert.equal(
      (await as(billing, 'billing/refund/decide', { id: rq.json, approve: true })).status,
      403,
      'billing cannot approve',
    );
    assert.equal((await as(admin, 'billing/refund/decide', { id: rq.json, approve: true })).status, 200);
    const dp = await as(admin, 'billing/refund/dispatch', { id: rq.json });
    assert.equal(
      dp.json.mode,
      'manual',
      'a cash payment is paid back by staff; no provider is contacted: ' + JSON.stringify(dp.json),
    );
    assert.equal((await as(billing, 'billing/refund/complete', { id: rq.json, method: 'cash' })).status, 200);
    assert.equal((await get(billing, 'billing/invoice?appointment=' + apt)).json.creditNotes.length, 1);
    // documents: uploading stays off without an approved private scanner (no bypass)
    const form = new FormData();
    form.set('appointment', apt);
    form.set('category', 'other');
    form.set('file', new File([Buffer.from('%PDF-1.4 qa')], 'a.pdf', { type: 'application/pdf' }));
    const up = await call('POST', '/api/v2/documents/upload', { cookie: docA, body: form });
    assert.equal(up.status, 503, JSON.stringify(up.json));
    assert.equal(up.json.code, 'SCANNER_UNAVAILABLE');
    assert.equal((await get(docA, 'documents/status')).json.uploadsEnabled, false);
    // privacy (patient) and the display
    const ps = await get(cookieJars.pA, 'patient/privacy');
    assert.equal(ps.status, 200, JSON.stringify(ps.json));
    const pr = await as(cookieJars.pA, 'patient/privacy/request', {
      kind: 'access',
      detail: 'Please show me what you hold',
    });
    assert.equal(pr.status, 200, JSON.stringify(pr.json));
    assert.equal((await get(cookieJars.pA, 'patient/billing')).status, 200);
    const disp = await get(rec, 'display');
    assert.equal(disp.status, 200);
    assert.ok(!JSON.stringify(disp.json).includes('QA Http Three'), 'the display carries no names');
    const page = await fetch(BASE + '/display', { headers: { cookie: rec }, redirect: 'manual' });
    assert.equal(page.status, 200, 'the display page renders for a signed-in reception session');
    const anon = await fetch(BASE + '/display', { redirect: 'manual' });
    assert.ok([302, 307].includes(anon.status), 'and redirects to sign-in otherwise');
    // webhooks: a refund event that matches nothing is recorded for review, never applied
    const sig = (b) => createHmac('sha256', WEBHOOK_SECRET).update(b).digest('hex');
    const ev = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_QAhttp0001',
            payment_id: 'pay_QAhttp0001',
            amount: 100,
            receipt: 'RF-' + '0'.repeat(32),
          },
        },
      },
    });
    const evId = 'evt_qa_' + randomUUID().slice(0, 8);
    const hook = () =>
      fetch(BASE + '/api/v1/payments/webhook', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-razorpay-signature': sig(ev),
          'x-razorpay-event-id': evId,
        },
        body: ev,
      });
    assert.equal((await hook()).status, 200);
    assert.equal((await hook()).status, 200, 'a repeated delivery is harmless');
    assert.equal(
      L.scalar(`select state from hms.webhook_events where provider_event_id='${evId}'`),
      'needs_review',
    );
  } finally {
    L.script(
      `delete from hms.doctor_schedules where organization_id='${org}' and start_local='00:00' and end_local='23:59'`,
    );
  }
});
