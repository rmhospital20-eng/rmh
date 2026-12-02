# Website Identity, Media and Content Management — Phase 2

**PHASE 2 — COMPLETION REPORT**

1 December 2026, Asia/Calcutta. **Completed — technical asset preparation, pending owner review.** No production publication, deployment or Phase 3 integration. Copyright, credentials, current operations, consent and media permissions remain unresolved.

Open the [internal asset catalogue](asset-review-catalogue.html) locally to inspect the prepared files and [single contact sheet](prepared-media/review-contact-sheet.webp). Both contain sensitive source previews and must stay on an authorized workstation or an existing authenticated review channel. No web server or internet-accessible preview was started.

| Report item | Result |
| --- | --- |
| 1. Overall status | Complete within the asset-preparation scope; owner/publication review remains open. |
| 2. Assets inspected | Five original JPEGs visually inspected; accepted manifests reconciled; 67 current website/portal public image files inventoried by hash; current source/provenance/placement code reviewed. Adjacent 424-file branding packages inspected through inventories/README; their reference-board faces/buildings are explicitly fictional. No genuine new portrait/premises source found. |
| 3. Originals preserved | Five original JPEG files remain at exactly the same paths, bytes, dimensions and SHA-256 hashes. The existing 69 asset records, 43 hospital fields, 21 doctor fields, four canonical dossiers, six timeline entries and 27 source IDs remain intact. |
| 4. Derivatives generated | **31 media files**: five native viewers; five source contain previews; 12 neutral story variants (800×450 card, 400×225 mobile, 1200×630 social for each story); three 1280×720 video fallback posters; six missing-source placeholders. One additional 1600×1580 internal contact sheet. |
| 5. Newspaper processing | Four separate full-clipping lossless WebP viewers at native resolution. Full frames, headlines, dates and attribution preserved. Contain previews resize uniformly without cropping/upscaling or stretching the clipping into landscape. The two prison clippings retain distinct source IDs and publishers (second unknown). |
| 6. Video metadata | All three watch pages and official oEmbed endpoints returned fetch throttling. Canonical title references, reported publisher, duration provenance, unknown verified dates/titles/embedding, watch fallbacks and inert youtube-nocookie embed formats recorded in `media-inventory.json#videoPreparation`. Each has a local neutral poster. No video or official thumbnail downloaded. |
| 7. Radio assets | Native 526×526 lossless announcement viewer, contain preview, card/mobile/social variants and separate recording-unavailable artwork. No date added to announcement; 16 June 2025 remains owner-provided because the dated social screenshot is not a local available file. No broadcast completion, recording, transcript or playback URL invented. |
| 8. Doctor/hospital photos | Authorized standalone doctor portrait and genuine current exterior/interior/facility/community photos remain missing. Six abstract placeholders depict no faces, premises, equipment or new identities. Ten detailed photography requirements cover portrait, exterior/signage/entrance, reception, OPD room, waiting area, care areas, equipment, accessibility, staff and community activities. |
| 9. Optimization | Source viewers use lossless WebP to preserve decoded text pixels exactly. All outputs are fresh RGB images with no inherited EXIF/XMP/ICC/GPS metadata. Neutral cards/mobile variants are approximately 6–17 KB; social previews approximately 24–29 KB; posters approximately 26–29 KB. Full-source contain previews are about 110–149 KiB; viewer text fidelity takes priority over original JPEG byte size. |
| 10. Duplicate findings | 14 existing exact-byte duplicate groups: 13 intentional brand copies across independently deployed apps, plus the same care-team illustration across apps. No additional different-byte similarity candidates at dHash distance ≤4 in photographs/illustrations/evidence. Existing reception/consultation/patient-guide decorative reuse is inventoried for later replacement. No files deleted or merged. |
| 11. Files changed | Existing asset/media manifests, source register, release document and focused validator extended. Added preparation script, this report, one local HTML catalogue and 32 prepared/review images. Runtime code/config, master/bilingual facts, evidence files, previous phase reports, policies and migration files unchanged by this phase. |
| 12. Missing/inaccessible | Eight original asset requirements still open: three video/official-thumbnail sources and five standalone photo sources. Three inline screenshot references remain inspected conversation evidence, not downloadable originals. Radio audio and dated radio post screenshot remain unavailable. Small/blurred text cannot be recovered. |
| 13. Temporary assets | 21 clearly marked SAMPLE media files: 12 neutral story variants, three video posters, six replacement/recording placeholders. All have bilingual alt, replacement requirement, source link and release references; every new production approval flag is false. |
| 14. Publication permissions | Newspaper and radio rights, depicted-person authorization, patient/prisoner privacy/institutional permissions and official YouTube metadata/embedding remain pending. Technical optimization grants no permission. Source previews may include recognizable people, paperwork or tiny contact digits; none is exposed publicly. |
| 15. Release checklist | Existing RM-PR-001–043 reviewed; asset-relevant entries 017, 024, 026–029, 033 and 042 extended. Existing Hindi spelling review (001/031), brand rights (041), prison reconciliation (043), fictional profile exclusion (032) and all operational gates remain open. No new checklist or IDs needed. |
| 16. Validation | Focused validator passes JSON, bilingual alt, provenance/source/hash references, exact viewer pixels, undistorted contain fits, metadata removal, placeholder/permission flags, canonical identity preservation, unchanged runtime image inventory, catalogue/contact-sheet and release references. Visual inspection of contact sheet and source originals confirms complete attribution and neutral thumbnail layout. Whitespace checks pass. |
| 17. Limits/assumptions | No high-resolution originals were invented. Preserving complete clips was preferable to speculative de-skew/crop/contrast or sharpening; the curved/dark prison crop remains limited. No source-pixel reconstruction, face edits or generated photography. The word “today” does not supply a radio date; differing prison counts remain unmerged. All catalogue text and placeholders are development review material. |
| 18. Phase 3 readiness | Asset foundation is ready for owner review and later integration planning. **Do not integrate drafts into production-capable components until the runtime showcase safeguard and applicable approvals are resolved. Phase 3 has not started.** |

## File organization and canonical records

Originals remain in [evidence/](evidence/). All newly prepared images remain under:

```text
docs/website-content/prepared-media/
  2022-hospital-coverage/       5 story derivatives + 1 video poster
  2023-memorial-health-camp/    5 story derivatives + 2 video posters
  2023-prison-health-camp/      4 source derivatives + 3 neutral variants
  2025-akashvani-migraine/      5 story derivatives
  development-placeholders/    6 original abstract placeholders
  review-contact-sheet.webp    internal composite; not a publication asset
```

The extended [asset manifest](asset-manifest.json) is the single inventory: **100 asset records = 69 accepted records + 31 prepared records**. Local records increase from 58 to 89; the existing three inline references and eight missing/remote requirements are retained rather than being falsely marked fulfilled by a placeholder. The review contact sheet is a separate internal review artifact recorded in the same manifest, not another media database. Every prepared asset records its original source ID/path/name/checksum, source dimensions/bytes, derived dimensions/bytes/hash, operations, publisher, actual source URLs where available, separately labelled related-story URLs, bilingual alt, intended placement, privacy review and approval/release gates.

The [media inventory](media-inventory.json) adds `preparedAssetRefs` to the same four dossiers and `videoPreparation` for all three videos. Original story data, statuses, dates, summaries, video source claims and timeline remain unchanged. Reported titles reference their existing canonical fields through JSON pointers; independent title/date/embedding fields stay null. Inert embed metadata uses `https://www.youtube-nocookie.com/embed/VIDEO_ID`; this is not an active player or proof that embedding works. The original watch link is retained as an eventual approved fallback.

The manifest's `phase2Preparation.baseline` freezes accepted source-record digests, master/bilingual file hashes, story/timeline digests and pre-existing runtime-image hashes. The validator checks them. It is validation evidence, not a duplicate editable source of clinical facts.

## Readability, encoding and visual review

| Original source | Source dimensions | Original bytes | Viewer dimensions | Lossless viewer bytes | Quality decision |
| --- | --- | --- | --- | --- | --- |
| 2022 hospital/doctor clipping, `486617613_9206461492742833_1358267736110510263_n.jpg` | 1045×1280 | 236,224 | 1045×1280 | 813,730 | Preserve complete printed article, signboard and attribution; no credential adoption. |
| March memorial announcement, `487940137_9243885442333771_661933121787833484_n.jpg` | 500×565 | 92,673 | 500×565 | 279,638 | Small text remains source-limited; preserve poster/contact digits internally, never treat as verified contacts. |
| Dated Bhaskar prison clipping, `488427123_9274018032653845_2654634973471677492_n.jpg` | 584×417 | 62,975 | 584×417 | 163,670 | Do not substitute the larger inline image with a fabricated local high-resolution original. Copyright/privacy restrictions retained. |
| Undated prison clipping, `488652582_9274018155987166_5832511958090430662_n.jpg` | 590×273 | 38,315 | 590×273 | 141,402 | Curved, dark, partly cut/blurred original; no reliable masthead/date or recovered unreadable words. No speculative de-warp. |
| Radio announcement, `599592166_25063759499919778_4290659950295025735_n.jpg` | 526×526 | 59,876 | 526×526 | 254,214 | Preserve printed broadcaster marks, participants and 9 PM schedule; no extra calendar date/audio claim. |

Lossless viewers total 1,652,654 bytes versus 490,063 bytes of lossy source JPEGs. The increase is deliberate: the complete **decoded RGB pixels are identical**, so another lossy generation cannot introduce text artifacts. There is no claim that all derivatives are smaller than their JPEG originals. Native viewers are reading assets; small card/source previews are navigation/review overviews, not readable high-resolution replacements. Thirty-one media files total 2,708,222 bytes; no excessive responsive viewer or thumbnail variants were created.

The consistent neutral system uses existing navy `#0A3054`, teal `#028E91`, white and Arial, with original simple line graphics. No RM logo files were regenerated/copied and no broadcaster logos imply a partnership. All neutral graphics are visibly marked development preview. Visible graphic labels are English; all 31 records have meaningful English/Hindi alternative text for later localized integration. No Hindi raster shaping/font dependency was added.

## Placement/reuse and existing architecture

The manifest's placement plan reserves a unique genuine exterior for the homepage, a different interior/reception image for About, distinct approved facility photographs and subject-specific health-library imagery. An approved doctor identity portrait may intentionally recur on that doctor's own directory/profile/leadership views. A story may reuse its own approved card on its archive/detail page; that does not permit unrelated hero reuse. Generated sample doctor portraits must never represent the principal doctor. No decorative placement was changed here.

Current `apps/website/components/approved-media.tsx` selects published CMS media slots and resolves local files within its app's `public` directory. Existing migration 038 records `mediaSlot`, `mediaPath`, `mediaAlt`, provenance and licence fields, requires `/media/approved/` raster paths and limits duplicate placements. CMS metadata editing already exists in `apps/portal/features/live/product.tsx`. It does not implement a multi-asset newspaper/video catalogue or per-language alt fields; those are future integration considerations, not justification to build a new CMS now. Metadata presence is not actual rights verification. Existing `objectFit: cover` is unsuitable for full newspaper reading: a later viewer must deliberately preserve contain/native aspect and attribution rather than plug a portrait clipping into that decorative component.

The two apps deploy independently; existing branding copies are intentional. Next Image is already configured for AVIF/WebP optimization. Supabase's `hms-private-documents` bucket is private and belongs to existing clinical/document flows; no new bucket, public upload, schema, policy or signed-link workflow was introduced. Migration 039 adds patient notifications and does not replace media controls. Original news/prison evidence and prepared derivatives remain local under docs; no confidential source was copied into either app's `public/` or any storage bucket. The catalogue is a local file and is not an authentication mechanism; never host it openly, including on internet-accessible staging.

**RM-PR-033 remains a critical release blocker:** current source allows explicit `HMS_PUBLIC_SHOWCASE=true` to enable preview data in production. This phase does not fix that runtime behavior and does not wire any new asset to it. Before Phase 3 production-capable integration, enforce and verify runtime exclusion of SAMPLE/permission-pending sources; documentation flags or optimization success alone cannot provide it. Optional unapproved media may remain withheld without blocking core hospital launch, subject to the existing mandatory operational gates.

## Reproduction and essential checks

The preparation script uses the already-available offline Pillow 13.0.0 and system Arial fonts; no runtime dependency was added. It refuses to proceed if accepted original metadata/files changed unexpectedly, and regeneration replaces only its prepared outputs and additive metadata. It does not read secrets, call providers or mutate source evidence. Phase 2 external metadata checks are separately documented in the source register; script regeneration makes no network calls.

```powershell
python scripts/prepare-website-media.py
python scripts/validate-website-content.py
git diff --check -- docs/RELEASE-AND-SERVICES.md docs/website-content scripts/prepare-website-media.py scripts/validate-website-content.py
```

Passed checks include image decoding/dimensions, five exact RGB pixel comparisons, full-frame contain pixel comparisons, no image upscaling/distortion, absence of EXIF/XMP/ICC, source/derived SHA-256, all original metadata/facts/story/timeline preservation, all 67 runtime-image bytes/pathnames unchanged, three video pointer/URL/poster records, bilingual alt, unique media IDs, internal-only paths, catalogue targets, contact-sheet hash and all 43 release IDs. No application build, comprehensive regression, audit, production query, authentication/RBAC change, appointment/fee/payment/refund change, commit, deployment or Phase 3 work was performed. Pre-existing unrelated application edits were left untouched.
