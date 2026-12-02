const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  projectPublishedMedia,
  approvedImage,
  validVideoId,
  videoEmbedUrl,
  filterMedia,
  shareUrl,
  orderMedia,
} = require('../apps/website/lib/media-contract.ts');
const txt = (en, hi = 'समीक्षा') => ({ en, hi });
const approval = { productionApproved: true, permissionStatus: 'VERIFIED', privacyStatus: 'VERIFIED' };
const doctor = { id: '4f7a9120-4f62-4ae4-b73e-fc76f92d12dd', slug: 'established-doctor' };
const image = {
  ...approval,
  src: '/media/approved/review/image.webp',
  width: 800,
  height: 450,
  alt: txt('Neutral test artwork'),
};
function entry(overrides = {}) {
  return {
    kind: 'landing',
    category: 'media-community',
    slug: 'approved-test-story',
    title: 'Approved source',
    titleHi: 'स्वीकृत स्रोत',
    summary: 'Health camp',
    summaryHi: 'स्वास्थ्य शिविर',
    body: JSON.stringify({
      mediaVersion: 1,
      ...approval,
      verificationStatus: 'VERIFIED',
      editorial: txt('Public historical editorial'),
      publisher: txt('Test publisher'),
      categories: ['Newspaper'],
      associatedDoctorId: doctor.id,
      dates: [{ date: '2023-03-26', type: 'coverage', provenance: txt('Printed newspaper date') }],
      image,
      clips: [
        { title: txt('Clipping'), image, attribution: txt('Publisher'), quality: txt('Native resolution') },
      ],
      videos: [
        {
          ...approval,
          id: 'J6gssk8mtfc',
          availability: 'VERIFIED',
          embeddingPermission: 'VERIFIED',
          title: txt('Interview'),
          publisher: txt('Publisher'),
        },
      ],
      sources: [{ ...approval, url: 'https://publisher.example/report', title: txt('Original report') }],
      timeline: [
        {
          date: '2023-03-26',
          type: 'coverage',
          provenance: txt('Printed date'),
          description: txt('Coverage'),
          productionApproved: true,
        },
      ],
      ...overrides,
    }),
  };
}
test('story publication and provisional/verification gates fail closed', () => {
  assert.ok(projectPublishedMedia(entry(), [doctor]));
  for (const override of [
    { productionApproved: false },
    { permissionStatus: 'PENDING_VERIFICATION' },
    { privacyStatus: 'PENDING_VERIFICATION' },
    { verificationStatus: 'OWNER_PROVIDED' },
    { provisional: true },
    { mediaVersion: 2 },
  ])
    assert.equal(projectPublishedMedia(entry(override), [doctor]), null);
  assert.equal(projectPublishedMedia({ ...entry(), body: '<iframe src="https://evil.example">' }), null);
  assert.equal(projectPublishedMedia({ ...entry(), kind: 'article' }), null);
  assert.equal(projectPublishedMedia({ ...entry(), titleHi: '' }), null);
});
test('each asset is independently approved; private paths, original scans and pending videos are omitted', () => {
  const result = projectPublishedMedia(
    entry({
      image: { ...image, productionApproved: false },
      social: { ...image, src: '/docs/website-content/evidence/private.jpg' },
      clips: [{ image: { ...image, privacyStatus: 'PENDING_VERIFICATION' } }],
      videos: [
        {
          ...approval,
          id: 'J6gssk8mtfc',
          availability: 'VERIFIED',
          embeddingPermission: 'PENDING_VERIFICATION',
        },
      ],
      sources: [{ ...approval, url: 'javascript:alert(1)', title: txt('bad') }],
      timeline: [
        {
          date: '2023-03-26',
          type: 'coverage',
          provenance: txt('Date'),
          description: txt('Unapproved timeline'),
          productionApproved: false,
        },
      ],
      privatePath: 'SECRET_HASH_SOURCE',
      ownerConversation: 'SECRET_OWNER',
    }),
  );
  assert.equal(result.image, undefined);
  assert.equal(result.social, undefined);
  assert.deepEqual(result.clips, []);
  assert.deepEqual(result.videos, []);
  assert.deepEqual(result.sources, []);
  assert.deepEqual(result.timeline, []);
  assert.ok(!JSON.stringify(result).includes('SECRET'));
  for (const src of [
    '/api/development-media/a',
    '/media/approved/../../private.jpg',
    'https://evil.example/a.jpg',
    '/media/approved/a.svg',
    '/media/approved/a.jpg?x=1',
  ])
    assert.equal(approvedImage({ ...image, src }), undefined);
});
test('doctor associations require an eligible operational ID; names and owner keys cannot map', () => {
  assert.equal(projectPublishedMedia(entry(), [doctor]).doctorSlug, doctor.slug);
  assert.equal(
    projectPublishedMedia(entry({ associatedDoctorId: 'dr-ambedkar-ranjan' }), [doctor]).doctorSlug,
    undefined,
  );
  assert.equal(projectPublishedMedia(entry(), [{ ...doctor, preview: true }]).doctorSlug, undefined);
  assert.equal(
    projectPublishedMedia(entry(), [{ ...doctor, id: 'another-real-record' }]).doctorSlug,
    undefined,
  );
});
test('YouTube embeds accept only 11-character IDs and a fixed nocookie origin', () => {
  for (const id of ['1f6AQOg5doI', 'kOm5uUPhwv4', 'J6gssk8mtfc']) {
    assert.ok(validVideoId(id));
    assert.equal(videoEmbedUrl(id), `https://www.youtube-nocookie.com/embed/${id}`);
  }
  for (const id of ['https://youtube.com/a', '../anything', 'abc', 'a"onload=x', 'J6gssk8mtfc?autoplay=1']) {
    assert.ok(!validVideoId(id));
    assert.equal(videoEmbedUrl(id), null);
  }
});
test('archive search is locale-aware; explicit order precedes known coverage dates', () => {
  const a = projectPublishedMedia(entry()),
    b = {
      ...a,
      slug: 'second-story',
      title: txt('Radio programme', 'रेडियो कार्यक्रम'),
      categories: ['Radio'],
      publisher: txt('Akashvani', 'आकाशवाणी'),
      order: 1,
    },
    c = { ...a, slug: 'third-story', order: 2 };
  assert.deepEqual(
    filterMedia([a, b], 'Radio', 'akashvani', 'en').map((s) => s.slug),
    [b.slug],
  );
  assert.deepEqual(
    filterMedia([a, b], 'All', 'आकाशवाणी', 'hi').map((s) => s.slug),
    [b.slug],
  );
  assert.equal(filterMedia([a, b], 'Newspaper', 'आकाशवाणी', 'hi').length, 0);
  assert.equal(filterMedia([a], 'All', 'no-such-story', 'en').length, 0);
  assert.deepEqual(
    orderMedia([a, c, b]).map((s) => s.slug),
    [b.slug, c.slug, a.slug],
  );
});
test('sharing uses a public canonical language URL and excludes drafts/loopback', () => {
  assert.equal(
    shareUrl('https://hospital.example', 'approved-test-story', 'hi', false),
    'https://hospital.example/hi/media-community/approved-test-story',
  );
  assert.equal(shareUrl('https://hospital.example', 'approved-test-story', 'en', true), null);
  for (const origin of ['http://127.0.0.1:3610', 'https://localhost', 'javascript:x'])
    assert.equal(shareUrl(origin, 'approved-test-story', 'en', false), null);
});
module.exports = { entry, txt, approval, image, doctor };
