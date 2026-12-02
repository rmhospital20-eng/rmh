# PHASE 4 — COMPLETION REPORT

Reviewed locally on 1 December 2026. Website work only; no deployment, content publication, hosted database access, provider activation or operational data changes.

## 1. Overall status

Phase 4 functionality is implemented for local owner review. All four dossiers remain unapproved. Production shows eligible published CMS stories only; with the current unpublished configuration, the existing launch gate displays its neutral unavailable state.

The unchanged catalogue reconciles to 43 hospital fields, 21 doctor fields, four canonical stories, six timeline references, three YouTube references, 103 asset records, five original press/radio JPEGs, 31 Phase 2 prepared files, three identity JPEGs, 32 source IDs and 43 release IDs. No historical report, canonical record, approval flag, frozen baseline, original image or existing runtime image was rebased or regenerated.

## 2. Media content architecture

`lib/media.ts` supplies a server-only, request-cached public projection. Explicit isolated development lazily reads the existing inventory and manifest. Production reads existing `hms_public_content` records through the existing launch/publication gates. `media-contract.ts` validates and selects public fields; unknown fields are discarded. No private transcription, source ID, owner conversation, hash, filesystem path or review note is passed to clients.

The existing CMS supports `landing`, bilingual labels and a text body, but has no multi-asset media schema. Media therefore uses a versioned **public-only JSON envelope** inside the existing body, with category `media-community`; no independent CMS, migration, RPC version or permissions system is introduced. See [the publication contract](phase-4-publication-contract.md). Other pages exclude these envelopes from general content cards. Publication must follow existing CMS review/publish permissions; envelope flags cannot publish a draft record.

## 3. Homepage carousel

The section appears after principal-doctor/services content. Native scroll snap, previous/next controls, keyboard arrows/Home/End, focus states, reduced motion and 3/2/1 desktop/tablet/mobile layouts are implemented. There is no autoplay. Cards use existing neutral Phase 2 artwork, category/publisher/date labels and canonical detail links. An empty eligible collection hides the entire section.

## 4. Archive page

`/media-community` has a featured story, canonical archive grid, localized title/summary/publisher search and All/Newspaper/Video/Radio/Health Camps/Community Healthcare filters. There is one record per canonical slug; the featured placement intentionally links to the same dossier also available in the archive. Search/category empty states and a no-published-stories state are implemented. Explicit display order is primary; only known publication/coverage dates break ties.

## 5. Individual story routes

English and Hindi use existing language prefixes/query handling:

- `/media-community/migraine-awareness-akashvani-2025`
- `/media-community/free-health-checkup-camp-2023`
- `/media-community/dr-ambedkar-ranjan-media-coverage-2022`
- `/media-community/sasaram-prison-health-camp-coverage-2023`

Pages include breadcrumbs, editorial summaries, provenance-labelled dates, publisher attribution, eligible media/source links, related stories and archive navigation. The memorial camp retains 26 March 2023, Middle School Amri/Agrer and announced 09:00–17:00 IST provisions without asserting completion or outcomes. The 2022 report remains historical coverage, not credential verification. The prison dossier preserves the dated and undated reports, differing counts and unconfirmed organizer role; it remains provisional and excluded from production.

## 6. YouTube integration

The reusable component accepts only validated 11-character IDs and builds `https://www.youtube-nocookie.com/embed/<ID>`. There is no initial iframe, YouTube thumbnail fetch, script or preconnect. Eligible production videos load only after an explicit click; loading, provider-frame and timeout/fallback states are implemented. A frame load is not proof of playback. Source links, accessible titles, 16:9 sizing, fullscreen and the third-party privacy notice are included. CSP frame sources are limited to YouTube nocookie and the pre-existing Google Maps host.

All three current videos remain unverified. Local story pages show an explicitly inert interaction, never an actual player. The two camp references share one dossier; 27:22 and 19:56 are labelled source-reported durations, and the second camp duration/upload date remain unknown. Offline tests exercised the actual component using synthetic props, a mocked iframe response and a simulated timeout. **No live YouTube playback, availability, title, upload date, embedding permission or licence was verified in this phase.** Existing external-request blocking was preserved.

## 7. Newspaper viewer

The reusable viewer supports full-frame contain display, zoom in/out, reset, horizontal/vertical scrolling, pointer drag, native touch panning, keyboard panning, an enlarged native dialog, close/Escape and focus restoration. Attribution and quality limitations accompany the viewer. Initial fit preserves the whole frame; zoom does not claim improved resolution.

All four actual newspaper derivatives remain withheld. The ordinary development pages display neutral Phase 2 graphics inside a clearly labelled viewer demonstration; the prison dossier has separate demonstrations for its two reports. No original clipping, identifiable prisoner/patient image, contact sheet or source preview is served through a website route. Production clips require independent rights/privacy-approved raster assets.

## 8. Radio programme presentation

The page retains घूमता माइक्रोफोन, Akashvani Sasaram, the scheduled 21:00 time, the undated original and separately owner-reported 16 June 2025 reference. It explicitly states that airing is unconfirmed and no recording or broadcast transcript is available. No audio player or invented transcript was created. The actual announcement image is withheld pending approval.

## 9. Community timeline

The archive reuses all six canonical timeline entries, grouped by year, with date type and evidence provenance. Owner-reported dates and social sharing references remain distinct from events/upload dates. Optional undated entries are supported by the public contract. Production requires an eligible story and an individually approved timeline entry. No founding year, continuous-operation claim, attendance total or impact milestone is inferred.

## 10. Principal doctor media integration

The existing doctor profile reuses the related-media carousel. Local review uses the established owner key. Production associations require an exact eligible operational doctor ID from the existing public catalog; there is no name matching. Unknown IDs/preview doctors produce no association. RM-PR-034 remains open. No identity, account, fee, schedule, availability, booking link or payment configuration was created or changed.

## 11. English and Hindi support

New headings, dates, controls, filters, search labels, alt text, notices, navigation, share labels and empty states have both languages. Date formatting uses Indian locales and IST. Existing English neutral raster assets use localized HTML overlays in Hindi, including the viewer sample; image files are unchanged. Owner/editor Hindi review remains required.

## 12. Navigation and sharing

Header/mobile navigation and footer link to the implemented archive using existing language-aware links. Production stories support explicit copy/native share and `https://wa.me/?text=...` with the approved canonical title/URL. This is a general share action, not a message to the hospital contact number. Draft/local pages disable sharing; known hosted preview contexts also suppress share origins. No sharing action or external message was sent during validation.

## 13. Production safeguards and metadata

The existing centralized mode policy rejects draft mode in production builds, hosted previews, CI and ambiguous environments. Development requires explicit opt-in and loopback URLs. Browser cookies/query/header values cannot enable it. The new image endpoint additionally has a compile-time development guard; production builds exclude the media catalogue loader from its import tree.

The endpoint accepts manifest IDs only and checks sample variant, absence of source pixels, path containment, realpath, extension and SHA-256. Every response is no-store; Next image optimization of this endpoint is always denied to prevent persistent derivative caching. Production approved media is separately validated under `/media/approved/`. Production file-tracing exclusions also omit the internal content catalogue and review artefacts from server deployment dependencies; all 11 final server traces were checked.

Story metadata is emitted only for eligible production stories, with bilingual canonical/hreflang and independently approved social imagery. Local/unavailable stories have generic noindex metadata. No unapproved media is added to the sitemap or structured data, and no fabricated `VideoObject` is generated. Published CMS bodies are public at the existing RPC boundary: editors must never copy private catalogue records into them.

## 14. Principal files changed

- New website `lib/media-contract.ts`, `lib/media.ts`, `lib/development-media.ts`.
- New `components/media-community.tsx`, `app/media-community.css`, archive/story routes and guarded `app/api/development-media/[id]/route.ts`.
- Integrated into existing `lib/live.ts`, homepage, doctor profile, header/footer, layout, proxy and CSP configuration.
- Added `tests/website-media.test.cjs`, `scripts/review-website-media.cjs`, offline `media-component-fixture.cjs`, and `check-website-media-production.cjs`. Existing isolated preview script accepts `--media` for a separate production review output; its provider/environment restrictions are unchanged.
- Added this report/publication contract and extended the existing release document. Unrelated working-tree changes were preserved.

## 15. Database/RPC changes

None. Existing CMS types, permissioned transitions, public RPC, catalog and launch gates are reused. No migrations, seed changes, backend requests, storage uploads, provider calls or production content mutations were performed. The new body envelope is a website projection contract, not a new database table.

## 16. Missing media and permissions

Still required: publisher reproduction rights, image-by-image privacy/consent/institutional approval, actual approved public asset placement, video metadata/availability/embedding rights, radio date/airing/recording evidence where claimed, authentic photo/portrait evidence, bilingual editorial sign-off, production canonical origin and operational doctor mapping. Neutral artwork itself remains SAMPLE. Original sources remain in the internal review catalogue; they were not made ordinary website resources.

## 17. Pre-release checklist

Extended `docs/RELEASE-AND-SERVICES.md` for RM-PR-026–035 and RM-PR-041–043. Local implementation/verification is distinguished from publication, copyright, privacy, clinical/editorial approval and hosted configuration verification. **All 43 release items remain open; no approval date or status was promoted.**

## 18. Essential validation results

- Existing content validator: passed; all frozen source/asset/fact/timeline/runtime-image baselines preserved.
- Six new media contract tests plus four existing identity tests: passed.
- Targeted ESLint and website TypeScript checks: passed. ESLint retains the repository's existing root Pages-directory configuration notice, with no lint errors.
- Browser interaction review: passed, with non-loopback requests blocked. Includes 3/2/1 geometry, keyboard/reduced motion, EN/HI search/filter/empty states, four routes, video demonstration, viewer fit/zoom/reset/pan/dialog/Escape/focus, guarded assets, doctor linkage/disabled booking, and synthetic approved-player/share/empty-state branches.
- Website-only production builds: two diagnostic builds identified and narrowed a development filesystem trace, then revealed retained private trace dependencies. Explicit packaging exclusions and a fresh output directory resolved that concern in the third/final build, which passed without that warning. Generated-cache removal was rejected by automatic approval review; the old cache was left intact. No portal/full-platform build or regression suite was run.
- Production isolation: **20 HTTP checks, 16 client JavaScript files and 11 server trace files passed**. Results are recorded in `review/website-phase4/production-isolation.json`: actual production build with showcase deliberately true, no backend, malicious browser-toggle attempts, direct/encoded/optimized development asset requests, private-file probes and bundle/dependency scanning. Zero internal catalogue/review deployment dependencies remain in the final traces. No hosted environment or live approved CMS publication is claimed.

Reproduce using `node scripts/website-identity-preview.cjs` and `node scripts/review-website-media.cjs` for local interactions. For production isolation, run `node scripts/website-identity-preview.cjs --build --media`, then `node scripts/website-identity-preview.cjs --production --media` and `node scripts/check-website-media-production.cjs`. These scripts use loopback only and do not configure a backend/provider.

## 19. Visual review screenshots

`review/website-phase4/` contains 13 screenshots and two machine-readable result files:

| Files | View |
| --- | --- |
| `01`–`02` | Desktop/mobile homepage carousel |
| `03`–`04` | Archive and filtered archive |
| `05` | Memorial story |
| `06` | Inert local video interaction |
| `07` | Enlarged newspaper viewer using neutral sample |
| `08`–`09` | Hindi archive/mobile story |
| `10` | Related media on principal profile |
| `11` | Offline mocked approved-player branch; no real playback |
| `12` | Empty archive component using an offline fixture |
| `13` | Actual production unpublished/launch-gated state |

Screenshots contain no sensitive source imagery. Full-page captures return to the page top; component captures hide sticky chrome only for the capture to keep it from covering the section under review.

## 20. Known limitations and assumptions

Production has no approved story/asset data in this task. Approval gates and synthetic contract/component tests establish local behavior; they do not verify an actual hosted CMS record, domain, operational identity or provider. The launch gate can return a neutral unavailable HTML shell with HTTP 200 even for unknown routes; isolation checks distinguish that shell from file content. Touch panning uses native browser scrolling; no physical-device claim is made. Clinical, legal, copyright and Hindi approval remain with the existing release workflow. The JSON envelope currently requires deliberate editing in the existing CMS body field; no new media-authoring UI was requested or introduced.

## 21. Readiness for Phase 5

The local media functionality and review evidence are ready for owner review. Publication remains blocked for every current story/asset until its applicable checks are satisfied. Phase 5 has not been started.
