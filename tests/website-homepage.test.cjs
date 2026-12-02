const { test } = require('node:test');
const assert = require('node:assert/strict');
const { patientActions } = require('../apps/website/lib/patient-actions.ts');
const doctor = {
  id: '4f7a9120-4f62-4ae4-b73e-fc76f92d12dd',
  slug: 'existing-doctor',
  bookingAvailable: true,
};
const catalog = { bookingEnabled: true, doctors: [doctor] };
test('homepage actions cannot enable review-profile booking or patient access', () => {
  assert.deepEqual(patientActions(catalog, { launchReady: true }, true), { access: false, book: false });
  assert.deepEqual(patientActions(catalog, { launchReady: true, preview: true }, false), {
    access: false,
    book: false,
  });
  assert.deepEqual(patientActions(catalog, {}, false), { access: false, book: false });
});
test('published booking requires launch gate, open catalog and eligible operational doctor', () => {
  assert.deepEqual(patientActions(catalog, { launchReady: true }, false), { access: true, book: true });
  for (const candidate of [
    null,
    { ...catalog, bookingEnabled: false },
    { ...catalog, doctors: [] },
    { ...catalog, doctors: [{ ...doctor, preview: true }] },
    { ...catalog, doctors: [{ ...doctor, id: '' }] },
    { ...catalog, doctors: [{ ...doctor, bookingAvailable: false }] },
  ])
    assert.equal(patientActions(candidate, { launchReady: true }, false).book, false);
});
test('existing appointments remain manageable when new bookings are closed', () => {
  assert.deepEqual(patientActions({ ...catalog, bookingEnabled: false }, { launchReady: true }, false), {
    access: true,
    book: false,
  });
});
