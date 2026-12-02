# PHASE 7 — COMPLETION REPORT

2 December 2026 · Asia/Calcutta. Repository implementation and focused local validation completed. **Configured Supabase activation and provider-backed Auth/Storage acceptance remain outstanding; full runtime acceptance is not claimed.** No hosted migration, hospital-content publication or deployment occurred. Phase 8 has not started.

## 1. Overall status

The existing portal CMS now has structured Website Management, protected working revisions, independent approval, private preview and a private publication-image library. It uses the existing public website, organization boundaries, staff authorization, medical review, settings, policies and audit system.

The existing website on port 3610 remains the Phase 6 isolated content preview. CMS editing belongs in the authorized portal at `/admin/content` or the existing role workspace's **Website Management** navigation. Restarting the website does not apply database migrations. The configured application backend has **not** been migrated during this phase; use an authorized development Supabase instance with migrations through 041 before expecting this module to load or upload there.

## 2. Existing CMS capabilities reused

| Capability | Existing foundation | Phase 7 change |
| --- | --- | --- |
| Content | `content_entries`, medical review, published public RPC | Typed forms and private working revisions; root retains the public snapshot |
| Hospital information | `website_settings`, independent review/publish | Extended allowlist, structured labels, contact checks and concurrency token |
| Doctors/departments | Existing operational directories and management | Eligible ID selectors, approved biography copy and links to existing management |
| Policies | Immutable bilingual policy versions | Existing editor retained; concurrency wrappers close stale-action gaps |
| Media | Phase 4 version-1 public projection, approved-media slots | Structured editor, server-built envelope, private derivative storage |
| Audit/security | Staff session/MFA permissions and sealed audit stream | Website events, revision/version references and API denial reporting |

## 3. Website Management navigation and dashboard

Sixteen sections cover overview, hospital information, homepage, doctors, services, facilities, media, library, articles, announcements, FAQs/guidance, translations, policies, metadata, approvals and activity. Counts come from database records, never repository manifest counts. Search/type/status filters and 12-row pagination operate over the latest 500 loaded records; total content/status counts are database totals. Asset lists and activity are also bounded. Mobile uses a section selector.

## 4. Hospital information management

Reuses HospitalPublicSettings for name/short name/Hindi name, address/location fields, reception/appointment/WhatsApp numbers, email, hours, approved Maps query, official social URLs, introduction, arrival and privacy/grievance information. Contact/URL validation and optimistic timestamp checks run in the database. Only the published settings snapshot reaches the website; draft edits retain the previous published copy. Published social links, appointment enquiry number and Maps use existing footer/contact presentation. Professional registration, fees, schedules and provider configuration are outside this form.

## 5. Homepage content management

Supports existing `home-hero`, `about`, `principal-doctor` and `facilities` slots; bilingual titles/body/summary; supported approved-image placement; visibility/start/expiry/order and featured selection for existing cards. Hero body supplies supporting text. Featured media, services, articles and FAQs feed the current renderer. Missing eligible content retains established neutral states. There is no page builder, global indexing switch, arbitrary embed or way to hide mandatory policies or enable booking/providers.

Phase 6 typography, sticky header, thin scrollbars and looping carousel remain. Hover, focus, reduced-motion and visibility pausing remain; the existing rail's Space key toggles persistent stopped state. Because a persistent mechanism already exists and the owner explicitly rejected a visible Pause button, no Pause row was restored. Videos do not autoplay.

## 6. Doctor and service management

Biography forms use `doctor-<actual-slug>` and a real eligible published, verified, active branch doctor ID. Principal selection uses an eligible existing identity. Media doctor association uses the same eligibility boundary. Service forms select actual active organization departments. Existing doctor and hospital-structure screens remain authoritative for operational details. No operational doctor or patient was created, no identity merged and no fee/schedule was changed.

## 7. Media story authoring interface

Landing entries in `media-community` have structured bilingual titles, summaries, editorial, publisher, formats, source dates/provenance, provisional state, timeline, actual-doctor association and related published stories. Authors do not edit JSON or approval flags. Legacy version-1 envelopes open through a defensive allowlisted conversion; malformed envelopes require structured correction. Publication constructs the existing public-only version-1 envelope on the server.

## 8. YouTube and newspaper management

Multiple YouTube URL/ID rows support title, publisher, optional verified duration and released poster. Parsing accepts supported YouTube forms and exact 11-character IDs, rejecting arbitrary embed markup/hosts. Availability/embedding checks are independent review requirements, not inferred from URL syntax. Multiple clipping rows select library images and bilingual captions, publisher/source-date attribution and legibility information. Full-frame images remain intact. Radio fields retain programme/station/topic/participants and **advertised** schedule; a source recording link does not create an audio player or establish broadcast completion.

## 9. Media library and storage implementation

Implemented runtime upload code uses the new **private** `hms-website-media` bucket. The API checks authenticated session, staff scope and `cms.manage` before decoding. Real JPEG/PNG/WebP/AVIF bytes are bounded to 8 MB and 32 MP, reject multipage/unsupported content, and are re-encoded by Sharp into metadata-free, uncropped WebP derivatives. Original names/files are not published or retained in this bucket. Storage keys are generated organization/asset UUIDs; clients cannot assert decoder verification or register assets directly.

Pending assets require independent rights/privacy/consent/institutional review and a separate releaser. Metadata changes reset approval; replacement creates a new asset. Published-use references block archive/metadata modification. Revocation unpublishes uses and removes anonymous delivery eligibility. Public bytes use no-store streaming with database eligibility on each request; runtime UUID images bypass the Next image cache. No clinical bucket is reused; no deletion tool is added.

**Verification limit:** actual raster decoding and actual SQL authorization/status/usage/revocation were tested. No running Supabase Storage service was available. Upload → Storage → private/public retrieval through the real provider remains **unverified**, and the application requires its authorized development backend/bucket configuration. This is not a mock upload success and not a claim of fully working provider-backed upload. Existing static approved assets can continue through their established deployment process.

## 10. Health articles, FAQs and announcements

Forms support articles with author, category, body, image, metadata and actual reviewer credit derived from the reviewing profile; FAQs and patient-guidance pages use existing kinds/routes. Landing announcements have visibility, order, start and expiry. Both current visibility and time bounds are enforced in anonymous SQL projection, independently of the browser. No clinical claims were newly published.

## 11. English and Hindi authoring

English, Hindi and side-by-side modes share typed fields; preview selects either language. Missing/draft/review/approved/published states are derived from the actual revision. Every save resets approval, including English changes. Non-article content requires both languages for submission/publication; articles may retain the existing explicit English-body fallback when a Hindi body is absent. Supplying Hindi text does not mark it reviewed.

## 12. Legal policy management

The existing bilingual section editor and immutable policy versions remain. New wrappers compare expected timestamps before existing save/transition operations. Published versions cannot be edited or deleted; legal reference, effective date and separate author/reviewer/publisher remain required. Synthetic test policies were expressly fixture text, never approvals of the hospital's legal drafts. Booking/refund calculations and policy wording were not changed.

## 13. SEO metadata management

English/Hindi SEO titles/descriptions and Open Graph titles/descriptions are editable with length checks. Existing generic, article and canonical media detail routes consume supported published metadata; media social images use independently released library references. Approved public settings feed the hospital structured name. Canonical origins, production indexing, Search Console activation and broader SEO/AEO remain outside editorial control/this phase.

## 14. Review and publication workflow

Draft → medical review → approved → published, with return, unpublish and archive. Every request supplies a saved version token. SQL validates typed allowlists, text, bilingual requirements, actual associations, media provenance and independently released assets. Authors/editors cannot approve their revision; publishers cannot be its author/editor/reviewer. A provisional story requires explicit independent resolution; videos require availability/embedding review. API validation supplements SQL; direct RPC calls cannot skip it.

## 15. Published revision protection

Published `content_entries` remain unchanged during working draft saves and approvals. Forks have monotonically increasing concurrency tokens; stale actions cannot approve/publish a different revision or undo unpublishing. Only successful independent publication promotes the snapshot. Removing a runtime page image clears its public placement. Unpublish/revocation withhold public content on the next uncached request. History is retained; published policy snapshots remain immutable.

## 16. Private preview implementation

Preview renders authorized portal data in memory, escapes text and uses authenticated asset GETs. EN/HI previews, dates, clippings, radio context and safe source/video links need no public preview URL or draft query bypass. It is a content preview, not an unrestricted replica of every public page. No browser-local persistence or automatic external player is used.

## 17. Authorization and audit controls

| Existing permission | Authority retained |
| --- | --- |
| `cms.manage` | Author content; upload/edit eligible asset metadata |
| `cms.review` | Independently review content and assets |
| `cms.publish` | Independently publish/release; unpublish/archive/revoke |
| `settings.manage` | Existing public settings and operational-management authority; recent MFA retained |
| `audit.read` | Activity history |

Existing role assignments remain: content manager authors, doctor-role reviewer reviews, super admin publishes. Super admin is **not** silently given authoring authority. Organization/branch scope and existing active session/MFA/onboarding checks run at the database boundary. Private tables have RLS and no direct application-role writes. Old CMS/policy writer grants are closed so obsolete API routes cannot bypass revisions. Sealed audit events retain actor, scope, timestamp and resource; content event names include revision/version references. Review references remain private revision metadata. No ordinary editor can erase audit records. Existing API denial logging is reused; direct raised SQL denials retain the existing rollback limitation.

## 18. Database/RPC/storage changes

Append-only migrations **040** and **041** add private revisions, asset registry/usage, supported serializers/validators, scoped dashboard/save/transition/upload/access RPCs and the private derivative bucket; strengthen public content/settings projection and wrap existing policies with optimistic concurrency. Earlier migrations and published legacy data remain. No new role grant, auth replacement, clinical schema change or hosted application occurred. Shared pure public media types/projection now live in `packages/types/public-media.ts`; the website import remains a compatibility re-export.

## 19. Development draft-import status

`node --experimental-strip-types scripts/import-website-drafts.cjs` defaults to a write-free dry run. Explicit `--apply-local` is restricted by the adapter to the marked, owned disposable PostgreSQL cluster; it cannot target hosted/application credentials. It created **four drafts** and a repeat run skipped all four. The canonical slugs, distinct dates and three video references are retained. Only whitelisted titles/short public summaries, publisher, links and date descriptions are copied. No full manifest, private evidence path, source/release ID, hash, approval flag, asset bytes or operational doctor mapping enters the documents. Prison coverage stays provisional. Ordinary authoring subsequently uses forms; this is not automatic production seeding.

## 20. Files created or modified

Main additions: `apps/portal/features/website/`, scoped `app/website-management.css`, `lib/server/website*.ts`, asset upload/private/public routes, migrations 040/041, shared types/validation, CMS database/UI/integration/import scripts and focused tests. Integration changes: existing portal workspace/product/settings/policy/API dispatch; public website approved media, homepage, contact/footer, metadata, image delivery/cache guard and shared media compatibility import. Portal adds pinned Sharp 0.35.5; workspace exports/lockfile updated. Earlier dirty work and Phase 1–6 evidence are preserved.

## 21. Remaining owner verification

Existing RM-PR-001–043 remain open/unchanged. Actual principal operational ID (034), qualifications/registration/experience, fee conflict (₹600 owner report versus ₹500 board; emergency ₹1000), schedules/emergency/facility claims, controlled contacts/location, portrait/premises photos, media rights/privacy/institutional permission, prison-report reconciliation, clinical/Hindi copy and legal policies remain subject to their existing evidence checks. None was promoted by CMS implementation or test fixtures.

## 22. Pre-release checklist updates

Added Phase 7 notes to the existing `docs/RELEASE-AND-SERVICES.md`, mapping runtime CMS/storage and publication acceptance to RM-PR-027/028/032/033/035/039/043. No duplicate checklist or new approval status/date. Required acceptance includes development migration deployment, three actual authorized staff identities, real private Storage delivery/revocation, approved content/source review and hosted configuration verification.

## 23. Essential validation results

- **Actual PostgreSQL 18:** fresh baseline migrations 001–039 plus 040/041 applied; **19** workflow/security groups pass, including independent publication, stale writes, protected snapshots, legacy/direct write denial, actual RLS access denial, private assets/revocation, policy immutability and operational-table counts unchanged. Auth and Storage **table-shape shims** support the tests; they are not running Supabase Auth/Storage services.
- **Actual client UI + actual SQL RPCs over fixture transport:** **8** checks, **13** screenshots, no browser errors. This proves interaction with the real SQL state machine, not provider authentication.
- **Actual Next website in published mode + actual SQL over allowlisted anonymous REST fixture:** **6** checks; featured selection, canonical archive, Hindi/metadata, protected snapshot, unpublish and asset withholding. Three additional screenshots. All synthetic integration stories are unpublished afterward.
- **16** targeted unit/contract tests pass, including existing identity/homepage/media isolation and new URL/schema/real raster decoder checks.
- Portal and website typechecks pass. Targeted lint passes with no source warnings/errors; the repository Next lint configuration emits its existing missing Pages-directory notice.
- Isolated portal and website production builds pass. Final website production isolation: **20** HTTP checks, **17** client bundles, **12** traces, zero private catalogue trace dependencies. Runtime delivery has additional 404/no-store coverage.
- Frozen content validator passes: 43 hospital fields, 21 doctor fields, four canonical dossiers, six timeline items, 32 sources, 43 release checks, 92 local asset hashes and all existing source/runtime image baselines retained.

Detailed machine-readable results are under `review/website-phase7/`. These checks are focused Phase 7 validation, not comprehensive platform regression or hosted/provider certification.

## 24. Screenshot locations

See `review/website-phase7/README.md`: 01 overview; 02 hospital editor; 03 homepage bilingual editor; 04 media list; 05 structured bilingual story; 06 videos; 07 private library; 08 approval queue; 09 private Hindi preview; 10/11 synthetic publish/unpublish; 12 empty state; 13 mobile; 14 published homepage media; 15 published Hindi story; 16 unpublished story. Production-unavailable capture is separate. Captures contain no clinical records, consent evidence or private source photographs.

## 25. Known limitations and assumptions

Configured application backend migration and real Supabase Auth/Storage acceptance remain outstanding. No local Supabase stack was available; the disposable native PostgreSQL uses explicit fixture identities/table shapes. Runtime upload is implemented but provider-backed upload/retrieval is unverified. Search/pagination are bounded to 500 latest loaded records, not a large-site server-search project. Private preview is a safe content preview. Existing immutable policy history, static approved assets and local showcase behavior remain. No generic website builder, audio hosting or automatic rights/credential verification was added.

Decisions made without additional owner guidance: reuse existing permission separation rather than grant super-admin authoring; use a private WebP derivative bucket rather than clinical storage; require both languages for non-article publication; conservative approval reset on every save; bounded lists; explicit local-only draft importer; preserve the existing persistent keyboard stop mechanism and the owner's no-visible-Pause preference. No real operational configuration or credential/provider was changed/accessed.

## 26. Readiness for Phase 8

The repository CMS implementation is available for owner review. Resolve the development backend/Storage acceptance dependency and remaining evidence/identity approvals before treating it as a fully accepted operational CMS. **No actual hospital content was published, no operational hospital setting changed, no hosted backend/provider was accessed and nothing was deployed.** Phase 8 was not started.
