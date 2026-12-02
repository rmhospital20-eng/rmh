const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { refundTimingText } = require('../apps/portal/lib/refund-presentation.ts');
const { notificationOutcome } = require('../apps/portal/lib/notification-outcome.ts');
const fs = require('node:fs'),
  path = require('node:path'),
  { createRequire } = require('node:module'),
  ts = require('typescript');
test('Refund estimates require approved policy basis; legacy defaults and malformed ranges stay unknown', () => {
  const approved = {
    approved: true,
    estimate: true,
    basis: 'published_policy',
    workingDays: true,
    startsFrom: 'refund_initiation',
    etaMinDays: 2,
    etaMaxDays: 4,
  };
  assert.match(
    refundTimingText(approved, 'requested', 'en'),
    /2–4 working days after the refund is initiated/,
  );
  assert.match(refundTimingText(approved, 'processing', 'hi'), /2–4 कार्यदिवस/);
  for (const info of [
    null,
    {},
    { etaMinDays: 3, etaMaxDays: 5, estimate: true },
    { ...approved, approved: false },
    { ...approved, etaMinDays: -1 },
    { ...approved, etaMaxDays: 1 },
    { ...approved, etaMaxDays: 100 },
    { ...approved, etaMinDays: '2' },
  ])
    assert.match(refundTimingText(info, 'requested', 'en'), /not available yet/);
  assert.doesNotMatch(
    refundTimingText(approved, 'processed', 'en'),
    /2–4|has been credited|bank credit completed/,
  );
  assert.match(refundTimingText(approved, 'processed', 'en'), /provider reports/);
  assert.match(refundTimingText(approved, 'failed', 'en'), /needs attention/);
  const manual = refundTimingText(approved, 'processed', 'en', 'hospital');
  assert.match(manual, /Contact billing/);
  assert.doesNotMatch(manual, /provider|working days|bank credit/);
});
test('Provider acceptance requires an actual message identifier, including WhatsApp IDs', () => {
  for (const payload of [
    { id: 'resend-uuid' },
    { sid: 'SM0123456789' },
    { messages: [{ id: 'wamid.HBgM01234+/==' }] },
  ])
    assert.equal(notificationOutcome(200, payload).state, 'sent');
  for (const payload of [
    {},
    null,
    { id: '' },
    { id: 123 },
    { messages: [] },
    { id: '<script>unsafe</script>' },
  ])
    assert.deepEqual(notificationOutcome(202, payload), {
      state: 'dead_letter',
      provider: 'delivery_unknown',
    });
  for (const status of [429, 500, 502, 503, 504])
    assert.equal(notificationOutcome(status, {}).state, 'retry');
  for (const status of [400, 401, 403, 404])
    assert.equal(notificationOutcome(status, {}).state, 'dead_letter');
});

test('Offline notification adapter blocks missing hospital templates and preserves configured Hindi text', async () => {
  const names = [
      'HMS_NOTIFY_EMAIL',
      'RESEND_API_KEY',
      'HMS_FROM_EMAIL',
      'HMS_NOTIFY_SMS',
      'HMS_NOTIFY_WHATSAPP',
    ],
    previous = Object.fromEntries(names.map((name) => [name, process.env[name]])),
    originalFetch = global.fetch;
  let template = null,
    sends = 0,
    outcome;
  const body = 'पोर्टल में नया अपडेट उपलब्ध है।';
  Object.assign(process.env, {
    HMS_NOTIFY_EMAIL: 'true',
    RESEND_API_KEY: 'offline-fixture-only',
    HMS_FROM_EMAIL: 'fixture@example.test',
    HMS_NOTIFY_SMS: 'false',
    HMS_NOTIFY_WHATSAPP: 'false',
  });
  const file = path.resolve(__dirname, '../apps/portal/lib/server/notifications.ts'),
    mod = { exports: {} },
    portalRequire = createRequire(path.resolve(__dirname, '../apps/portal/package.json')),
    code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  try {
    global.fetch = async (url, options) => {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.equal(JSON.parse(options.body).text, body);
      sends++;
      return new Response(JSON.stringify({ id: 'offline-fixture-message' }), { status: 200 });
    };
    const supabase = {
      env: (name) => process.env[name],
      scope: () => ({}),
      serviceClient: () => ({}),
      rpc: async (_client, name, args) => {
        if (name === 'hms_v3_maintenance') return 0;
        if (name === 'hms_v3_claim_notifications')
          return [
            {
              id: 'synthetic-job',
              lease: 'synthetic-lease',
              channel: 'email',
              template: 'refund_processed',
              recipient: 'fixture@example.test',
            },
          ];
        if (name === 'hms_v6_job_text') return template;
        if (name === 'hms_v3_finish_notification') {
          outcome = args;
          return;
        }
        throw Error('Unexpected offline RPC');
      },
    };
    new Function('module', 'exports', 'require', code)(mod, mod.exports, (name) =>
      name === 'server-only'
        ? {}
        : name === './supabase'
          ? supabase
          : name === './razorpay'
            ? {}
            : name === '../notification-outcome'
              ? { notificationOutcome }
              : portalRequire(name),
    );
    assert.equal((await mod.exports.runMaintenance()).accepted, 0);
    assert.equal(sends, 0);
    assert.equal(outcome.p_state, 'dead_letter');
    assert.equal(outcome.p_provider, 'template_configuration_required');
    template = { subject: 'Synthetic configured template', body, language: 'hi' };
    assert.equal((await mod.exports.runMaintenance()).accepted, 1);
    assert.equal(sends, 1);
    assert.equal(outcome.p_state, 'sent');
    assert.equal(outcome.p_provider, 'offline-fixture-message');
  } finally {
    global.fetch = originalFetch;
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
