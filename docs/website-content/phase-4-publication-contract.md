# Public media projection contract, version 1

This is an integration guide, not an approved story, licence or publication authorization. Keep the internal inventory and evidence files as the source review catalogue. Do not paste their complete records into CMS or upload source imagery without approval.

Use the existing permissioned CMS `landing` type, canonical story slug, category `media-community`, `title`/`titleHi` and `summary`/`summaryHi`. The existing `body` text field contains the JSON envelope below. Editorial EN/HI bodies live once in `editorial`; the ordinary `bodyHi` field is not another media body source. Existing CMS draft → medical review → approved → published transitions remain mandatory, and `hms_public_content` must return a genuinely published/reviewed record. The website additionally requires all version 1 story guards. Unsupported/malformed envelopes are withheld.

Every field placed in this body is **public data** once the CMS publishes it: the existing anonymous public RPC returns published bodies. Website DTO filtering is not a way to keep private material secret in a published CMS body. Keep permission documents, consent, original paths, hashes, transcriptions, internal source IDs and owner discussions in the existing private/local review records.

## Envelope

All bilingual text has `{ "en": "…", "hi": "…" }`. The example deliberately cannot publish; replace booleans/statuses only after the applicable release evidence/sign-off is recorded.

```json
{
  "mediaVersion": 1,
  "productionApproved": false,
  "permissionStatus": "PENDING_VERIFICATION",
  "privacyStatus": "PENDING_VERIFICATION",
  "verificationStatus": "PENDING_VERIFICATION",
  "provisional": true,
  "editorial": { "en": "Reviewed public editorial body", "hi": "समीक्षित सार्वजनिक विवरण" },
  "publisher": { "en": "Source publisher", "hi": "स्रोत प्रकाशक" },
  "categories": ["Newspaper"],
  "displayOrder": 1,
  "featured": false,
  "dates": [],
  "sources": [],
  "clips": [],
  "videos": [],
  "timeline": []
}
```

Required story gates: `productionApproved:true`, `permissionStatus:"VERIFIED"`, `privacyStatus:"VERIFIED"`, `verificationStatus:"VERIFIED"`, and no `provisional:true`. Canonical identity is the existing unique CMS slug; do not duplicate dossiers for separate formats. Categories are `Newspaper`, `Video`, `Radio`, `Health Camps`, `Community Healthcare`. Categories remain stable machine values with localized UI labels.

Dates contain `date` (real YYYY-MM-DD or null), `type` (`coverage`, `publication`, `announced-event`, `social-share`, `announcement`, `undated`) and bilingual `provenance`. Provenance must say what the date establishes and whether it is owner-reported, printed, scheduled or independently verified. Overall editorial approval may approve *displaying* an accurately qualified owner date; it must not convert that date into verified airing/event completion.

Optional `associatedDoctorId` is the actual existing UUID in the eligible approved public catalog. A name, owner key or slug cannot establish the production association. No new doctor account/record is created by this contract.

## Independent assets and references

- `image`/`social`: `src`, integer native `width`/`height`, bilingual `alt`, plus their own `productionApproved:true`, `permissionStatus:"VERIFIED"` and `privacyStatus:"VERIFIED"`. Only site-relative raster paths matching `/media/approved/<safe-path>.(webp|png|jpg|jpeg|avif)` are accepted. No remote URL, SVG, query string, traversal segment or development endpoint. Publish the actually cleared file through the existing approved-media deployment process; marking a story approved does not approve an image.
- `clips[]`: bilingual `title`, `attribution`, `quality` and independently approved `image`. Preserve the full native frame; no cover crop or text invention. State source quality and date provenance. Original newspaper/full-text reproduction requires publisher rights; privacy consent and institutional approval are additional requirements where applicable.
- `videos[]`: valid 11-character `id`, bilingual `title`/`publisher`, independent approval triplet, `availability:"VERIFIED"`, `embeddingPermission:"VERIFIED"`, optional independently approved `poster`. Optional positive integer `durationSeconds` is emitted only with `metadataStatus:"VERIFIED"`. Do not guess dates/duration or supply iframe HTML/URLs. URLs are constructed from the ID using fixed watch/nocookie origins. Unapproved videos are omitted rather than inherited from story approval.
- `sources[]`: bilingual `title`, HTTPS `url` and independent approval triplet. Only intentionally approved public source references are exposed. Do not enter internal URLs, identity evidence or permission documents.
- `timeline[]`: date fields above, bilingual `description` and `productionApproved:true` for that entry. It also requires an eligible parent story. Reuse reviewed canonical chronology; never infer founding dates, event completion or combined attendance.

Current source/native/contain assets and neutral graphics remain unapproved; this phase supplied no production envelope or asset approval. In local development, source-pixel assets remain entirely inaccessible from the media API. New fields here do not modify the Phase 1/2/3 manifests or their frozen baselines.

## Publication check

Record evidence and approval in the existing RM-PR checklist; curate only approved public facts; prepare eligible assets with separate permissions; use existing CMS transitions; confirm the approved public RPC projection and actual doctor-ID association in the authorized environment. Then review bilingual pages, canonical origin, metadata, source attribution and provider availability. Local mocked checks are not those external approvals. Rollback uses the existing CMS unpublish/archive workflow; no media-only permission bypass exists.
