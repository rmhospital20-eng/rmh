# 1. Existing RM Hospital architecture audit

Audited commit `9d844a593d60a2cf1823d6f8f78cd51268e679cf`. All DB-side conclusions are **code-only**: no migration was applied or run by this audit.

Status vocabulary: **Implemented** = code present and coherent, runtime not verified. **Partial** = some of the capability exists. **Mocked** = exists only as demo-mode UI/data. **Missing** = absent. **Defective** = code evidence of a bug or contradiction. **Unverified** = depends on external configuration or a live run.

## 1.1 Technology stack

| Layer | Choice | Evidence |
|---|---|---|
| Monorepo | pnpm 10.11 + Turborepo; apps `website`, `portal`; packages `ui`, `types`, `validation`; `config`, `core`, `database` are README-only placeholders | `package.json`, `pnpm-workspace.yaml`, `packages/core/*/README.md` |
| Frontend | Next 16.4.6, React 19.3.1, TypeScript ^5.9 (locked versions from `pnpm-lock.yaml`) | `apps/*/package.json`, lockfile |
| Backend | Next route handlers in the portal only: `/api/v1`, `/api/v2`, `/api/v3` (catch-all dispatchers), `/api/public/inquiry`, `/api/internal/maintenance`; `/auth/callback`, `/auth/confirm` | `apps/portal/app/api/**` |
| Data/Auth | Supabase Postgres + Auth + private Storage. Browser roles have no table access; all logic is in `SECURITY DEFINER` SQL functions (`public.hms_*`) calling `hms_private.*` helpers | `supabase/migrations/202611240001`–`018` |
| Payments | Razorpay Orders + Refunds REST API, direct `fetch`, no SDK | `apps/portal/lib/server/razorpay.ts` |
| Validation | `zod` ^4 in routes; SQL re-validates | `apps/portal/app/api/**` |
| Notifications | Resend, Twilio, WhatsApp Cloud adapters, off by default | `apps/portal/lib/server/notifications.ts`, `.env.local.example` |
| Hosting | Vercel (4 projects) + 2 Supabase projects, staging to production by fast-forward promotion | `docs/RELEASE-AND-SERVICES.md`, `.github/workflows/promote.yml` |
| Dependencies | 7 direct third-party runtime deps; `pnpm audit --prod`: no known vulnerabilities | `apps/*/package.json` |

## 1.2 Repository layout

```
apps/website   public site, CMS-driven in live mode, JSON-LD, sitemap/robots gated by env
apps/portal    patient booking and self-service, doctor/staff/admin workspaces, API, PWA (login + workspaces only)
packages/ui    design system, brand, bilingual EN/HI string tables (static, curated)
packages/types shared types and the demo dataset
supabase/      18 append-only migrations, setup SQL, seed (fictional), 4 verify scripts
tests/         security-static + contracts (node:test, text/pattern checks), Playwright specs (demo mode)
docs/          handover, API map, QA matrix, release lanes
.github/       CI (ci-ok gate), post-deploy smoke, manual promote
```

## 1.3 Frontend routes

Portal (`apps/portal/app`): `/login`, `/book`, `/my-bookings`, `/manage-booking`, `/patient`, `/forgot-password`, `/reset-password`, and `/[role]/[[...section]]` for `doctor`, `staff`, `admin`. The role page performs the real gate server-side: `staffContext()` then a role check, else `redirect('/login')` (`app/[role]/[[...section]]/page.tsx:27-40`). `proxy.ts` only refreshes the session cookie and sets `no-store`; it does not authorize and its matcher excludes `/api/**` (`proxy.ts:31-43`).

Website: `/`, `/doctors`, `/services`, `/contact`, `/request-callback`, `/faq`, `/health-library`, catch-all `[...slug]` for CMS content; `sitemap.ts` and `robots.ts` are env-gated (`indexLive`).

## 1.4 Backend API surface

All three dispatchers follow: demo guard (503) → `sameOrigin` on POST → zod → `sessionClient()` → `currentUser()` → `staffContext()` → RPC. The Razorpay webhook is the only POST that skips origin checking and does so only after HMAC verification (`v1/[...action]/route.ts:101-117,176-182`). Errors map through a fixed table; raw Postgres messages are not returned (`v1:75-83`). Responses carry `Cache-Control: private, no-store`.

| Area | Endpoints | Notes |
|---|---|---|
| Public | `catalog`, `slots`, `public/inquiry` | `hms_catalog`, `hms_available_slots`, `hms_public_content`, `hms_v4_policy` are the only RPCs granted to `anon` |
| Patient | `auth/otp`, `auth/verify-otp`, `bookings`, `bookings/create`, `payments/order|verify|recover`, `reschedule`, `move-slots`, `invoice`, `patient/records|preferences`, `documents`, `documents/download`, `booking/find`, `cancel/quote|confirm`, `policy` | patient ownership is `booking_user_id = auth.uid()` and `source='online'` |
| Staff/doctor/admin | `staff/*`, `queue`, `leaves`, `reports`, `team`, `team/roles`, `team/invite`, `care`, `care/record`, `care/prescription`, `timeline`, `prescription-register`, `prescription/*`, `inquiries`, `notifications`, `patient/edit`, `documents/upload` | require AAL2 via SQL `staff_permission()` |
| Machine | `payments/webhook`, `internal/maintenance` | HMAC / bearer secret ≥ 32 chars with `timingSafeEqual`, requires `HMS_DEMO_MODE==='false'` |

## 1.5 Database (summary; detail in report 4)

Schemas `hms` (tables) and `hms_private` (helpers), both revoked from `PUBLIC, anon, authenticated` (`001:4-7`). 48 tables (about 76 distinct `public.hms_*` functions across the migrations), RLS enabled on every `hms` table by a catalog loop (`004:49-53`), table/sequence grants revoked (`004:54-58`). Key structures: organization → branch → membership → `user_roles` (branch-scoped), doctors + `doctor_branches` + schedules + leaves, patients + contacts + `patient_branches` + `patient_owners` (account link), `care_assignments`, slots, appointments + status history, encounters, clinical notes (versioned), vitals, diagnoses, prescriptions + items (snapshots), documents, invoices + items, payment orders, payments, refunds, webhook events, cancellations, consent records, audit logs, notification jobs, CMS, inquiries.

## 1.6 Auth, roles and permissions

Patients: Supabase phone OTP (Turnstile CAPTCHA). Staff: email + password (CAPTCHA) then TOTP; every staff RPC checks `auth.jwt()->>'aal' = 'aal2'` plus a branch-scoped permission (`008:3-5`). Six roles, 20 permission keys (`004:3-22`, additions in `009:2-3`, `017:39-40`). Doctors see only assigned care (`has_care_assignment`, `is_assigned_doctor`). `super_admin` has no `clinical.*` permission but does hold `patients.demographics.read` (`009:3`).

## 1.7 Feature status

| Feature | Status | Evidence / notes |
|---|---|---|
| Public website, doctors, services, FAQ, callback form | Implemented | `apps/website`; callback persists to `hms.public_inquiries` (`015:18-28`); consent flag validated but **not stored** |
| Website SEO | Implemented | JSON-LD (`components/live.tsx:150`), canonicals, env-gated robots/sitemap. No hreflang. Fictional demo content in non-live mode |
| PWA | Implemented | portal-only, network-only service worker, no cache writes; asserted by `tests/security-static.test.cjs` |
| Localization EN/HI | Partial | curated static strings only; CMS, clinical text, many errors English (`docs/CURRENT-HANDOVER.md`) |
| Branding (RM Hospital) | Implemented | `packages/ui/brand.ts`, assets, favicons |
| Online appointment booking | Implemented | `hms_v4_book_self`, 10-minute hold, server fee check, policy-version acknowledgement |
| Slot locking / double-booking prevention | Implemented, runtime unverified | GiST exclusion (`002:9`), partial unique index (`002:24-25`), `FOR UPDATE` on slot first (`006:66`), consistent lock order (`007:41-45`), idempotent `request_id` (`006:10`) |
| Walk-in without a slot | **Missing** | `appointments.slot_id NOT NULL` (`002:13`); `hms_staff_book` requires a slot (`008:41-50`) |
| OPD queue / token | Partial | token assigned on check-in by trigger with atomic counter (`012:6-15`); no priority, call, skip, recall, or transfer; ordered by token only |
| Rescheduling | Implemented | same doctor, same branch, deterministic locks (`012:16-39`); no change-doctor |
| Cancellation + policy refund | Implemented | quote and confirm under locks, ledger with `paid = deduction + refund` CHECK (`018:12-16,82-109`) |
| Staff-created bookings visible to patient | **Missing by design** | ownership requires `source='online'` (`008:105`, `012:73`, `018:49`) |
| Clinical encounters / notes | **Defective (incomplete lifecycle)** | `encounters.status` and `clinical_notes.signed_at` are never updated by any function; see report 4 CLN-1 |
| Vitals, diagnoses, allergy/history | Implemented | `hms_v3_record` (`011:35-59`); diagnosis is free text; coding columns unused |
| Prescriptions | Partial | issue + attest + snapshots + release (`011:60-81`); **no amend/void**, a signed Rx blocks any second Rx (`011:71`) |
| Medical documents | Implemented, scanner external | private bucket, magic-byte + size check, mandatory external scanner, signed URL 60 s after RPC authorization (`v2:131-198`, `v2:84-91`) |
| Paper prescription archive + verify | Implemented | `017:41-104` |
| Doctor patient history by MRN | Implemented, with dead conditions | gating on `signed_at`/`encounter.status` can never be true (`017:115-117`) |
| Razorpay order / verify / webhook | Implemented, sandbox-unverified | amount, currency, order id checked against provider (`razorpay.ts:88-90`); event id persisted (`007:47-49`) |
| Refunds | Implemented, admin-approved by default | full or policy-partial; provider response matched to payment, amount, receipt (`razorpay.ts:123-142`) |
| Offline payment collection | Implemented, **no reversal** | `hms_collect_offline` (`008:71-84`) |
| Reports | Partial | per-day visit counts and gross collections; "gross captured is not accounting revenue" (`docs/OPD-EXPANSION-HANDOVER.md`) |
| Notifications | Implemented, off by default | lease/dead-letter semantics; minimal-PHI templates (`013`, `notifications.ts`) |
| CMS workflow | Implemented | draft → medical_review → approved → published, separated roles (`009:26-37`) |
| Audit logging | Partial | writes for most operations; not tamper-evident, no request context, denials never logged (report 5 SEC-2) |
| Admin: team, roles, invites, settings, schedules, leave | Implemented | `014`, `009`, `012` |
| Testing | Partial | static text/pattern tests + demo-mode Playwright; **no live-DB tests** |
| CI/CD | Implemented | `ci-ok` gate, append-only migration guard, manual approval promotion |
| Security scanning (SAST, secrets, dependency review) | **Missing** | no CodeQL/gitleaks/dependabot in `.github` |
| Monitoring / structured logging / alerting | **Missing** | no logging or telemetry library, no `console.*` in app server code |
| Scheduled maintenance | **Unverified/likely missing** | endpoint exists, but neither `vercel.json` defines `crons` and no workflow calls it |
| Pharmacy, lab, IPD, insurance, ABDM, FHIR | Missing (declared future) | `docs/OPD-EXPANSION-HANDOVER.md` |

## 1.8 Demo mode

`HMS_DEMO_MODE=true`, or `NODE_ENV=development` unless `HMS_DEMO_MODE=false`, opens every role page and returns 503 from `/api/v*` (`lib/config.ts`). CI runs with `HMS_DEMO_MODE=true`, so Playwright covers demo screens only. This is an explicit design (documented), but it means the live authorization path is never exercised by automation.

## 1.9 What this audit could not establish

Grants and RLS as deployed; Supabase Auth settings (MFA enforcement, phone/CAPTCHA/rate limits, secure password change); Vercel env and cron; Razorpay dashboard (auto-capture, webhook events subscribed); scanner service existence; backup/PITR configuration; real-device PWA and accessibility behaviour.
