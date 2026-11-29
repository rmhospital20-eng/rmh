# 8. Recommended target architecture

Principle: **keep the architecture, finish the modules.** One Next.js portal and one website on Vercel, one Supabase project per environment, Razorpay for payments. No microservices, queues, extra datastores or ERP scope. Everything below is additive, in append-only migrations and portal code.

## 8.1 Shape

```
Website (Next)  ──CMS read, callback──►  Portal (Next, route handlers)  ──RPC (user JWT)──►  Postgres (Supabase)
                                              │  service role: payments, documents, invites, cron     │  hms.* tables, hms_private.* helpers
                                              ├──► Razorpay (orders, refunds, webhook)               │  RLS on, no client grants
                                              ├──► Scanner (HTTPS, private)                          │  Storage: hms-private-documents
                                              └──► Notification providers (opt-in)                   │  Auth: OTP (patients), password+TOTP (staff)
Scheduler (Vercel Cron or GitHub Actions) ──► /api/internal/maintenance (bearer secret)
```

Unchanged: SQL functions are the authorization and transaction boundary; the browser never touches tables; the website holds no secrets; apps never import each other; migrations are append-only.

## 8.2 Modular monolith: module map

The repo already reserves `packages/core/{appointments,audit,auth,billing,cms,...}` as README placeholders. Keep real logic where it is (SQL), but give each module an explicit **SQL naming prefix, route prefix and owner table set**, enforced by a naming test:

| Module | Tables (existing → planned) | RPC prefix | Notes |
|---|---|---|---|
| `identity` | profiles, memberships, user_roles → *+ relationships, patient_identifiers* | `hms_id_*` (new), existing `hms_v3_team/roles` | roles, MFA policy, guardian links |
| `patients` | patients, patient_contacts, patient_branches, patient_owners → *+ identifiers, duplicate_flags* | `hms_staff_register`, `hms_v3_patient_edit` | one place for MRN and Luhn |
| `scheduling` | doctors, schedules, leaves, slots, appointments, status_history → *+ queue_entries, transitions* | `hms_*book*`, `hms_v3_reschedule`, `hms_change_status` | central transition table |
| `opd` | encounters, notes, vitals, diagnoses, prescriptions, items, history → *+ finalisation, void* | `hms_v3_care`, `hms_v3_record`, `hms_v3_issue_rx` | the clinical core |
| `billing` | invoices, items, orders, payments, refunds, cancellations, webhook_events → *+ receipts, credit_notes, reversals, cash_sessions, fy_sequences* | `hms_claim_order`, `hms_capture_payment`, `hms_refund_*` | money in integer paise only |
| `documents` | patient_documents, paper archive → *+ lifecycle* | `hms_v3_document_*` | private bucket, scanner |
| `engagement` | notification_jobs, preferences, public_inquiries, consent_records | `hms_v3_*notification*`, `hms_v3_inquiry*` | opt-in, minimal PHI |
| `cms` | content_entries | `hms_content_*` | review/publish separation |
| `audit` | audit_logs → *+ hash chain, retention class* | `hms_private.audit()` | single writer |

Rule: a module's tables are written only by that module's functions; cross-module reads go through views or functions. A static test greps migrations to enforce it (cheap, effective).

## 8.3 Data and workflow designs for the top gaps

**Clinical finalisation (G01-G03).** States: appointment `in_consultation` → *finalise* → encounter `signed`, note version signed, appointment `completed`; corrections via **amendment** (new note version, status `amended`, reason). Prescriptions: `signed` → `void` (reason) → replacement version `superseded` chain. Append-only triggers on notes, items, history, audit, ledgers.

**Audit (G04).** One writer function reading `current_setting('hms.request_id')`, role, branch; `result in ('success','denied','failed')`; `prev_hash`, `row_hash` (sha-256 over prior hash + canonical row text); `retention_class` (`security`, `clinical`, `http`); a read function returning actor display names; no payloads, never PHI beyond ids. Denials written by the route's error path via the service client so they survive rollback.

**Walk-in and queue (G07).** `queue_entries` per doctor per day with unique token, priority (`normal|senior|urgent`), status machine `waiting → called → in_consultation → done | skipped | no_show`, link to an optional appointment. Reception and doctor screens share one list. Booked patients enter the queue on check-in (keeping the existing token trigger's counter, `012:6-15`). Capacity-per-slot is **not** added unless the hospital runs wave scheduling.

**Identity (G08, G09).** DOB and sex required; `patient_relationships(owner_user, patient, relation)` for dependents; duplicate warnings with reasoned override; contact normalisation; `patient_identifiers(system, value)` ready for ABHA; Luhn check digit on new MRNs.

**Billing (G11-G13).** Per-FY invoice sequence, receipts, credit notes, reversal records, cash sessions, richer webhook handling. Still integer paise, still one invoice per appointment for consultations; a future `invoice_items` expansion serves pharmacy/lab.

## 8.4 Cross-cutting

| Concern | Decision |
|---|---|
| AuthN | Keep Supabase Auth. Staff accounts are invite-only, factor verified before roles attach; recent-AAL2 required for money, role and invite actions |
| AuthZ | Keep branch-scoped RBAC + care assignment; add policy for doctor-to-doctor chart sharing; generated "who may call what" test |
| Errors | Keep fixed error-code tables; add error codes for new RPCs; never return `error.message` |
| Observability | JSON logger (request id, route, status, duration, code), alerting on symptoms; no payloads |
| Config | Env validated at boot in one module (fail fast), with a staging/prod diff checklist |
| Testing | Local Supabase/Postgres in CI for SQL and concurrency tests; Playwright against live-mode staging with synthetic data |
| Privacy | Retention table, DSR export, consent versions, purge jobs |
| i18n | Keep curated static strings; add `language` to CMS entries; reviewed Hindi first for patient flows |

## 8.5 Future expansion seams (no code now)

| Future module | Seam to leave open today |
|---|---|
| Pharmacy / inventory | `prescription_items` already structured; add a nullable `medicine_id` to a future `medicines` table; dispensing as new tables referencing items, never altering issued Rx |
| Laboratory | `service_requests` / `results` tables keyed by encounter; reuse `documents` for report PDFs; results immutable with amendment chain (same pattern as notes) |
| IPD | `admissions`, `beds`, `wards` referencing `patients` and `encounters`; the queue model is OPD-only so keep it separate |
| ABDM (ABHA, health records, consent) | `patient_identifiers` holds ABHA number/address; consent artefacts map to `consent_records`; an **outbound adapter module** assembles FHIR bundles from signed encounters, Rx, documents; verify the current ABDM specification and sandbox onboarding before design (not evaluated here) |
| FHIR | Keep stable internal ids; add a read-only mapping layer (SQL views or TypeScript mappers) from signed records to FHIR `Patient`, `Encounter`, `Observation`, `Condition`, `MedicationRequest`, `DocumentReference`, `AuditEvent`; consider `@medplum/fhirtypes` (Apache-2.0) for types only |
| Multi-branch | Schema is already branch-scoped; the app pins one branch via env (`HMS_BRANCH_CODE`), so a branch switcher is UI work plus tests |
| Insurance / TPA | separate module; do not extend `invoices` ad hoc |

## 8.6 What not to do

- Do not adopt Medplum, CARE, OpenMRS or Bahmni as a platform: each would replace the data model, auth and UI (re-platforming, plus licence and operations burden).
- Do not add Redis or a message broker: the cron-driven outbox with SQL leases (`013`) fits the volume.
- Do not move logic out of SQL into Node: it would weaken the single authorization boundary that is the best property of this codebase.
- Do not start pharmacy, lab or IPD before Gates A and B are met.
