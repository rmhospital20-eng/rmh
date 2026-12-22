# Hospital Management System (OPD-first)

RAJNISH MEMORIAL HOSPITAL (RM Hospital), Sasaram, Bihar: a public bilingual (English / Hindi) website plus a separate HMS portal for patients, doctors, reception/billing staff and administrators. One database, two Next.js apps, no always-on servers.

> **Status: local and staging development only.** Never connect real clinical records or live payments until verification is complete. Start with [docs/CURRENT-HANDOVER.md](docs/CURRENT-HANDOVER.md), and use [docs/PRODUCTION-CHECKLIST.md](docs/PRODUCTION-CHECKLIST.md) for every value, photo, setting and key that must be supplied before launch.

## Contents

1. [Tech stack](#1-tech-stack)
2. [System architecture](#2-system-architecture)
3. [Repository layout](#3-repository-layout)
4. [Users and roles](#4-users-and-roles)
5. [How it works: main flows](#5-how-it-works-main-flows)
6. [Security model](#6-security-model)
7. [Environment variables](#7-environment-variables)
8. [Run it locally](#8-run-it-locally)
9. [Testing and verification](#9-testing-and-verification)
10. [Releases and environments](#10-releases-and-environments)
11. [Documentation map](#11-documentation-map)

---

## 1. Tech stack

| Layer              | Technology                                                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo           | pnpm 10.11 workspaces + Turborepo; Node 22; TypeScript 5.9                                                                                      |
| Frontend           | Next.js 16 (App Router, proxy middleware) and React 19, two separate apps                                                                       |
| Database and auth  | Supabase: PostgreSQL, Auth (phone OTP for patients, email + password + TOTP for staff), private Storage, Row Level Security                      |
| API surface        | Next.js route handlers in the portal (`/api/v1`, `/v2`, `/v3`, `/api/public`, `/api/internal`) that call `SECURITY DEFINER` Postgres RPCs (`hms_*`) |
| Validation         | zod (`packages/validation`), shared TypeScript contracts (`packages/types`)                                                                     |
| UI                 | Shared package `@hms/ui` (brand, locale/bilingual strings, styles); plain CSS per app                                                           |
| Payments           | Razorpay (server-created orders, HMAC-verified webhook, refunds); test keys everywhere except production                                         |
| Notifications      | Resend (email), Twilio (SMS), Meta WhatsApp Cloud API (approved templates only); each channel activates when its credentials exist              |
| Anti-abuse         | Cloudflare Turnstile on callback form, OTP and recovery                                                                                         |
| Documents          | Private Supabase bucket `hms-private-documents` (PDF/PNG/JPEG), malware scan before storage, 60-second signed URLs. Staff-scanned prescriptions can go to a private Backblaze B2 bucket instead (opt-in, `HMS_B2_*`, portal only); the portal streams them after its own access check |
| Website media      | Private bucket `hms-website-media`; images converted to WebP with `sharp`, served only through a controlled route after approval                |
| PWA                | Portal only: installable sign-in and staff workspaces (`/login`, `/doctor`, `/staff`, `/admin`), no clinical offline caching                     |
| Tests              | Playwright (UI/access), Node test runner (contracts, static security), SQL verification scripts, DB suites against a disposable local Supabase |
| CI/CD              | GitHub Actions (`ci-ok` gate, DB tests, security, post-deploy smoke, staging-to-main promotion); Vercel (4 projects); Supabase (2 projects)       |

## 2. System architecture

```mermaid
flowchart LR
  V[Visitor / patient browser]
  S[Staff browser<br/>installed PWA]
  subgraph Vercel
    W[Website<br/>apps/website<br/>public, no secrets]
    P[Portal<br/>apps/portal<br/>auth, booking, workspaces, APIs]
  end
  subgraph Supabase
    DB[(Postgres<br/>RLS + hms_* RPCs)]
    A[Auth]
    ST[(Private Storage)]
  end
  RZ[Razorpay]
  N[Resend / Twilio /<br/>WhatsApp]
  T[Turnstile]
  SC[Document scanner]

  V --> W
  W -- "read published content<br/>(anon RPCs)" --> DB
  W -- "callback request<br/>POST /api/public/inquiry" --> P
  W -- "Book / Manage / Sign in links" --> P
  V --> P
  S --> P
  P --> A
  P -- "RPCs as the signed-in user" --> DB
  P -- "service role, server only" --> DB
  P --> ST
  P --> RZ
  RZ -- "signed webhook" --> P
  P --> N
  P --> T
  P --> SC
  CRON[Scheduled caller<br/>GitHub Actions / Vercel Cron] -- "Bearer CRON_SECRET" --> P
```

Principles that shape everything else:

- **Two apps, one database.** The website is public and read-only: no secrets, no clinical data. The portal holds every server secret and every write path. The apps never import each other; they only share `packages/*` and the database.
- **The database is the final authority.** Browser roles have no table grants. All access goes through `public.hms_*` RPCs that check the caller's role, permission, assignment, branch and MFA level inside Postgres, with RLS on every `hms.*` table. The route handlers add input validation and origin checks but are not the only line of defence.
- **Published projections only for the public.** The website reads `hms_public_content`, `hms_public_settings`, `hms_public_policies` and `hms_catalog`. Content is invisible until it has been authored, reviewed and published (by different people unless the hospital's `separate_duties` policy is off).
- **No demo mode, no feature env flags, single branch.** Availability follows credentials, the hospital's database launch settings and the user's role. The hospital has one branch, fixed as `MAIN` in `@hms/types`.
- **Append-only, backward-compatible migrations** (currently 47) so the database can ship on its own lane.

## 3. Repository layout

```text
apps/website/            Public site: home, about, doctors, services, facilities, media & community,
                         health library, contact, policies, callback form, floating WhatsApp.
                         Bilingual routes (/en, /hi). Content comes only from the database.
apps/portal/             Auth and role workspaces, booking, payments, API route handlers, PWA.
  app/[role]/...           doctor | staff | admin workspaces (gated by role in the page and in SQL)
  app/api/v1|v2|v3         catalog, booking, payments, staff, clinical, documents, reports, ...
  app/api/public/inquiry   website callback form target (CORS limited to the website origin)
  app/api/internal/maintenance   scheduled jobs (CRON_SECRET only)
  features/live/           workspace UI (reception, OPD, billing, clinical, admin, privacy, CMS ...)
  lib/server/              Supabase clients, Razorpay, notifications, refunds, website assets
packages/ui/             Brand, locale/bilingual strings, shared styles and components
packages/types/          Shared contracts (roles, website content, policies, public media)
packages/validation/     Shared zod validation (incl. website content rules)
packages/core|config|database/   Notes and small domain modules (notifications, payments)
supabase/migrations/     47 ordered, append-only migrations
supabase/setup/          01 provision hospital, 02 attest staff, 03 incident suspend
supabase/tests/          SQL verification scripts (verify_*.sql)
tests/                   Playwright specs, contract and static-security tests, DB suites (tests/db)
scripts/                 CI helpers, smoke test, local preview seed, CMS content importer
docs/                    Handover, release lanes, API, checklists, website content evidence
.github/workflows/       ci, db-tests, security, post-deploy-smoke, promote
```

## 4. Users and roles

There are two kinds of principal: **patients** (no workforce membership) and **workforce users** (a membership plus one or more roles in the hospital's single branch).

### Sign-in methods

| Principal | Credential                                                                       | Lands on                                     |
| --------- | -------------------------------------------------------------------------------- | -------------------------------------------- |
| Visitor   | none                                                                             | Website; may request a callback (Turnstile)  |
| Patient   | Mobile number + SMS OTP (with CAPTCHA); optional email                           | `/book`, `/my-bookings`, `/patient`          |
| Staff     | Invited by an administrator; email + password, then **TOTP authenticator (AAL2)** unless the hospital's `mfa_required` policy is off (local preview, and staging while the authenticator is not built into the rollout; with it off, new staff are onboarded with the confirmation code only, migration 048) | `/staff`, `/doctor` or `/admin` by role      |
| System    | `CRON_SECRET` bearer, Razorpay webhook signature, scanner token                  | Machine endpoints only                       |

### Roles and what they can do

Permission keys below are the live contents of `hms.role_permissions` (the authoritative source is the migrations).

| Role (portal area)                 | Who                            | Main screens                                                                                                                                      | Permissions                                                                                                                                                                                            |
| ---------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Visitor** (public)               | Anyone                         | Website pages, callback request                                                                                                                   | Published projections only                                                                                                                                                                             |
| **Patient**                        | Self-registered adult          | Book a slot, pay, My bookings, cancel/reschedule, records, letters, notifications, family grants, privacy center                                  | Own data only (scoped by `auth.uid()` inside each RPC); one account per organization                                                                                                                   |
| **Receptionist** (`/staff`)        | Front desk                     | Reception desk, OPD queue, waiting room, patient registration/edit, walk-in booking, check-in, prescription register, inquiries                   | `appointments.read/create/checkin`, `patients.register`, `patients.demographics.read`, `prescriptions.archive`                                                                                         |
| **Billing** (`/staff`)             | Cashier / accounts             | Billing and payments, invoices, registers, reconciliation, paid transfers                                                                         | `billing.read/close`, `payments.collect`, `payments.reverse.request`, `invoices.adjust`, `transfers.approve`                                                                                           |
| **Nurse** (`/staff`)               | Nursing staff                  | Assigned appointments                                                                                                                             | `appointments.assigned.read`                                                                                                                                                                           |
| **Content manager** (`/staff`)     | Website editor                 | CMS: write drafts, upload media, policy drafts                                                                                                    | `cms.manage`                                                                                                                                                                                           |
| **Doctor** (`/doctor`)             | Treating clinician             | OPD queue, consultation, clinical notes, prescriptions, patient history, leave, CMS **review**                                                    | `appointments.assigned.read`, `patients.assigned.read`, `clinical.assigned.read/write`, `prescriptions.issue`, `cms.review`. Only for patients with an active care assignment, and only at AAL2         |
| **Records custodian** (add-on)     | Designated person for privacy  | Records custodian and privacy screens                                                                                                             | `records.custodian`, `privacy.manage`                                                                                                                                                                  |
| **Super admin** (`/admin`)         | Hospital administrator         | Doctors, schedules, branches/departments, team and role management, hospital settings, finance settings, refunds, reports, audit, CMS **publish**, integrations | `users.manage`, `roles.manage`, `settings.manage`, `finance.settings`, `refunds.approve`, `payments.reverse.approve`, `discounts.approve`, `cms.publish`, `audit.read`, `privacy.manage`, billing, `appointments.read` |

Important consequences:

- **Super admin has no implicit clinical rights.** Clinical records require a care assignment, so administrators cannot read charts by virtue of their role.
- **Separation of duties for public content.** Website content, policies and media follow author (`cms.manage`, content manager), reviewer (`cms.review`, doctor) and publisher (`cms.publish`, super admin). By default the three must be different people and the database enforces this. The hospital policy `hms.security_policy.separate_duties` (migration 047, owner-only, audited) can relax that to allow one person to hold more than one step; each step still needs its own permission.
- **Doctors see assigned patients only.** History search needs an exact MRN, an active assignment and the same branch.
- The same person may hold several roles, but the portal page gates are per area: `/doctor` needs `doctor`; `/staff` needs receptionist, billing, nurse or content manager; `/admin` needs `super_admin`.

## 5. How it works: main flows

### 5.1 Patient booking and payment

```mermaid
sequenceDiagram
  autonumber
  actor Pt as Patient
  participant W as Website
  participant P as Portal
  participant DB as Supabase (RPCs)
  participant RZ as Razorpay
  Pt->>W: Browse doctors and services
  W->>DB: hms_catalog, hms_public_content (anon)
  Pt->>P: Book appointment (link to portal)
  P->>Pt: Sign in with mobile OTP (Turnstile)
  Pt->>P: Choose doctor and slot, accept current policy version
  P->>DB: hms_available_slots, then create booking (slot held under lock)
  P->>RZ: Create order (server-side, fee set by the server)
  Pt->>RZ: Pay
  RZ-->>P: Signed webhook (HMAC, idempotent by event id)
  P->>DB: hms_capture_payment (service role only)
  DB-->>Pt: Booking confirmed (BK reference), notification queued
```

Slots expire if unpaid. Payment status and appointment status are independent, and late or duplicate provider events are reconciled by the scheduled maintenance job.

### 5.2 Cancellation and refund

1. Patient opens `/manage-booking` (verified mobile + booking number + patient number or name).
2. The portal shows a quote: paid amount, late-cancellation deduction (from the policy version stored on the booking) and refundable amount.
3. Confirming re-checks status, policy, slot and amounts under locks, writes a cancellation ledger entry and releases the slot.
4. A refund is initiated automatically when Razorpay credentials exist (otherwise finance approves it manually with `refunds.approve`). Unknown provider outcomes are held for review, never blindly retried.

### 5.3 Day in the OPD

```mermaid
flowchart LR
  R[Reception: register patient,<br/>book or check in] --> Q[OPD queue / waiting-room display]
  Q --> D[Doctor: consultation, notes,<br/>vitals, diagnosis]
  D --> RX[Prescription issued<br/>immutable, can be superseded or voided]
  D --> DOC[Documents: scanned upload<br/>or paper copy]
  RX --> B[Billing: invoice, collect payment,<br/>register, reconcile]
  R --> B
  B --> AU[(Audit log)]
  D --> AU
```

Prescriptions and released clinical records are append-only versions. Reception sees administrative metadata only and can log handover or attach a paper copy; the assigned clinician verifies it.

### 5.4 Website content publishing (CMS)

```mermaid
flowchart LR
  A[Content manager<br/>cms.manage<br/>saves draft] --> S[Submit]
  S --> RV[Doctor<br/>cms.review<br/>approves]
  RV --> PB[Super admin<br/>cms.publish<br/>publishes]
  PB --> PUB[(hms_public_content)]
  PUB --> W[Website pages]
  AS[Media upload<br/>pending asset] --> AR[Review by a different user] --> AREL[Release by a third user] --> W
```

- Content is data in the database, not code. Each slot has one purpose: `home-hero`, `about`, `facilities-*`, `service-<slug>`, `article-<slug>` (health library) and `doctor-<slug>` (doctor card photo, bio).
- Validation rejects HTML, internal codes, private paths and fabricated claims; pages need Hindi title and body to publish.
- Hospital settings (address, phone, WhatsApp, hours, map) and the privacy, terms and refund policies use the same governed workflow. The site's `launchReady` flag requires published settings and all three policies.
- A guarded script can seed a disposable local database for previews: `scripts/seed-local-preview.cjs` and `scripts/import-website-drafts.cjs` (see [section 8](#8-run-it-locally)).

### 5.5 Notifications and background work

- Booking, reminder, cancellation and refund events are written to a queue and sent through email, SMS or WhatsApp when the channel is configured, the patient has opted in and the template is approved. Delivery outcomes are recorded as accepted, not "delivered".
- `GET /api/internal/maintenance` (bearer `CRON_SECRET`, 32+ characters, constant-time compare) runs notification delivery, payment reconciliation and policy refunds. It is meant to be called by a schedule (GitHub Actions or Vercel Cron).

### 5.6 Website to portal link

The website never writes patient data. "Book appointment", "Manage booking", "My bookings" and "Sign in" are links to `NEXT_PUBLIC_PORTAL_URL`. The only write is the callback form `POST /api/public/inquiry` with Turnstile, accepted only from the website origin.

## 6. Security model

Defence in depth, from the edge to the database:

1. **Edge** (`apps/portal/proxy.ts`): session refresh, `Cache-Control: private, no-store` on private pages. It is not an authorization layer.
2. **Page** (server components): role and membership checks, then redirect to `/login`.
3. **Route handlers**: origin check on writes, zod validation, authenticated Supabase client, then RPC. Only the Razorpay webhook is exempt from the origin check, and it requires a valid HMAC signature.
4. **SQL (final boundary)**: `hms_*` RPCs with explicit `GRANT EXECUTE`, role/permission/assignment/branch checks and AAL2 (authenticator) while `hms.security_policy.mfa_required` is on, RLS on every table, append-only and immutable clinical and audit data, no browser table grants.
5. **Storage**: private buckets; document downloads use a 60-second signed URL minted only after an access check, and every access is audited.

Other rules: the website never gets server secrets; `rzp_live_` keys are accepted only on the production deployment; staging sends no real notifications and holds only synthetic data; the disposable-stack guard in `tests/db/guard.cjs` refuses to run destructive tests against anything but the local test stack.

## 7. Environment variables

Names only; copy the `.env.local.example` file in each app and fill in values from your own Supabase project. Never commit real values.

| Group                                                                                                   | Website | Portal |
| ------------------------------------------------------------------------------------------------------- | :-----: | :----: |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `HMS_ORGANIZATION_SLUG`             |   yes   |  yes   |
| `NEXT_PUBLIC_PORTAL_URL` / `NEXT_PUBLIC_WEBSITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`                   |   yes   |  yes   |
| `HMS_NOTICE_VERSION`, `HMS_NOTICE_URL`, `HMS_CALLBACK_TURNSTILE_SECRET`                                  |   no    |  yes   |
| `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_ID/KEY_SECRET/WEBHOOK_SECRET`, `CRON_SECRET`                  | **never** |  yes   |
| `RESEND_API_KEY`, `HMS_FROM_EMAIL`, `TWILIO_*`, `WHATSAPP_*`, `HMS_WA_*`                                 | **never** |  yes   |
| `HMS_PRIVATE_SCANNER_URL`, `HMS_PRIVATE_SCANNER_TOKEN`                                                   | **never** |  yes   |

Hospital name, address, phones, hours and WhatsApp are **not** environment variables: they are entered in the portal (Public hospital information) and published through the review workflow. The complete per-project list, with secret flags, is in [docs/PRODUCTION-CHECKLIST.md](docs/PRODUCTION-CHECKLIST.md) and [docs/RELEASE-AND-SERVICES.md](docs/RELEASE-AND-SERVICES.md).

## 8. Run it locally

Requirements: Node 22, pnpm 10.11.0, and (for a database) Docker plus the Supabase CLI.

```sh
npm install -g pnpm@10.11.0
pnpm install
cp apps/website/.env.local.example apps/website/.env.local   # then fill in
cp apps/portal/.env.local.example apps/portal/.env.local     # then fill in
pnpm dev                                                     # website :3000, portal :3001
```

- Website: `http://localhost:3000` (English), `http://localhost:3000/hi` (Hindi). Portal: `http://localhost:3001/login`.
- Without Supabase configuration the apps show nothing and open no workspace; there is no demo mode.
- Use a **local** Supabase stack only. Hosted URLs are refused in local development, and the destructive test tooling refuses any non-disposable target.
- Apply `supabase/migrations/*` in filename order to a fresh project, then provision with `supabase/setup/01_provision_hospital.sql`. Run `supabase/tests/verify_*.sql`. Never apply `supabase/seed.sql` to a real hospital. Read [supabase/README.md](supabase/README.md).
- To fill a disposable local database with realistic public content and all 25 health guides: set `HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local` and `HMS_SUPABASE_WORKDIR`, then run `node scripts/seed-local-preview.cjs`, then `node scripts/import-website-drafts.cjs --apply-local --publish-local` (omit the flags for a dry run).
- The PWA needs `localhost` or HTTPS; it covers only `/login` and the staff workspaces.

## 9. Testing and verification

Run before calling work done:

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test:contracts      # website <-> portal <-> database contracts
pnpm test:security       # static security checks on routes and migrations
pnpm exec playwright install chromium   # once
pnpm test                # Playwright: access, PWA scope, public pages (desktop, tablet, mobile)
pnpm test:db             # DB suites on the disposable local stack: authorization matrix,
                         # concurrency, integrity, immutability, audit, finance, documents
```

CI (`.github/workflows/ci.yml`) runs the same checks plus a migrations append-only check; `ci-ok` is the single required status.

## 10. Releases and environments

```text
feature/* --PR (ci-ok)--> staging --[manual, approved, fast-forward]--> main
                            |                                             |
                   staging Vercel projects                    production Vercel projects
                   staging Supabase                           production Supabase
```

- Four Vercel projects (website and portal, each for staging and production) and two Supabase projects. Each Vercel project builds only when its app or a shared package changed.
- Database lane: migrations are append-only and backward compatible; order is **migration, then portal, then website**, staging first.
- Promotion is a fast-forward of `main` to the exact commit tested on `staging`, behind a required reviewer; a post-deploy smoke test then checks both sites.
- Full detail: [docs/RELEASE-AND-SERVICES.md](docs/RELEASE-AND-SERVICES.md).

## 11. Documentation map

| Need                                                | Read                                                                                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Latest state, limits, staging acceptance            | [docs/CURRENT-HANDOVER.md](docs/CURRENT-HANDOVER.md)                                                   |
| What an owner must change before launch             | [docs/PRODUCTION-CHECKLIST.md](docs/PRODUCTION-CHECKLIST.md)                                           |
| Release lanes, environments, env ownership          | [docs/RELEASE-AND-SERVICES.md](docs/RELEASE-AND-SERVICES.md)                                           |
| API map and live integration                        | [docs/API.md](docs/API.md), [docs/LIVE-INTEGRATION.md](docs/LIVE-INTEGRATION.md)                       |
| Database setup and verification                     | [supabase/README.md](supabase/README.md)                                                               |
| OPD, finance and Phase 3B detail                    | [docs/PHASE-2-OPD.md](docs/PHASE-2-OPD.md), [docs/PHASE-3-FINANCE.md](docs/PHASE-3-FINANCE.md), [docs/PHASE-3B.md](docs/PHASE-3B.md) |
| Website content evidence, activation                | `docs/website-content/` (including `phase-8-activation-guide.md`)                                      |
| QA acceptance                                       | [docs/QA-ACCEPTANCE-MATRIX.md](docs/QA-ACCEPTANCE-MATRIX.md)                                           |
| Agent and contributor rules                         | [CLAUDE.md](CLAUDE.md)                                                                                 |

`docs/ARCHITECTURE.md` and the earlier phase documents are historical; where they disagree with this README, this README and `docs/CURRENT-HANDOVER.md` win.
