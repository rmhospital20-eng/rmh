const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');

// Run with `--conditions=react-server` so `server-only` resolves to its empty server build (see the test:notice script).
const { privacyNoticeVersion } = require('../apps/portal/lib/server/notice.ts');

const saved = process.env.HMS_ORGANIZATION_SLUG;
beforeEach(() => {
  process.env.HMS_ORGANIZATION_SLUG = 'unit-test-hospital';
});
after(() => {
  if (saved === undefined) delete process.env.HMS_ORGANIZATION_SLUG;
  else process.env.HMS_ORGANIZATION_SLUG = saved;
});

/** A stand-in session client that answers every rpc with the given rows and remembers what was asked. */
const client = (data) => {
  const calls = [];
  return {
    calls,
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data, error: null };
    },
  };
};

test('uses the version of the published privacy policy, whatever order the policies come in', async () => {
  const c = client([
    { kind: 'refund', version: 'refund-9' },
    { kind: 'privacy', version: 'privacy-2026-12' },
    { kind: 'terms', version: 'terms-3' },
  ]);
  assert.equal(await privacyNoticeVersion(c), 'privacy-2026-12');
});

test('asks the database for this hospital only', async () => {
  const c = client([{ kind: 'privacy', version: 'v1' }]);
  await privacyNoticeVersion(c);
  assert.deepEqual(c.calls, [{ name: 'hms_public_policies', args: { p_slug: 'unit-test-hospital' } }]);
});

test('says a privacy policy is required when none is published', async () => {
  for (const data of [[], null, [{ kind: 'terms', version: 'terms-3' }]])
    await assert.rejects(privacyNoticeVersion(client(data)), { message: 'PRIVACY_POLICY_REQUIRED' });
});

test('does not accept a privacy policy that has no version', async () => {
  await assert.rejects(privacyNoticeVersion(client([{ kind: 'privacy', version: '' }])), {
    message: 'PRIVACY_POLICY_REQUIRED',
  });
});
