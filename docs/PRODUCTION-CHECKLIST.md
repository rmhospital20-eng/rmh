# Production checklist: every place to enter real details

Nothing on the live website or portal is hard-coded about the hospital. The code only shows what is **published in the
database** (settings, CMS content, doctors, policies) plus provider credentials from environment variables. This list
is the complete set of places an owner or administrator has to fill in before real patients use the system.

Legend: **Who** = Owner (hospital owner/principal doctor), Admin (portal super admin), Dev (deployment owner).
Tick a row only when the real value is in place **and** you have seen it on the live site.

Related: [release lanes and the RM-PR verification register](RELEASE-AND-SERVICES.md#website-identity-and-content-pre-release-verification),
[integration activation guide](website-content/phase-8-activation-guide.md), [handover](CURRENT-HANDOVER.md).

## 0. What the local preview already contains (never copy it to production)

The disposable local stack was filled by `scripts/seed-local-preview.cjs` and `scripts/import-website-drafts.cjs`
(local only, they refuse any other database). It uses only owner-supplied facts: name, Rauza Road address, +91 78705
96004, 10:00-16:00 consultation with Saturday closed, 24-hour emergency, Dr. Ambedkar Ranjan with MBBS, MD (Medicine),
PGDGM. It deliberately has **no** public email, registration number, legal operator or privacy/processor text. The
imported pages, services, facilities and 25 health guides are drafts that **you must read and approve in the portal**
(section 6). Health guides no longer print a "Clinical review" name on the page. The database still records who reviewed and
released every guide and refuses to publish one without a reviewer, so real reviews must still happen (locally the
reviewer is a stand-in account, "RM Hospital review desk").

## 1. Hosted Supabase (staging first, then production)

| Done | Item | Where | Who |
| --- | --- | --- | --- |
| [ ] | Apply migrations 001-048 in order (append-only, never edit) | `supabase/migrations`, then run `supabase/tests/verify_*.sql` | Dev |
| [ ] | Create the hospital organization, branch `MAIN`, super admin, doctor, reception: replace every `REPLACE_*` value | `supabase/setup/01_provision_hospital.sql` | Admin |
| [ ] | Attest staff, enrol TOTP authenticator for every staff account | `supabase/setup/02_attest_staff.sql`, portal login | Admin |
| [ ] | Confirm the authenticator requirement is ON: `select organization_id, mfa_required from hms.security_policy;` must show `true` (or no row) for the hospital. It is off only in the local preview (`seed-local-preview.cjs`). | Supabase SQL editor | Dev |
| [ ] | Confirm private storage bucket `hms-website-media` exists and is not public | Supabase dashboard > Storage | Dev |
| [ ] | Auth: real SMS provider for patient OTP, CAPTCHA, rate limits, redirect URLs for the real domains | Supabase dashboard > Authentication | Dev |
| [ ] | Backups/point-in-time recovery on for production | Supabase dashboard | Dev |

## 2. Public hospital information

Portal > **Admin > Public hospital information** (or Website Management > Hospital information). Saved as a draft,
submitted, approved by a second person, published by a third (cms.review / cms.publish).

| Done | Field | Local preview value | Action |
| --- | --- | --- | --- |
| [ ] | Name, short name, Hindi name | RAJNISH MEMORIAL HOSPITAL / RM Hospital / रजनीश मेमोरियल हॉस्पिटल | Confirm spelling (RM-PR-001) |
| [ ] | Address, landmark, city, district, state, PIN | Patel Complex, Rauza Road, near Ishwar Chandra Vidyasagar School, Sasaram, Rohtas, Bihar 821115 | Confirm exact premises and PIN (RM-PR-002, 003) |
| [ ] | Phone, appointment phone | +91 78705 96004 / not set | Confirm by calling it; add a separate appointment number if wanted (RM-PR-004, 005) |
| [ ] | WhatsApp (drives the floating green button) | +91 78705 96004 | Confirm the number is on WhatsApp; leave empty to hide the button (RM-PR-006) |
| [ ] | **Public email** | not set | **Required to publish.** Use a monitored hospital mailbox on your own domain (RM-PR-007) |
| [ ] | **Privacy email** | not set | **Required to publish** |
| [ ] | Legal operator | not set | **Required to publish.** Exact registered legal name (RM-PR-011) |
| [ ] | Grievance contact | Hospital reception: +91 78705 96004 | Replace with the named grievance officer/contact |
| [ ] | Processor summary, retention summary | not set | **Required to publish.** Legal/privacy review text (who processes data, how long it is kept) |
| [ ] | Hours | Consultation 10:00 AM to 4:00 PM, closed on Saturdays. Emergency service available 24 hours. | Confirm days including Sunday and holidays (RM-PR-020, 021) |
| [ ] | Arrival instructions | Short Rauza Road text | Confirm entrance and parking directions |
| [ ] | Map query | Hospital name + address | Check the Google map shows the right entrance (RM-PR-009) |
| [ ] | Description | One sentence from owner facts | Approve wording |
| [ ] | Facebook, YouTube, Instagram URLs | not set | Add only real accounts |
| [ ] | Google Search Console verification token | not set | Add after the domain exists |

The local preview wrote the settings directly into the database to skip these required fields. The real portal
refuses to publish until the "Required" rows above are filled.

## 3. Policies

Portal > **Admin > Policy management**. The repository ships templates (`packages/types/policies.ts`, version 3B-1) that
say legal approval is required. They must be reviewed by a lawyer, then published through draft, approval, publish.

| Done | Item | Who |
| --- | --- | --- |
| [ ] | Privacy policy and privacy notice (English and Hindi) | Owner + legal |
| [ ] | Terms and conditions | Owner + legal |
| [ ] | Cancellation and refund policy, and Admin > **Cancellation policy** numbers (cut-off hours, late fee) | Owner + billing |
| [ ] | Set `HMS_NOTICE_VERSION` and `HMS_NOTICE_URL` in the portal to the published privacy version and its public URL | Dev |
| [ ] | Without all three policies published the whole site reports "not launch ready" | Admin |

## 4. Doctors and booking

Portal > **Admin > Doctor profiles** and **Scheduling & capacity**.

| Done | Item | Notes |
| --- | --- | --- |
| [ ] | Dr. Ambedkar Ranjan's real doctor record linked to his staff login, slug `dr-ambedkar-ranjan`, branch assigned | Do not create a second record (RM-PR-034) |
| [ ] | Medical registration number and council | Local preview leaves it empty: add the real one (RM-PR-013) |
| [ ] | Qualifications, experience, languages, clinical interests | Confirm against documents; the bio draft only says principal doctor and owner |
| [ ] | **Consultation fee**: the printed fee board says Rs 500, the owner chat says Rs 600 | Decide one value (RM-PR-018). Local preview uses Rs 500 |
| [ ] | Weekly schedule, slot length, leave, holidays, Saturday closed | Scheduling & capacity |
| [ ] | Mark profile verified and published; enable booking and online payment only after payments are tested | Doctor profiles, hospital settings |
| [ ] | Remove or unpublish any other test doctor | Doctor profiles |

## 5. Website content (Website Management in the portal)

The importer produced these drafts. In production, open each, read it, edit if needed, then submit, have a second person
approve, and a third publish. By default the content manager, reviewer (doctor) and publisher (super admin) must be different people. If the hospital is too small for that, the database owner can set `hms.security_policy.separate_duties = false` (migration 047); each step still needs its own permission.

| Done | Content | Slug / where | Check |
| --- | --- | --- | --- |
| [ ] | Homepage intro | page `home-hero` | Wording, plus hero image slot `home-hero` |
| [ ] | About | page `about` | The imported text is two sentences; add mission, history and leadership only from verified facts. Image slot `about-hero` |
| [ ] | Principal doctor pointer | page `principal-doctor` (body is the doctor URL) | Needs the real published doctor |
| [ ] | Doctor biography | page `doctor-dr-ambedkar-ranjan` | Doctor must approve; qualifications and registration evidence |
| [ ] | Facilities page and 5 cards (ECG, PFT, oxygen, nebulisation, emergency) | pages `facilities`, `facility-*` | Confirm each is currently available (taken from the printed letterhead) |
| [ ] | 4 services (General medicine, Care for older adults, Emergency care, ECG and lung function tests) | Website Management > Medical services | Confirm scope of care; add other departments only when real |
| [ ] | 25 health guides | Website Management > Health Library, slugs `article-*` | **Clinical review by a named doctor for every guide**, check sources, add Hindi bodies (only titles and summaries are translated), replace or approve the AI illustrations |
| [ ] | 4 media stories (radio, March 2023 camp, 2022 coverage, prison camp) | Website Management > Media & Community | Each needs permission, privacy, consent and institutional checks, the provisional prison story needs reconciliation (RM-PR-043); the local run recorded these checks as "owner-approved" only |
| [ ] | FAQ, booking guide, patient information | built into the site | Already shown by default; add CMS FAQ entries only if you want to override |
| [ ] | Announcements, camps, events | Website Management > Announcements | Optional |

### Photographs to supply (none exist in the repository)

Upload in Website Management > **Media library** (category and Hindi/English description required), have it reviewed
and released by two other people, then attach in the matching content item.

| Done | Photo | Slot | Rules |
| --- | --- | --- | --- |
| [ ] | Dr. Ambedkar Ranjan portrait | `doctor-dr-ambedkar-ranjan` (shows on his profile and the doctor list card) | His written permission; never a generated image |
| [ ] | Hospital exterior / entrance | `home-hero` | Real photo, no identifiable patients |
| [ ] | Reception / interior | `about-hero` | Same |
| [ ] | Facilities | `facilities-hero`, `facilities-content`, `home-facilities` | Same |
| [ ] | Service photos (optional) | `service-<slug>` | Each image can be used on one page only |
| [ ] | Camp / newspaper images (optional) | media story fields | Permission of every identifiable person and publisher |

## 6. Environment variables (names only; set in the Vercel project, never in git)

**Website project** (`apps/website`, no secrets allowed here)

| Done | Variable | Value |
| --- | --- | --- |
| [ ] | `NEXT_PUBLIC_WEBSITE_URL`, `NEXT_PUBLIC_PORTAL_URL` | The real https domains |
| [ ] | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Production project public values |
| [ ] | `HMS_ORGANIZATION_SLUG` | The organization slug created in section 1 |
| [ ] | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key (callback form) |

**Portal project** (`apps/portal`)

| Done | Variable | Secret | Purpose |
| --- | --- | --- | --- |
| [ ] | `NEXT_PUBLIC_PORTAL_URL`, `NEXT_PUBLIC_WEBSITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `HMS_ORGANIZATION_SLUG` | no | Same values as the website |
| [ ] | `NEXT_PUBLIC_HOSPITAL_NAME` | no | Name in the portal header (falls back to RAJNISH MEMORIAL HOSPITAL) |
| [ ] | `SUPABASE_SERVICE_ROLE_KEY` | **yes** | Server only |
| [ ] | `HMS_NOTICE_VERSION`, `HMS_NOTICE_URL` | no | Published privacy version and URL |
| [ ] | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `HMS_CALLBACK_TURNSTILE_SECRET` | secret on the second | Callback form and login captcha |
| [ ] | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **yes** | Payments. Use `rzp_test_` on staging, live keys only in production |
| [ ] | `RESEND_API_KEY`, `HMS_FROM_EMAIL` | key secret | Email, sender must be a verified domain |
| [ ] | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | **yes** | SMS notifications |
| [ ] | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION`, `HMS_WA_TEMPLATE_MAP`, `HMS_WA_LANGUAGE_MAP`, `HMS_WA_LANGUAGE` | token secret | Automated WhatsApp messages (the floating chat button does not need these) |
| [ ] | `HMS_PRIVATE_SCANNER_URL`, `HMS_PRIVATE_SCANNER_TOKEN` | token secret | Clinical document scanning |
| [ ] | `CRON_SECRET` | **yes** | Scheduler for `/api/internal/maintenance` |

Do not set `HMS_LOCAL_PREVIEW` in any hosted project (it is a local tooling switch). A channel switches itself on
when its credentials exist; leave them out until you have tested that provider.

## 7. Domains, SEO and branding

| Done | Item | Where |
| --- | --- | --- |
| [ ] | Attach custom domains to both Vercel projects and set the canonical website URL | Vercel, DNS |
| [ ] | Indexing turns on by itself only on the production deployment once the database says launch ready; verify `robots.txt` and `sitemap.xml` after launch | Website |
| [ ] | Search Console token in Public hospital information, then submit the sitemap | Search Console |
| [ ] | Check logo, favicons, social preview image and PWA icons are the approved ones | `apps/website/public/branding`, `apps/portal/public/branding` |
| [ ] | Google Maps embed shows the right entrance (CSP already allows it) | Contact page |

## 8. Legal and identity evidence

| Done | Item | Who |
| --- | --- | --- |
| [ ] | Hospital registration, licences, certifications, legal operator (RM-PR-011) | Owner |
| [ ] | Doctor degree and medical council registration (RM-PR-013, 014) | Doctor |
| [ ] | Establishment year, or omit it (RM-PR-010) | Owner |
| [ ] | Permission for every named person, photo, video and newspaper clipping used | Owner |

## 9. Launch sequence

1. Fill sections 1-5 on **staging**, publish, and read every page in English and Hindi on a phone and a desktop.
2. Run the Post-deploy smoke workflow and the staging acceptance list in [CURRENT-HANDOVER.md](CURRENT-HANDOVER.md).
3. Test payments with Razorpay **test** keys and one real controlled SMS/email recipient before enabling live keys.
4. Back up production, apply migrations, repeat sections 1-5 in the production project, then promote `staging` to `main` as described in [RELEASE-AND-SERVICES.md](RELEASE-AND-SERVICES.md).
5. After launch: place a test booking end to end, confirm the WhatsApp button opens the right chat, and check the sitemap is served.
6. Not carried over: the fixture accounts (`@qa.example.test`), `tests/db`, the two local preview scripts and the `review/` folder.

## 10. Known gaps that are not data

- No error tracking or log aggregation yet (see CURRENT-HANDOVER open items); only Vercel logs.
- `pnpm test:db` and the live Playwright suite need the disposable stack and must be run before release.
