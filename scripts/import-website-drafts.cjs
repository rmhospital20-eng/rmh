// Explicit, local-only repository preparation import. No web endpoint, deployment or automatic seeding.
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
const documents = canonical.map((slug, index) => {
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
assert.ok(
  !/SRC-|RM-PR-|sha256|assetRefs|productionApproved|requiresOwnerApproval|permissionStatus|[A-Z]:[\\/]/.test(
    JSON.stringify(documents),
  ),
);
const plan = {
  reviewedOn: '2026-12-02',
  mode: process.argv.includes('--apply-local') ? 'explicit-owned-local-database' : 'dry-run',
  documents,
  assetBytesImported: false,
  doctorMapped: false,
  publicationRequested: false,
};
fs.mkdirSync('review/website-phase7', { recursive: true });
fs.writeFileSync('review/website-phase7/draft-import-plan.json', JSON.stringify(plan, null, 2) + '\n');
if (!process.argv.includes('--apply-local')) {
  console.log('DRY RUN: four validated public-field-only drafts. No database or storage writes.');
  process.exit(0);
}
const { rpc } = require('./website-cms-db.cjs'); // This adapter refuses every target except the marked owned temporary cluster.
const results = [];
for (const document of documents) {
  const existing = rpc('editor', 'hms_website_dashboard').items.find(
    (i) => i.document.slug === document.slug && i.document.kind === document.kind,
  );
  if (existing) {
    results.push({
      slug: document.slug,
      id: existing.id,
      action: 'skipped-existing',
      status: existing.status,
    });
    continue;
  }
  const saved = rpc('editor', 'hms_website_content_save', { p_id: null, p_version: 0, p_document: document });
  results.push({ slug: document.slug, id: saved.id, action: 'created-draft', status: 'draft' });
}
const resultsPath = 'review/website-phase7/draft-import-results.json';
const history = fs.existsSync(resultsPath) ? JSON.parse(fs.readFileSync(resultsPath, 'utf8')).runs || [] : [];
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
console.log(JSON.stringify(results));
