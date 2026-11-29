# 3. Feature and business-logic gap analysis (comparison matrix)

How to read: each row is one gap. **RM** = what exists today (evidence in reports 1, 4, 5). **Ref** = the reference source that informed the idea (SHA in report 2), cited only where I actually read it; "none" means the proposal is RM's own design. **Reuse** = what the licence allows (report 7): in every row below the proposal is a **clean-room reimplementation of the idea in SQL/TypeScript; no reference source is copied**.

Complexity (one developer, includes tests): **S** ≤ 2 days, **M** 3-8 days, **L** 2-4 weeks. Priority: **P0** before any real patient, payment or clinical record; **P1** before general go-live; **P2** within the first quarter live; **P3** later.

## 3.1 Summary

| ID | Gap | Area | Priority | Complexity |
|---|---|---|---|---|
| G01 | Encounter is never finalised | Clinical integrity | P0 | M |
| G02 | No prescription amend / void | Clinical integrity | P0 | M |
| G03 | No database-level immutability | Clinical / audit | P0 | S |
| G04 | Audit trail not tamper-evident, no context, denials unlogged | Audit | P0 | M |
| G05 | No automated tests against a real database | Quality | P0 | M |
| G06 | No scheduler, no hold-expiry sweeper, slot horizon runs out | Operations | P0 | S |
| G07 | No walk-in or real OPD queue states | OPD queue | P1 | L |
| G08 | Patient identity depth (DOB, guardian, duplicates) | Identifiers | P1 | L |
| G09 | Identifier hardening (check digit, identifier table) | Identifiers | P2 | S |
| G10 | Same-day duplicate and per-slot capacity rules | Booking | P2 | S |
| G11 | Invoice numbering, receipts, credit notes | Finance | P1 | M |
| G12 | Offline payment reversal, cash close, settlement reconciliation | Finance | P1 | L |
| G13 | Webhook coverage (refund, failure, dispute events) | Finance | P1 | S |
| G14 | Second capture on a paid order flips order status | Finance | P2 | S |
| G15 | First-login MFA enrolment window, no step-up, sessions not revoked | Security | P0 | M |
| G16 | `super_admin` holds patient demographics read | Permissions | P1 | S |
| G17 | CSP and transport headers minimal | Security | P1 | S |
| G18 | Privacy lifecycle (callback consent, access/erasure, retention) | Privacy | P1 | M |
| G19 | Document lifecycle (release toggle, archive, retention, scanner) | Documents | P1 | M |
| G20 | No observability or alerting | Operations | P1 | S |
| G21 | No dependency / secret / SAST scanning in CI | Quality | P1 | S |
| G22 | Staff-created bookings invisible to the patient account | Lifecycle | P2 | M |
| G23 | No optimistic concurrency on clinical drafts | Clinical | P2 | S |
| G24 | Allergy not shown at prescribing; diagnosis uncoded | Clinical | P2 | M |
| G25 | Appointment transitions scattered in RPCs | Lifecycle | P2 | S |
| G26 | Hindi coverage and hreflang | Localization | P3 | M |
| G27 | Backup / PITR / restore drill unproven | Operations | P0 (gate) | S |
| G28 | Repository has no licence | Compliance | P1 | S |

## 3.2 Detail

### G01 Encounter is never finalised (P0, M)
- **RM:** `hms.encounters.status` (`draft|signed|amended|void`) and `clinical_notes.signed_at` exist (`002:38,50`) but **no function ever sets them** (searched all 18 migrations). The history query gates other-doctor visibility on `n.signed_at IS NOT NULL` and `e.status IN ('signed','amended')` (`017:115-117`), so those branches are dead and other clinicians can never see notes, vitals or diagnoses of a completed visit. The only write lock is appointment status `completed` (`008:128`, `011:39`).
- **Ref:** OpenMRS `api/.../db/hibernate/ImmutableEntityInterceptor.java:109` (reject edits to immutable data); Medplum `packages/server/src/fhir/repo.ts:926-1043` (versioned history).
- **Impact:** Doctors cannot review prior consultations by colleagues; a "completed" visit has no signed state to defend later.
- **Risk:** Clinical (silent loss of context), medico-legal (no sign-off).
- **Proposal:** `hms_v3_finalize_encounter(appointment)`: requires `clinical.assigned.write`, assigned doctor, appointment `in_consultation`; sets `encounters.status='signed'`, `signed_at`, `clinical_notes.signed_at` on the latest version, then moves appointment to `completed` in the same transaction. Amendments create a new note version with `status='amended'` and a mandatory reason.
- **Acceptance:** After finalise, any note/vitals/diagnosis insert is rejected (`SIGNED_RECORD`); another assigned doctor sees the signed note and vitals; unsigned drafts remain private to the author; finalise twice is idempotent.

### G02 No prescription amend / void (P0, M)
- **RM:** statuses `superseded`, `void` exist (`002:60`) but nothing sets them, and a signed Rx **blocks issuing any other** (`011:71`). A wrong dose cannot be corrected in-app.
- **Ref:** OpenMRS `api/.../handler/RequireVoidReasonVoidHandler.java` (void requires reason).
- **Impact:** Staff will work around the system on paper; clinical risk from an uncorrectable wrong prescription.
- **Proposal:** `hms_v3_void_rx(rx, reason)` (doctor, assigned, `prescriptions.issue`) sets `void`, stores `voided_by/at/reason`, keeps items; `hms_v3_issue_rx` may then issue version N+1 marking the previous `superseded`. Patient portal shows only the latest non-void version with a "replaces" note; notification `record_available` on the replacement.
- **Acceptance:** void needs reason ≥ 5 chars; voided Rx hidden from patient and marked in history; version chain visible to the issuing doctor; reception handover blocked on void.

### G03 No database-level immutability (P0, S)
- **RM:** the only triggers in 18 migrations are queue, notification, short-number and policy snapshot (`012:15`, `013:42`, `016:16,25,34`, `017:21,32`, `018:11`). `clinical_notes`, `prescriptions`, `prescription_items`, `diagnoses`, `vitals`, `appointment_status_history`, `audit_logs`, `payments`, `refunds` can be updated or deleted by any role with table privileges (`postgres`, dashboard, and `service_role` if default privileges apply: **needs validation**).
- **Ref:** OpenMRS `ImmutableEntityInterceptor.java`; Medplum history tables.
- **Proposal:** `BEFORE UPDATE OR DELETE` triggers raising an exception on append-only tables; narrow allow-lists for the few legitimate updates (e.g. `prescriptions.status` void transition via the voiding RPC only, using a transaction-local flag). `REVOKE UPDATE, DELETE ... FROM service_role` on those tables.
- **Acceptance:** `verify_*.sql` attempts UPDATE/DELETE as table owner and as `service_role` on each table and expects errors; legitimate RPC paths still work.

### G04 Audit trail (P0, M)
- **RM:** `audit_logs` has `request_id` (`003:69`) but **no function populates it**; only literal `'success'` is ever inserted (`'denied'`/`'failed'` appear only in the CHECK); no IP, user agent, role, before/after; no append-only guard; `hms_staff_audit` returns only `action, resource_type, resource_id, result, occurred_at` (`008:94-96`).
- **Ref:** OpenEMR `src/Common/Logging/EventAuditLogger.php:325,745-752` (checksum row, break-glass); EHRConnect `ehr-api/src/database/migrations/20240101000005-audit_enhancements.js:39-43` (retention classes, diff capture); Medplum `repo.ts:670-704` (success **and** failure outcomes).
- **Proposal:** (1) in the portal, pass a per-request correlation id and coarse client info into a session setting (`set_config('hms.request_id', ...)`) read by one `hms_private.audit()` helper; (2) log denials from the shared error path (`FORBIDDEN`) in a separate autonomous write, not rolled back with the failed transaction (use an `INSERT` via the service-role client in the route's `fail()`); (3) per-row `prev_hash`/`row_hash` chain computed in a trigger; (4) retention class column; (5) `audit.read` view includes actor display name.
- **Acceptance:** chain verifies (`verify_audit_chain()` returns no breaks); tampering a row breaks verification; a forbidden RPC call produces one `denied` row with request id; no PHI in `detail`.

### G05 No automated tests against a real database (P0, M)
- **RM:** `tests/security-static.test.cjs` asserts **regex patterns in SQL/TS source**; CI `db` job only checks migration file append-only (`ci.yml`); Playwright runs with `HMS_DEMO_MODE=true`. No test creates two concurrent bookings, calls an RPC as a second user, or exercises RLS.
- **Ref:** none required; MedCore ships API tests (`apps/api/src/__tests__/*`), content not reviewed.
- **Proposal:** a CI job using the Supabase CLI local stack (or a plain Postgres service with a stub `auth` schema) that applies migrations and runs SQL/Node tests with synthetic data: role matrix, concurrent booking (N parallel connections), capture/cancel races, AAL1 denial, direct-RPC IDOR attempts.
- **Acceptance:** CI fails if two parallel `hms_v4_book_self` calls for one slot both succeed; every `public.hms_*` function has a row in a generated "who may call" matrix test.

### G06 Scheduler, hold expiry, slot horizon (P0, S)
- **RM:** `GET /api/internal/maintenance` exists and requires `CRON_SECRET`, but neither `vercel.json` defines `crons` and no workflow calls it. Slot generation covers 31 days only when run (`hms_staff_generate` / `hms_v3_maintenance`, `013:43-49`). Expired `held` rows are only transitioned when someone touches that slot (`002:77-92`, `007:64`).
- **Impact:** without a scheduler the bookable calendar silently runs out; notification jobs and reconciliation never run.
- **Proposal:** configure a scheduler (Vercel Cron on a plan that supports the cadence, or GitHub Actions `schedule`) calling the endpoint every 10 minutes; add `hms_v3_sweep_holds()` to the maintenance step; alert if the last successful run is older than 30 minutes (G20).
- **Acceptance:** a held booking past `hold_expires_at` becomes `expired` within 15 minutes with no other traffic; slots exist at least 14 days ahead at all times.

### G07 Walk-ins and real OPD queue (P1, L)
- **RM:** `appointments.slot_id NOT NULL` (`002:13`); `hms_staff_book` needs a slot; token assigned only at check-in (`012:6-15`); queue sorted by token (`012:43`); no call/skip/requeue/priority; `visit_type`, `source='walk_in'` exist but are unused.
- **Ref:** CARE `care/emr/models/scheduling/token.py` (queue/sub-queue/category, never-reused numbers); openmrs-esm `packages/esm-service-queues-app/src/types/index.ts:190-203` (priority + comment, status, `sortWeight`, `startedAt/endedAt`) and `modals/call-modal/call-queue-entry.resource.ts` (requeue); MedCore `schema.prisma:1920-2000` (token / slot / calling modes).
- **Impact:** most Indian OPD volume is walk-in; reception would book fake slots or use paper.
- **Proposal:** new table `hms.queue_entries(organization_id, branch_id, doctor_id, visit_day, token, priority, status, appointment_id NULL, patient_id, called_at, started_at, ended_at)` with `UNIQUE(org, branch, doctor, visit_day, token)`; walk-in registration creates an entry (and an appointment with `source='walk_in'` and a nullable `slot_id` guarded by a CHECK `slot_id IS NOT NULL OR source IN ('walk_in')`); statuses `waiting → called → in_consultation → done | skipped | no_show`; priority `normal | senior | urgent` with required comment for `urgent`; RPCs `call_next`, `skip`, `requeue`.
- **Acceptance:** two receptionists adding walk-ins concurrently never share a token; booked patients and walk-ins appear in one ordered list; `call_next` by doctor A cannot take doctor B's patients; urgent entries need a comment and are audited.

### G08 Patient identity depth (P1, L)
- **RM:** online registration stores only name (`006:106`); staff registration stores name, optional phone, optional DOB (`008:34`); gender only via a later edit (`015:11-17`); one verified phone = one patient per org; a later booking with a different name fails (`006:109`), so families share an account or use reception; no duplicate check; `patient_contacts` has no uniqueness or normalisation (`001:80-85`).
- **Ref:** Marley `patient_appointment.py:164` (same-day rule); CARE `PatientUser`/`PatientOrganization` models (names seen only, not read).
- **Impact:** wrong-patient risk (name-only identity), duplicate charts, no minors/dependents.
- **Proposal:** require DOB (and sex) at first online booking; add `patient_guardians`/`patient_relationships` so one account can own several patients with an explicit relationship; advisory duplicate detection at registration (same normalised phone + DOB, or DOB + similar name) that **warns and requires a reception override with reason**, never auto-merges; E.164 normalisation and a partial index on `patient_contacts(organization_id, kind, contact_value)`; manual merge deferred to a reviewed, audited workflow.
- **Acceptance:** same phone + DOB cannot create a second patient without an override reason; a parent can book for a child under a distinct patient; MRN lookups never cross patients.

### G09 Identifier hardening (P2, S)
- **RM:** `PT-` + sequence digits, `BK-` + base-36 sequence (`017:12-32`); sequences are global, not per-organisation; no check digit.
- **Ref:** OpenMRS `LuhnIdentifierValidator.java` (Luhn, public algorithm); CARE `PatientIdentifierConfig` (identifier types).
- **Proposal:** append a Luhn check digit to newly generated `PT-` numbers (existing stay valid); add `hms.patient_identifiers(patient_id, system, value, status)` for future ABHA/other IDs with `UNIQUE(system, value)`; keep `BK-` references non-secret but rate-limit lookups (already owner-scoped, `018:48-55`).
- **Acceptance:** a mistyped digit is rejected by a `valid_mrn()` function; ABHA can be stored without a schema change.

### G10 Duplicate/same-day and capacity rules (P2, S)
- **RM:** none; unlimited online bookings with the same doctor on the same day up to `BOOKING_LIMIT` 3 active (`006:103`).
- **Ref:** Marley `:164`; CARE `availability.py:136-143`.
- **Proposal:** configurable per-branch rule "one active booking per patient per doctor per day" with an override for reception; optional `capacity` per schedule (default 1) only if the hospital uses wave scheduling.
- **Acceptance:** second same-day online booking returns a clear error; reception override is audited.

### G11 Invoice numbering, receipts, credit notes (P1, M)
- **RM:** `invoice_number = 'INV-'||upper(hex uuid)` (`006:83`), single line "Consultation fee", no receipt entity, no credit note; partial refunds leave the invoice "settled" (`018` comment).
- **Impact:** hard to reconcile, audit, or hand to patients; accountants expect gap-free, readable sequences per financial year.
- **Proposal:** per-organisation, per-financial-year sequence (`INV-2026-27-000123`) allocated at issue time with a `UNIQUE`; `receipts` table for each captured payment; `credit_notes` for refunds/deductions linking to the invoice; Indian FY (Apr-Mar) boundary logic. Tax treatment (healthcare services are generally exempt but confirm with the hospital's accountant) is a configuration, not code.
- **Acceptance:** concurrent issues never duplicate or skip within normal operation; every refund produces a credit note; invoice + credit notes sum to net collected.

### G12 Offline reversal, cash close, settlement (P1, L)
- **RM:** `hms_collect_offline` records cash/UPI/card/bank and settles the invoice (`008:71-84`) with **no way to reverse a mistaken entry**; no shift/cash-drawer close; reports are "gross captured"; no Razorpay settlement import.
- **Ref:** none read (CARE `payment_reconciliation` exists in tree, not read).
- **Proposal:** `payment_reversals` (billing + super_admin approval, reason) instead of deleting; `cash_sessions` (open/close with counted vs expected); daily summary by method; optional CSV import of Razorpay settlement report matched on payment id.
- **Acceptance:** a reversal never deletes the original; closing a cash session shows expected vs counted and the variance; settlement import flags unmatched payments.

### G13 Webhook coverage (P1, S)
- **RM:** handles only `payment.captured` and `order.paid` (`v1:109`); refund outcomes rely on staff pressing "check" or the reconciliation worker; `payment.failed`, refund and dispute events are ignored; auto-capture is assumed (an authorised-but-not-captured payment returns `pending_capture`, `razorpay.ts:90`).
- **Proposal:** verify current event names against the Razorpay API docs, then add `refund.processed`/`refund.failed` (idempotent by event id into `webhook_events`), and log `payment.failed`/dispute events as `needs_review`. Document that auto-capture must be on.
- **Acceptance:** replaying the same refund event twice changes state once; unknown events are stored, not dropped.

### G14 Second capture on a paid order (P2, S, needs validation)
- **RM:** `hms_capture_payment` for a *new* `pay_` id on an order whose appointment is already confirmed falls to the `else` branch (`007:61-65`): payment recorded as `reconciliation_required` **and the order's status is overwritten** from `paid` to `reconciliation_required`, so `booking_view` then reports `needs_review` for a visit that is correctly paid (`006:58`/`017:36`).
- **Proposal:** in that branch, mark only the new payment, and set the order flag only if the order was not already `paid`.
- **Acceptance:** test with two captures on one order: first stays `paid`, second appears in refund candidates, patient still sees "paid".

### G15 MFA enrolment, step-up, session revocation (P0, M)
- **RM:** `POST /api/v1/auth/mfa` lets **any signed-in user** enrol a TOTP factor if none is verified (`v1:221-236`). If a staff password leaks before the owner enrols, the attacker can enrol first and obtain AAL2. Role changes do not invalidate tokens (documented); AAL2 persists for the session; no re-authentication for refunds or role changes.
- **Ref:** none (Supabase behaviour; verify against Supabase MFA docs before changing).
- **Proposal:** staff accounts are created by invite and **must have a verified factor before any role is attached** (enrol inside the invite session, then `hms_v3_link_invite` only after verification); deny `auth/mfa` enrolment for accounts that already have staff roles but no factor unless done from the invite session; require AAL2 within the last N minutes (`amr` timestamp) for refund approval, role change and user invite; add an admin "deactivate membership" that also revokes sessions via the admin API.
- **Acceptance:** attacker with only the password cannot reach any `staff/*` RPC; refund approval after 30 min idle re-prompts TOTP; deactivated user is rejected on next request.

### G16 `super_admin` demographics (P1, S)
- **RM:** `super_admin` has `patients.demographics.read` (`009:3`) although the role is documented as having "no implicit clinical rights" (`004:6`); `verify_baseline.sql` only checks `clinical.%`.
- **Proposal:** remove the grant unless the owner confirms the need; if kept, restrict to counts/aggregates and log reads.
- **Acceptance:** `verify_baseline.sql` also asserts `super_admin` lacks `patients.*`.

### G17 Headers (P1, S)
- **RM:** CSP is `frame-ancestors 'none'; base-uri 'self'; object-src 'none'` only (`apps/portal/next.config.ts`); no `script-src`/`default-src`; no `Strict-Transport-Security` set in the app (hosting may add it; **unverified**).
- **Proposal:** nonce-based CSP via middleware, Turnstile and Razorpay origins allow-listed; HSTS with `includeSubDomains` after domain review.
- **Acceptance:** staging scan shows no inline-script violation on all portal routes; Razorpay checkout still opens.

### G18 Privacy lifecycle (P1, M)
- **RM:** callback consent is required in the request (`inquiry/route.ts:48`) but **not stored**; no retention for `public_inquiries`; no data-subject request flow (access, correction, erasure), retention schedule or breach runbook; consent records exist for booking and notifications (`003:73-78`).
- **Ref:** EHRConnect audit retention classes (concept).
- **Proposal:** store consent notice version on inquiries; scheduled purge of closed inquiries; internal DSR workflow that exports a patient's own data and flags records under statutory retention; written retention table reviewed by counsel (Indian clinical-establishment and DPDP Act obligations: **counsel to confirm**).
- **Acceptance:** every inquiry row has a notice version; purge job removes inquiries older than the policy; DSR export contains only that patient's data.

### G19 Document lifecycle (P1, M)
- **RM:** `patient_visible` is set at upload and never changes (no update statement); no archive or void; no retention; scanner is an external HTTPS service that the repo does not provide (`v2:156-168`); `original_name` stored raw.
- **Ref:** CARE `file_upload.py:61-113` (two-phase upload, `is_archived`); Bahmni `PatientDocumentServiceImpl.java:73-117` (UUID names).
- **Proposal:** RPCs to release/retract to patient and to archive (soft) with reason; scanner runbook and health check; reject names with path or control characters.
- **Acceptance:** retracting a document removes it from the patient list at once and the signed URL path returns `FORBIDDEN`.

### G20 Observability (P1, S)
- **RM:** no logging, metrics or error tracking in app code; failures in `maintenance` return `{error:'failed'}` without detail (`app/api/internal/maintenance/route.ts`, `step()` helper).
- **Proposal:** a tiny structured logger writing JSON with request id, route, status, duration and error **code only** (never payloads); a free-tier error tracker with PHI scrubbing, or Vercel log drains; alerts for webhook failures, maintenance failures, dead-letter jobs and `reconciliation_required` payments.
- **Acceptance:** a forced webhook failure produces an alert within 10 minutes; logs contain no names, phones, notes or tokens.

### G21 CI security scanning (P1, S)
- **RM:** no Dependabot, CodeQL, secret scanning or licence check (`.github` contains only CODEOWNERS, actions, PR template, three workflows).
- **Proposal:** Dependabot (npm + GitHub Actions), CodeQL, `gitleaks`, and a licence allow-list check on `pnpm licenses`; keep `pnpm audit --prod` as a non-blocking report.
- **Acceptance:** a planted fake key in a branch fails CI.

### G22 Staff-created bookings and the patient account (P2, M)
- **RM:** patient endpoints require `booking_user_id = auth.uid()` and `source='online'` (`008:105`, `012:73`, `018:49`); reception bookings never appear to the patient and cannot be self-cancelled.
- **Proposal:** after G08, allow an OTP-verified account to **claim** a patient record by presenting MRN + DOB + the phone on file, with rate limits; once linked, patient views are keyed on `patient_owners`, not `booking_user_id`.
- **Acceptance:** claiming with a wrong DOB fails generically after N attempts; a successful claim exposes only that patient's visits.

### G23 Optimistic concurrency on drafts (P2, S)
- **RM:** `hms_clinical_draft` appends `max(version)+1` (`008:134`), so two tabs create two versions with no conflict signal.
- **Ref:** Medplum `repo.ts:1054` (`ifMatch`).
- **Proposal:** the client sends the version it edited from; the RPC rejects with `VERSION_CONFLICT` if newer.
- **Acceptance:** stale save returns 409 and keeps both texts available.

### G24 Allergy surfacing, coded diagnosis (P2, M)
- **RM:** allergies are stored (`patient_history`, `011:4-9`) but not shown when prescribing; diagnoses are free text though `coding_system` and `code` columns exist (`002:55`, unused by `011:53`); medicines are free text.
- **Proposal:** show allergies and conditions in the prescription form; optional ICD-10 picker backed by a licensed or public list (**check the list's licence first**); no automated interaction checking in this phase.
- **Acceptance:** allergy banner always visible while prescribing; diagnosis can carry a code without breaking free text.

### G25 Appointment transitions (P2, S)
- **RM:** allowed transitions are `IF` branches inside `hms_change_status`, cancel, reschedule and capture functions; the CHECK lists `rescheduled` (`002:14`) which is never used; `visit_type` unused.
- **Proposal:** one `appointment_transitions(from,to,permission)` table consulted by a single `hms_private.transition()` helper; remove or use `rescheduled`.
- **Acceptance:** a generated test enumerates every (from,to) pair and compares with the table.

### G26 Localization (P3, M)
- **RM:** curated static strings only; dynamic CMS content, clinical text, many errors English; no hreflang; `<html lang="en-IN">` fixed in the website layout (`apps/website/app/layout.tsx`).
- **Proposal:** medically reviewed Hindi for patient-facing flows first; CMS entries get a `language` field and sibling pages; hreflang only when real Hindi pages exist; never machine-translate clinical text (already a project rule).
- **Acceptance:** native-speaker review sign-off recorded per page; hreflang pairs validated.

### G27 Backup, PITR, restore drill (P0 gate, S)
- **RM:** documents list it as a gate; no evidence of configuration or a drill.
- **Proposal:** confirm the Supabase plan provides daily backups and PITR, and that **Storage objects** are included in whatever backup is relied on (database backups do not contain object bytes: verify against Supabase docs); schedule a quarterly restore into a scratch project and record RPO/RTO.
- **Acceptance:** a restore of a staging backup passes `verify_*.sql` and a documented document-download test.

### G28 Repository licence (P1, S)
- **RM:** no `LICENSE` file; `package.json` `"private": true`. Default is all rights reserved.
- **Proposal:** the owner decides proprietary vs open; add a `LICENSE` or an explicit "proprietary, all rights reserved" notice, and a `THIRD_PARTY_NOTICES` generated from `pnpm licenses` (report 7).
- **Acceptance:** `LICENSE` present; notices file regenerated in CI.
