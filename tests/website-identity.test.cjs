const { test } = require('node:test');
const assert = require('node:assert/strict');

const policy = import('../apps/website/lib/content-mode.ts');
const projection = import('../apps/website/lib/published-catalog.ts');
test('formatted all-zero contact placeholders remain excluded', async () => {
  const { publishablePhone } = await policy;
  for (const value of [undefined, '', '+91 00000 00000', '+910000000000', '0000000000'])
    assert.equal(publishablePhone(value), false);
  assert.equal(publishablePhone('+91 78705 96004'), true);
});
const local = {
  NODE_ENV: 'development',
  HMS_PUBLIC_SHOWCASE: 'true',
  NEXT_PUBLIC_WEBSITE_URL: 'http://127.0.0.1:3610',
  NEXT_PUBLIC_PORTAL_URL: 'http://localhost:3611',
};
test('showcase requires an explicitly enabled isolated loopback development environment', async () => {
  const { resolveContentMode } = await policy;
  assert.equal(resolveContentMode(local), 'development');
  for (const change of [
    { HMS_PUBLIC_SHOWCASE: 'false' },
    { HMS_PUBLIC_SHOWCASE: undefined },
    { NEXT_PUBLIC_WEBSITE_URL: undefined },
    { NEXT_PUBLIC_WEBSITE_URL: 'https://hospital.example' },
    { NEXT_PUBLIC_PORTAL_URL: 'https://portal.example' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://hosted.supabase.co' },
    { VERCEL: '1' },
    { VERCEL_ENV: 'preview' },
    { CI: 'true' },
    { NODE_ENV: undefined },
  ]) {
    assert.equal(resolveContentMode({ ...local, ...change }), 'published', JSON.stringify(change));
  }
});
test('no production build, hosted preview or ambiguous deployment can activate drafts', async () => {
  const { resolveContentMode } = await policy;
  for (const NODE_ENV of ['production', 'test', '', undefined]) {
    for (const flags of [
      {},
      { HMS_DEMO_MODE: 'true', HMS_LOCAL_PREVIEW: 'phase3b' },
      { VERCEL_ENV: 'production' },
      { VERCEL_ENV: 'preview' },
    ]) {
      assert.equal(resolveContentMode({ ...local, ...flags, NODE_ENV }), 'published');
    }
  }
});
test('published projection retains multiple real operational IDs and excludes draft identities', async () => {
  const { publishedCatalog } = await projection;
  const doctor = (id, slug, preview = false) => ({
    id,
    slug,
    preview,
    name: 'Synthetic contract fixture',
    specialty: 'Approved test scope',
    feePaise: 90000,
  });
  const a = doctor('11111111-1111-4111-8111-111111111111', 'established-slug');
  const b = doctor('22222222-2222-4222-8222-222222222222', 'another-slug');
  assert.equal(publishedCatalog(null), null);
  assert.equal(publishedCatalog({}), null);
  const c = publishedCatalog({
    branchId: 'test',
    bookingEnabled: true,
    onlineEnabled: false,
    doctors: [a, b, doctor('', 'dr-ambedkar-ranjan', true), doctor('local-id', 'fixture')],
  });
  assert.deepEqual(
    c.doctors.map((d) => d.id),
    [a.id, b.id],
  );
  assert.ok(c.doctors.every((d) => d.bookingAvailable && d.feePaise === 90000));
  assert.equal(publishedCatalog({ ...c, bookingEnabled: false }).doctors[0].bookingAvailable, false);
});
