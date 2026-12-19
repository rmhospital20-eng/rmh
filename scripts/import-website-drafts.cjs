// Explicit repository-content import: validated DRAFTS only, into the CMS review workflow.
// - Dry run (default) validates and writes review/website-phase7/draft-import-plan.json. No database writes.
// - --apply-local registers the health-guide illustrations as pending assets and saves every document as a draft
//   through the real RPCs, as the synthetic content manager of the guarded disposable stack
//   (tests/db/guard.cjs refuses every other target).
// - --publish-local additionally runs asset review/release and content submit/approve/publish with three different
//   synthetic users, recorded as owner-approved. No doctor or premises photo is imported: none is authorised.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { blankWebsiteDocument, blankWebsiteMedia } = require('../packages/types/website.ts');
const { websiteIssues } = require('../packages/validation/website.ts');
const canonical = [
  'migraine-awareness-akashvani-2025',
  'free-health-checkup-camp-2023',
  'dr-ambedkar-ranjan-media-coverage-2022',
  'sasaram-prison-health-camp-coverage-2023',
];
const inventory = JSON.parse(fs.readFileSync('docs/website-content/media-inventory.json', 'utf8'));
const pair = (en, hi) => ({ en, hi });
const stories = canonical.map((slug, index) => {
  const source = inventory.stories.find((s) => s.slug === slug);
  assert.ok(source, 'Missing canonical dossier');
  const summary = pair(
    source.shortSummary.en.replaceAll('RAJNISH MEMORIAL HOSPITAL', 'Rajnish Memorial Hospital'),
    source.shortSummary.hi,
  );
  const m = {
    ...blankWebsiteMedia(),
    publisher: pair(
      source.sourceAttribution,
      slug.startsWith('migraine')
        ? 'प्रसार भारती — आकाशवाणी सासाराम'
        : slug.startsWith('sasaram')
          ? 'दैनिक भास्कर; दूसरी कतरन का प्रकाशक अज्ञात'
          : 'बिहार दर्शन न्यूज़',
    ),
    categories: slug.startsWith('migraine')
      ? ['Radio']
      : slug.startsWith('dr-')
        ? ['Newspaper', 'Video']
        : ['Newspaper', 'Health Camps', 'Community Healthcare'],
    provisional: slug.startsWith('sasaram'),
    dates: source.publicationDate
      ? [
          {
            date: source.publicationDate,
            type: 'coverage',
            provenance: pair(
              'Date printed on the supplied newspaper clipping.',
              'प्राप्त समाचारपत्र की कतरन पर छपी तारीख।',
            ),
          },
        ]
      : [
          {
            date: null,
            type: 'undated',
            provenance: pair(
              'The announcement image has no printed calendar date.',
              'घोषणा चित्र पर कैलेंडर की तारीख नहीं छपी है।',
            ),
          },
        ],
    videos: [source.video, ...(source.additionalVideos || [])].filter(Boolean).map((v) => ({
      id: v.id,
      title: pair(source.title.en, v.titleHi || source.title.hi),
      publisher: pair('Bihar Darshan News', 'बिहार दर्शन न्यूज़'),
    })),
    sources: (source.originalSourceUrls || [])
      .filter((u) => /^https:\/\/(youtu\.be|www\.youtube\.com)\//.test(u))
      .map((url) => ({ url, title: pair('Source video', 'स्रोत वीडियो') })),
    timeline: inventory.timeline
      .filter((t) => t.storyRef === slug)
      .map((t) => ({
        date: t.date,
        type: t.dateType,
        description: pair(t.description.en, t.description.hi),
        provenance:
          t.status === 'OWNER_PROVIDED'
            ? pair(
                'Owner-reported date; not independently verified.',
                'स्वामी द्वारा बताई गई तारीख; स्वतंत्र सत्यापन नहीं हुआ है।',
              )
            : pair(
                'Source-reported date; distinct from video upload or verified event completion.',
                'स्रोत में दी गई तारीख; वीडियो अपलोड या आयोजन पूरा होने की पुष्ट तारीख नहीं।',
              ),
      })),
  };
  if (slug.startsWith('migraine'))
    m.radio = {
      programme: pair('Ghoomta Microphone', 'घूमता माइक्रोफोन'),
      station: pair('Akashvani Sasaram', 'आकाशवाणी सासाराम'),
      topic: pair('Migraine awareness', 'माइग्रेन जागरूकता'),
      participants: pair('Dr. Ambedkar Ranjan and Chanda Devi', 'डॉ. अंबेडकर रंजन और चंदा देवी'),
      scheduledTime: pair(
        'Advertised for 9 PM; broadcast not independently confirmed.',
        'घोषित समय रात 9 बजे; प्रसारण की स्वतंत्र पुष्टि नहीं हुई है।',
      ),
    };
  const d = {
    ...blankWebsiteDocument('landing'),
    slug,
    title: source.title.en,
    titleHi: source.title.hi,
    summary: summary.en,
    summaryHi: summary.hi,
    body: summary.en,
    bodyHi: summary.hi,
    category: 'media-community',
    displayOrder: index,
    media: m,
  };
  assert.deepEqual(websiteIssues(d), [], slug);
  return d;
});
// Public-field-only pages from the bilingual preparation package. Reviewer notes, source codes, "proposed" and
// "pending verification" wording stay in the package; only the owner-confirmed identity sentences move across.
const bilingual = JSON.parse(fs.readFileSync('docs/website-content/bilingual-content.json', 'utf8')).pages;
const page = (slug, src, block, title, titleHi, order, extra = {}) => {
  const text = src.blocks[block];
  const d = {
    ...blankWebsiteDocument('page'),
    slug,
    title,
    titleHi,
    summary: text.en,
    summaryHi: text.hi,
    body: text.en,
    bodyHi: text.hi,
    seoTitle: src.seoTitle.en,
    seoTitleHi: src.seoTitle.hi,
    seoDescription: src.metaDescription.en,
    seoDescriptionHi: src.metaDescription.hi,
    displayOrder: order,
    ...extra,
  };
  assert.deepEqual(websiteIssues(d), [], slug);
  return d;
};
const pages = [
  page('home-hero', bilingual.home, 'introduction', bilingual.home.heading.en, bilingual.home.heading.hi, 0),
  {
    ...page(
      'about',
      bilingual.about,
      'introduction',
      bilingual.about.heading.en,
      bilingual.about.heading.hi,
      1,
    ),
    body: require('./data/website-content.cjs').aboutBody().en,
    bodyHi: require('./data/website-content.cjs').aboutBody().hi,
  },
];
// The biography is a draft for the verified doctor record only; it is skipped when no eligible doctor exists.
const doctorSlug = 'dr-ambedkar-ranjan';
const doctorDraft = (doctorId) =>
  page(
    'doctor-' + doctorSlug,
    bilingual.doctor,
    'shortBiography',
    bilingual.doctor.heading.en,
    bilingual.doctor.heading.hi,
    0,
    { doctorId },
  );
const extra = require('./data/website-content.cjs');
const facilities = extra.facilityDocuments();
const services = extra.serviceDocuments(null); // departmentId is resolved against the target database when applying
const health = extra.healthArticles();
const articles = health.map((h) => h.document);
const documents = [...pages, ...facilities, ...services, ...articles, ...stories];
for (const d of documents) assert.deepEqual(websiteIssues(d), [], d.slug);
assert.ok(
  !/SRC-|RM-PR-|sha256|assetRefs|productionApproved|requiresOwnerApproval|permissionStatus|Internal review note|[A-Z]:[\\/]/.test(
    JSON.stringify(documents),
  ),
);
const args = new Set(process.argv.slice(2));
const apply = args.has('--apply-local');
const publish = args.has('--publish-local');
const plan = {
  reviewedOn: '2026-12-19',
  mode: apply ? 'guarded-disposable-stack' : 'dry-run',
  documents,
  conditionalDocuments: ['principal-doctor', 'doctor-' + doctorSlug],
  images: health.map((h) => ({ slug: h.image.slug, alt: h.image.alt, altHi: h.image.altHi })),
  publicationRequested: publish,
};
fs.mkdirSync('review/website-phase7', { recursive: true });
fs.writeFileSync('review/website-phase7/draft-import-plan.json', JSON.stringify(plan, null, 2) + '\n');
if (!apply) {
  console.log(
    `DRY RUN: ${documents.length} validated public-field-only drafts and ${health.length} images (+ principal-doctor pointer and biography when the verified doctor exists). No database or storage writes.`,
  );
  process.exit(0);
}
(async () => {
  const { randomUUID } = require('node:crypto');
  const L = require('../tests/db/lib.cjs');
  L.stackEnv(); // runs the full disposable-stack guard; throws for anything else
  const fx = L.loadState();
  const org = fx.org1.id;
  const branch = fx.branches.main.id;
  // Three different people, as the governed workflow requires: author, reviewer, publisher.
  const editor = await L.signInAal2(fx.users.content1);
  const reviewer = await L.signInAal2(fx.users.doctorB);
  const publisher = await L.signInAal2(fx.users.admin1);
  const call = (client, name, extraArgs) =>
    L.rpc(client, name, { p_org: org, p_branch: branch, ...extraArgs });
  const dash = async () => {
    const r = await call(editor, 'hms_website_dashboard', {});
    if (!r.ok) throw new Error('dashboard: ' + r.message);
    return r.data;
  };
  const results = [];
  const note = (r) => results.push(r);
  const start = await dash();
  const doctor = start.doctors.find((d) => d.slug === doctorSlug);
  const department = start.departments.find((d) => /^general medicine$/i.test(d.name));

  // 1. Images: derive, store privately, register as pending assets (same steps as the portal upload route).
  const sharp = require('../apps/portal/node_modules/sharp');
  const { createHash } = require('node:crypto');
  const svc = L.serviceClient();
  const assetIds = {};
  for (const { image } of health) {
    let asset = (await dash()).assets.find((a) => a.name === image.name);
    if (!asset) {
      const out = await sharp(fs.readFileSync(image.file), { limitInputPixels: 32000000, failOn: 'warning' })
        .rotate()
        .webp({ quality: 92 })
        .toBuffer({ resolveWithObject: true });
      const id = randomUUID();
      const up = await svc.storage.from('hms-website-media').upload(`${org}/${id}.webp`, out.data, {
        contentType: 'image/webp',
        upsert: false,
        cacheControl: '0',
      });
      if (up.error) throw new Error('storage: ' + up.error.message);
      const reg = await L.rpc(svc, 'hms_website_asset_register', {
        p_org: org,
        p_branch: branch,
        p_actor: fx.users.content1.id,
        p_id: id,
        p_data: {
          name: image.name,
          category: 'Health library images',
          alt: image.alt,
          altHi: image.altHi,
          source: image.source,
          width: out.info.width,
          height: out.info.height,
          bytes: out.data.byteLength,
          digest: createHash('sha256').update(out.data).digest('hex'),
        },
      });
      if (!reg.ok) throw new Error('asset ' + image.slug + ': ' + reg.message);
      asset = { id };
      note({ slug: 'asset:' + image.slug, action: 'registered-pending' });
    }
    assetIds[image.slug] = asset.id;
  }

  // 2. Drafts.
  const queue = [...documents].map((d) => {
    if (d.kind === 'article') return { ...d, assetId: assetIds[d.slug] };
    if (d.slug === 'general-medicine' && department) return { ...d, departmentId: department.id };
    return d;
  });
  if (doctor) queue.push(extra.principalPointer(doctorSlug), doctorDraft(doctor.id));
  else
    note({
      slug: 'doctor-' + doctorSlug,
      action: 'skipped',
      reason: 'no eligible published, verified doctor with this slug in this branch',
    });
  for (const document of queue) {
    const existing = (await dash()).items.find(
      (i) => i.document.slug === document.slug && i.document.kind === document.kind,
    );
    if (existing) {
      const canon = (v) =>
        JSON.stringify(v, (_k, x) =>
          x && typeof x === 'object' && !Array.isArray(x)
            ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
            : x,
        );
      if (existing.status !== 'published' || canon(existing.document) === canon(document)) {
        note({ slug: document.slug, id: existing.id, action: 'skipped-existing', status: existing.status });
        continue;
      }
      // Published text changed in the repository: save it as a new revision (the live version stays until published).
      const revised = await call(editor, 'hms_website_content_save', {
        p_id: existing.id,
        p_version: existing.version,
        p_document: document,
      });
      note(
        revised.ok
          ? { slug: document.slug, id: existing.id, action: 'new-revision', status: 'draft' }
          : { slug: document.slug, action: 'failed', reason: revised.message },
      );
      continue;
    }
    const saved = await call(editor, 'hms_website_content_save', {
      p_id: null,
      p_version: 0,
      p_document: document,
    });
    note(
      saved.ok
        ? { slug: document.slug, id: saved.data.id, action: 'created-draft', status: 'draft' }
        : { slug: document.slug, action: 'failed', reason: saved.message },
    );
  }

  // 3. Optional: the real review/release/publish flow, with the owner as approver (recorded as such).
  if (publish) {
    const reference = 'Approved by the hospital owner in the local preview';
    for (const { image } of health) {
      for (let step = 0; step < 3; step++) {
        const a = (await dash()).assets.find((x) => x.id === assetIds[image.slug]);
        if (a.status === 'approved') break;
        const [who, action, p_review] =
          a.status === 'pending'
            ? [
                reviewer,
                'review',
                { reference, permissions: true, privacy: true, consent: true, institutional: true },
              ]
            : [publisher, 'release', {}];
        const r = await call(who, 'hms_website_asset_transition', {
          p_id: a.id,
          p_version: a.version,
          p_action: action,
          p_review,
        });
        if (!r.ok) {
          note({ slug: 'asset:' + image.slug, action: 'failed', reason: action + ': ' + r.message });
          break;
        }
      }
    }
    const review = {
      reference,
      editorial: true,
      translation: true,
      permissions: true,
      privacy: true,
      consent: true,
      institutional: true,
      availability: true,
      embedding: true,
      resolveProvisional: true,
    };
    for (const document of queue) {
      for (let step = 0; step < 3; step++) {
        const item = (await dash()).items.find(
          (i) => i.document.slug === document.slug && i.document.kind === document.kind,
        );
        if (!item || item.status === 'published') break;
        const [who, action, p_review] =
          item.status === 'draft'
            ? [editor, 'submit', {}]
            : item.status === 'medical_review'
              ? [reviewer, 'approve', review]
              : [publisher, 'publish', {}];
        const r = await call(who, 'hms_website_content_transition', {
          p_id: item.id,
          p_version: item.version,
          p_action: action,
          p_review,
        });
        if (!r.ok) {
          note({ slug: document.slug, action: 'failed', reason: action + ': ' + r.message });
          break;
        }
        if (action === 'publish') note({ slug: document.slug, action: 'published' });
      }
    }
  }
  const resultsPath = 'review/website-phase7/draft-import-results.json';
  const history = fs.existsSync(resultsPath)
    ? JSON.parse(fs.readFileSync(resultsPath, 'utf8')).runs || []
    : [];
  fs.writeFileSync(
    resultsPath,
    JSON.stringify(
      {
        ...plan,
        documents: undefined,
        results,
        runs: [...history, { at: new Date().toISOString(), results }].slice(-10),
      },
      null,
      2,
    ) + '\n',
  );
  const tally = {};
  for (const r of results) tally[r.action] = (tally[r.action] || 0) + 1;
  console.log(JSON.stringify(tally));
  for (const r of results.filter((x) => x.action === 'failed')) console.log('FAILED', r.slug, r.reason);
  if (results.some((r) => r.action === 'failed')) process.exit(1);
})().catch((error) => {
  console.error(String(error.message || error));
  process.exit(1);
});
