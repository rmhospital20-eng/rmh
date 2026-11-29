# Phase 3B — local implementation

Status: development implementation; **not a production approval**. No commit, push, merge, deployment, hosted database access or real provider activation. Existing local changes and migrations 001–033 were retained.

## Implemented

- One operational public website reads narrow published CMS/catalog/settings RPCs. Homepage, doctor search, profiles, services/departments, About, facilities, contact/directions, callback entry, patient information, booking guide, FAQs, article categories/details/related articles, announcements and error states share the navy/teal design system. Missing hospital facts produce honest unavailable states. Demo mode now requires an explicit non-production opt-in.
- Doctor management has its own workspace instead of mapping `/admin/doctors` to the staff list. It supports profile creation against an existing independently provisioned identity, professional information, department, fee, verification, preview, publication and deactivation; scheduling/capacity/leave reuse Phase 2. Navigation is deduplicated by route identity; distinct doctor records are not merged by name.
- Booking uses current doctors, hospital timezone, a month calendar of actual available dates, grouped real slots, availability refresh, mobile verification, existing patient identity, exact/estimated birth information, optional email, separate privacy/terms/cancellation acknowledgements and a desktop/mobile summary. Backend fee, slot, hold, payment and cancellation rules remain authoritative. Confirmation and printing use persisted booking status. Family booking requires an explicit custodian-verified, expiring, revocable **booking-only** grant; it never links ownership or grants medical-record access.
- Complete original English/Hindi privacy, terms and refund documents are in `packages/types/policies.ts`. Public legal pages have contents, anchors, version/effective/update metadata, contact requirements, print layouts, related policies and published history. Local unapproved copies are identified as review copies; production never substitutes a draft for an approved policy. Draft → review → approval → publication requires separate authorised people and a recorded legal/hospital approval reference. Published versions are immutable. Privacy publication also populates the existing notice infrastructure. Booking records the exact three document IDs and numerical cancellation-policy version. Optional marketing remains separate.
- Staff workspaces now use the bilingual UI adapter; static controls/headings have translation wrappers and an expanded reviewed Hindi dictionary. Clinical text, names and prescriptions remain untouched. Patient overview, notification centre/read state, released clinical letters and existing records/billing/privacy/preference screens are connected. A restricted custodian workspace exposes existing pre-visit, renewal, correction and revocation operations.
- Treating clinicians can issue immutable, explicitly released consultation summaries and referral letters with branded print layouts. Existing financial, prescription and operational documents remain in use. Booking printing selects one appointment.
- Branch/department settings, bilingual editorial metadata, article author/reviewer/dates, approved media provenance/placement fields, hospital public settings and integration readiness screens were added. Published content is read without a stale fetch cache. Media requires an approved local file and unique placement; no unrelated portrait is assigned to an actual doctor.
- Waiting-room screens use a hashed, branch-scoped, expiring/revocable credential exchanged into an HttpOnly cookie. They expose tokens, doctor/room and queue state only, without a receptionist session. The portal PWA retains its workforce-only scope, network-only private data and offline fallback; updates require an explicit reload action.
- `/en` and `/hi` public URLs, server language handling, reciprocal canonical/hreflang metadata, dynamic launch-gated sitemap/robots, approved Hospital data and a configuration slot for Search Console are provided. Conversion events contain only a fixed event name and language; no analytics provider or network transmission is activated.

## Database and local use

New migrations: **034–039** (public product/policies; booking/directory/display; clinical documents/identity; family booking; media/structure; patient notifications). New RPCs use the `hms_product_*` prefix. Portal additions use `/api/v1` public/booking/identity routes, `/api/v2/product/*`, patient notification/letter routes and `/api/display`.

For an isolated synthetic development instance:

```sh
node scripts/phase3b-local.cjs --start
node scripts/phase3b-synthetic.cjs
node scripts/phase3b-local.cjs --website
node scripts/phase3b-local.cjs --portal
```

Website/portal: localhost **3600/3601**; isolated Supabase: **56321/56322**. The scripts do not reset existing databases, read/use hosted credentials, or stop existing 3000/3001 servers. Synthetic identities/policies are explicitly labelled, are not legal approval, and belong only to this stack. Test phone: `+919000000001`, local SMS code: `123456`; actual local Auth verification still runs. Real online payments, messaging, callback delivery, scanners and schedulers remain disabled/unconfigured. Use `--website --build` or `--portal --build` for an isolated essential build.

## Verification and approval gate

Passed: basic monorepo typecheck; both application production builds; additive migrations on the isolated local stack; 14 public HTTP routes, Hindi legal server rendering and booking route; synthetic OTP, published directory/policies, real dates/slots, database-confirmed self-booking, authorised booking list, reference-preserving reschedule and cancellation. Patient notification feed, absent family grants and unpaired display states were checked. Full regression, security, load and Playwright suites were not run.

Visual inspection was **not performed**: Computer Use stopped because it could not confidently determine Chrome's current URL on Windows. New staff publication/custodian workflows, delegated booking, signed clinical letters, PWA installation/update and online payment/refund provider states still need feature/browser verification in the later testing phase.

Required owner inputs: legal operator/address/contact/hours, privacy/grievance contacts, processor/storage/retention arrangements, approved bilingual policy text/effective dates and genuine legal approval references; verified clinicians/credentials/fees; approved services/articles and licensed genuine photography; operational/financial approvals and infrastructure/provider setup. Public indexing and booking remain gated by published requirements.

Genuinely unfinished: complete Hindi coverage of every legacy staff explanation/error; a first-class public-media upload interface (approved files are supplied to the asset directory and registered in CMS); medical-record delegation beyond booking-only authority; fully synthetic online gateway checkout; backend pagination beyond existing capped legacy staff lists. Delegated rescheduling and billing copies remain reception-assisted. These are not represented as complete. Phase 3B therefore remains at a **local review gate**, not a claim that every requested product capability is finished.

## Focused research and policy review

Design references: [Apollo](https://www.apollohospitals.com/), [booking](https://www.apollohospitals.com/book-doctor-appointment/india), [Manipal](https://www.manipalhospitals.com/), [Max](https://www.maxhealthcare.in/), [NHS components](https://service-manual.nhs.uk/design-system/components), [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Requested policy URLs were inspected where accessible; Manipal returned 403. No proprietary design, photograph or legal wording was copied.

Legal review sources: [DPDP Act](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf), [commencement notification](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf), [2025 Rules](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf), [corrigendum](https://www.meity.gov.in/static/uploads/2025/12/3c7ebbae0e5456f493f486e6845df86b.pdf), [November 2026 official update](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2336151&lang=1&reg=3), [2011 transitional rules](https://www.sebi.gov.in/sebi_data/attachdocs/may-2025/1747395005770_790.pdf), [NMC medical ethics](https://nmc.org.in/page/rules-regulations-rules-regulations-of-erstwhile-mci-code-of-medical-ethics-regulations-2002). The legal reviewer must also verify subsequent applicable instruments, including the 2026 Removal of Difficulties Order; the official Gazette download timed out during this implementation. No universal statutory retention period is invented.

[Razorpay's current normal-refund documentation](https://razorpay.com/docs/payments/refunds/normal) distinguishes 3–5 working days of provider processing and a further 5–7 working days for bank credit; hospital review precedes initiation and no credit date is guaranteed. [Google's localized-page guidance](https://developers.google.com/search/docs/specialty/international/localized-versions) informed language URLs/annotations. Search Console, analytics and external integrations still require infrastructure approval.
