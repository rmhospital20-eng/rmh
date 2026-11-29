# Phase 0 / Deliverable 6: Confirmed, refuted and unverified audit findings

Scope: the findings of the original audit (`docs/audits/2026-11-28-os-hms-comparative/`, left unchanged as historical evidence). IDs follow its reports (G = gap, S = security, CLN/PAT/APT/FIN = data findings). "Runtime" means executed on the local Supabase stack in Phase 0.

## Confirmed at runtime (defect reproduced)

| Finding | Evidence |
|---|---|
| **G03 / S-02** no database-level immutability of clinical, audit and ledger rows | 7 of 7 UPDATE/DELETE probes against `clinical_notes`, `prescription_items`, `prescriptions`, `audit_logs` (update and delete), `appointment_status_history`, `payments` succeeded as the table owner (rolled back after the probe). 07-2 |
| **G01 / CLN-1** encounter finalisation does not exist | no RPC with finalise/sign/amend semantics; `encounters.status` and `clinical_notes.signed_at` never change from `draft`/NULL. 07-3 |
| **G02 / CLN-3** signed prescription cannot be voided or superseded | no function sets `void`/`superseded`. 07-4 |
| **G04 / S-01** audit trail: denials unlogged, `request_id` never set, no integrity column | forbidden call produced no `denied` row; columns are `id, organization_id, branch_id, actor_user_id, action, resource_type, resource_id, request_id, result, occurred_at`. 07-5, 07-6 |
| **G16 / S-06** `super_admin` can list patients | 03 matrix (admin1 got patient data); 07-1 |
| **G08 / PAT-1** online patients are created with name only | `birth_date`, `gender` NULL. 07-7 |
| **G08 / PAT-2** same person (same phone and DOB) registered twice creates two charts silently | 2 rows. 07-8 |
| **G06 / APT-2** an expired hold is not released by the maintenance function; it stays `held` | 07-9 |
| **G07** no walk-in path: `appointments.slot_id` is NOT NULL and no queue table exists | 07-10 |
| **G14 / FIN-4** a second capture on an already-paid order makes the patient see `needs_review` | 07-11 |
| **G15 / S-04** a password-only user can self-enrol a TOTP factor on a staff account that has no factor yet, reach AAL2, and obtain a staff context | 07-12. Demonstrated on local GoTrue; Supabase's own MFA docs describe enrolment as starting from an AAL1 session, so hosted behaviour is expected to match (**hosted: Unverified**) |
| **G11 / FIN-2** invoice numbers are `INV-` + 32 hex characters | 07-13 (`INV-E072...`). Format change needs accountant approval |
| **G06 (static)** no scheduler is configured in the repository | no `crons` in either `vercel.json`, no workflow calls the endpoint |
| **G05** tests that touch a real database did not exist | the Phase 0 suites are the first |
| **G21** no dependency/secret/SAST scanning in CI | no CodeQL/gitleaks/dependabot files existed (now prepared, report 8) |
| **V-1 (new)** project's `verify_live.sql` is stale versus migration 018 | fails on a fresh database. Report 3 |
| **O-1 (new, Low)** `/api/v2` maps validation errors to HTTP 409 | 06-12 |

## Refuted or narrowed

| Original claim | Result |
|---|---|
| S-01(d) / "`service_role` may modify audit or ledger tables" (flagged *needs validation*) | **Refuted on the local stack:** `service_role` has no USAGE on schema `hms` and no table privilege. The residual exposure is the *table owner* path (Supabase dashboard SQL editor, migrations, `postgres`) which is confirmed under G03 |
| "RPC/grant surface might leak: PUBLIC default EXECUTE" | **Refuted:** no `hms` function has PUBLIC EXECUTE; the 76 grants equal the independent classification |
| CLN-4 "two clinical saves may produce duplicate or skipped versions" | **Narrowed:** 12 parallel saves produced versions 1..12 exactly once each. The remaining gap is *conflict detection* (no base-version check, G23), which is a design gap, not an integrity bug |
| "capture vs cancellation could lose money" | **Not reproduced:** in 6 rounds the payment row was always present and, for cancelled visits, in the refund queue |
| "AAL1 staff sessions might reach staff RPCs" | **Not reproduced** for all 7 staff roles |
| "membership/role revocation may not take effect until token expiry" | **Not reproduced at the database layer:** next RPC is refused. (A revoked user's JWT remains valid for non-RPC purposes until expiry; hosted session settings Unverified) |

## Verified strengths (audit "Green" items now backed by runtime evidence)

50-way slot race gives one winner; idempotent retries; duplicate capture and duplicate refund claims collapse to one; rollback leaves no partial rows; cancellation arithmetic exact; exclusion and unique constraints enforce at the database; RLS and grants deny-by-default; Data API cannot reach `hms`; private bucket closed; CSRF/401/403/webhook/maintenance/inquiry/upload behaviours as designed.

## Unverified (cannot be settled on a local stack)

| Item | Why |
|---|---|
| Hosted Supabase Auth settings: MFA enforcement, CAPTCHA, SMS provider, rate limits, session lifetime/inactivity (Pro plan feature per docs), secure password change | no hosted access; credentials not used |
| Hosted database grants and RLS (a project is linked from this checkout; its role and migration state unknown) | no hosted access |
| Backups / PITR / restore, Storage-object backups | needs the hosted project and plan |
| Vercel Cron eligibility and production headers (HSTS) | needs the hosting account |
| Razorpay dashboard: auto-capture, subscribed events, webhook secret per mode | needs the dashboard; real provider calls not made |
| Real SMS/e-mail/WhatsApp, malware scanner, PWA install on devices, accessibility, Hindi review | outside Phase 0 |
| S-07 doctor access never expires (policy not approved) | the access matrix is in the Phase 1 plan; runtime check follows the approved policy |
| Behaviour on the hosted Postgres minor version | local 17.6.1.106 vs link-recorded 17.12.0.002 |
