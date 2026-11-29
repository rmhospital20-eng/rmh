# 2. Open-source HMS comparative analysis

Method: blobless shallow clones (`git clone --depth 1 --filter=blob:none`) of each default branch on 2026-11-28, read via `git show` / `git ls-tree`. Nothing was installed, built or run. Release history was **not** reviewed (shallow clones carry one commit); version and maturity statements below come only from files read. "Verified" means I read the cited source; "claim" means a README/document statement I did not verify.

## 2.1 Reviewed commits and licences

| Repository | Reviewed SHA | Commit date | Root licence file | Depth of review |
|---|---|---|---|---|
| ohcnetwork/care | `ddfd840dbe314b4e53d2a719d2138324d970634b` | 2026-11-23 | MIT | Source: scheduling, tokens, identifiers, base model, file upload |
| ohcnetwork/care_fe | `5e02f9aa4f690e08375da310511e14606985f788` | 2026-11-26 | MIT | Licence and tree only |
| medplum/medplum | `ad123ee318cfacb43f4933347fb56ad38651686d` | 2026-11-27 | Apache-2.0 (`LICENSE.txt`, `NOTICE`, SPDX headers) | Source: access policy, repo (history, audit events), presigned storage |
| Bahmni/bahmni-core | `bb0ca5e8dbe65c815f15b8a844555470ba6b72c3` | 2026-11-25 | MPL-2.0 | Source: identifier uniqueness, document service |
| Bahmni/bahmni-docker | `84b0559a76d43c6795df8c6302d52ad8292c4832` | 2026-11-04 | MIT | Licence and tree only |
| openemr/openemr | `e726274804f52587d0ccb5fba9e8783ebe9f72b3` | 2026-11-27 | GPL-3.0 | Source: patient id allocation, audit logger |
| openmrs/openmrs-core | `f176b30b5c60028d75d8687c66eb743774bedc59` | 2026-11-27 | MPL-2.0 + "Healthcare Disclaimer" section | Source: Luhn validator, voiding, immutability interceptor |
| openmrs/openmrs-esm-patient-management | `8c52cf07940bf2850a026be905d0cfd76efff8ab` | 2026-11-28 | MPL-2.0 | Source: queue entry types; tree for appointments/registration |
| earthians/marley | `3011ef50b7f0bf41f7db13b404db281277f01c6a` | 2026-11-28 | GPL-3.0 | Source: patient appointment overlap logic |
| Globussoft-Technologies/medcore | `2031184e6418a32eb518ad44eaf13cf91d0e937a` | 2026-08-07 | **AGPL-3.0** | Source: Prisma schema (appointments), booking route, audit middleware |
| Nirmitee-tech/EHRConnect | `ac19769a0ea68616032e848ea9c12003b6102897` | 2026-08-31 | Apache-2.0 (+ `NOTICE`) | Source: audit migration, README disclaimers; tree |
| pvtltdpratik/clinicdesk | `c92037d321383f286d854e1cda0c9dfbdb2f6335` | 2026-10-25 | **None** | Tree and commit only |
| zaidswe/hospital-management-system | `bc117c975e13e48c710a9d46f9fc8eda7c56de4b` | 2026-09-07 | **None** | Tree and commit only |
| Owinovative/invinceible_core_hms_v2 | `4b7c4f8acb393d46d085ba0373cca6bd1cd64fa9` | 2026-07-23 | MIT | Tree, README claims, migration list |

Reviewing these as "established" projects requires caution: popularity and maturity were not measured here (no stars, release cadence, issue data). The three secondary repositories at the bottom are small and, for two of them, frontend-only (see 2.3).

## 2.2 Primary references: verified behaviour

### CARE (ohcnetwork/care): Django, MIT

| Topic | Verified in source | Meaning for RM |
|---|---|---|
| Booking concurrency | `care/emr/api/viewsets/scheduling/availability.py:132-170` (`lock_create_appointment`): a **Redis/cache lock per resource** (`Lock(f"booking:resource:{id}")`, `care/utils/lock.py:12-30`, `cache.set(..., nx=True)`, raises HTTP 423 if held) wrapping `transaction.atomic()`; capacity counter `allocated >= tokens_per_slot`; "patient already has a booking for this slot" check | Capacity-per-slot is a useful model (several patients per time window) that RM lacks. The lock is advisory and coarse (whole resource); RM's database constraints and row locks are stronger |
| Cancel | `.../booking.py:188-205`: decrement `allocated` inside `atomic()` | Same counter pattern; RM does not need it for 1:1 slots |
| OPD tokens | `.../booking.py:298-345`: token generation under `Lock(f"booking:token:{queue.id}")`; `care/emr/models/scheduling/token.py`: `TokenQueue` (per resource per date), `TokenSubQueue` (rooms), `TokenCategory`, `Token.get_next_number()` counts deleted tokens so numbers are never reused | Queue, sub-queue (room), category (priority class) is a clean decomposition. Never-reuse numbering is a good rule |
| Patient identifiers | `care/emr/models/patient.py:163-180` (`PatientIdentifierConfig`, `PatientIdentifier`); defaults generated from an expression using `PatientIdentifier.objects.filter(config=...).count()` (`resources/patient_identifier/default_expression_evaluator.py`) | Configurable identifier types per facility is a good extensibility idea (ABHA later). **Count-based generation is race-prone**, RM's sequences are better |
| Base model | `care/emr/models/base.py`: `history` JSON, `meta` JSON, `created_by`, `updated_by` on every model | Cheap provenance on every row; RM only has some `*_by` columns |
| Files | `care/emr/api/viewsets/file_upload.py:61-113`: per-file-type `file_authorizer(...)` on create/update/retrieve, `mark_upload_completed` two-phase flow, `is_archived` filter | Two-phase upload and archive-not-delete match RM's needs |
| Not read | consent, encounter authz, invoice, payment reconciliation, inventory (present in tree) | Do not infer behaviour |

### care_fe (ohcnetwork/care_fe): React, MIT. Licence and tree only; no UI behaviour verified.

### Medplum: TypeScript, Apache-2.0

| Topic | Verified | Meaning |
|---|---|---|
| Access control | `packages/server/src/fhir/accesspolicy.ts` (`getAccessPolicyForLogin:174`, `buildAccessPolicy:210`): per-resource policies with `criteria`, `readonly`, `readonlyFields`, `hiddenFields`, `writeConstraint` (e.g. `hiddenFields: ['passwordHash','mfaSecret']`, `:417`) | Field-level hide/readonly is stricter than RM's function-level checks. For RM, expressing the same as SQL views/columns per RPC is enough |
| Versioning | `packages/server/src/fhir/repo.ts:926-1043`: every resource type has a `<Type>_History` table keyed by `versionId`; `vread`; optional `ifMatch` version precondition (`:1054`) | Optimistic concurrency for clinical edits and full version history |
| Audit | `repo.ts:670-704` `logEvent(Create/Read/Update/History...)` with success and failure outcomes; `util/auditevent.ts` builds FHIR `AuditEvent` | RM logs most writes, **no failures/denials**, and not in a FHIR-mappable shape |
| Storage | `packages/server/src/storage/presign.ts:18-35`: presigned URL with `Expires` and signature | Same pattern as RM's 60 s Supabase signed URL |
| Note | Server is a FHIR platform needing its own Postgres/Redis; adopting it would be a re-platform, not a module | Out of scope per brief |

### Bahmni (bahmni-core MPL-2.0, bahmni-docker MIT) on OpenMRS

| Topic | Verified | Meaning |
|---|---|---|
| Identifier uniqueness | `bahmnicore-omod/src/main/resources/V1_24__AddUniqueConstraintToPatientidentifier.sql`: `UNIQUE (identifier)` on `patient_identifier`, added in a *later* migration (the need was discovered after release) | RM has `UNIQUE(organization_id, mrn)` from day one (`001:78`) |
| Documents | `bahmnicore-api/.../PatientDocumentServiceImpl.java:73-117`: server-generated UUID in filename, `sanitizePathComponent` on encounter type and format | RM uses a random UUID object name and a `<org>/<patient>/` prefix check (`014:47`, `017:89`) |
| bahmni-docker | licence and file tree only | no claim |

### OpenEMR (PHP, GPL-3.0)

| Topic | Verified | Meaning |
|---|---|---|
| Patient id | `src/Services/PatientService.php:149-155`: `SELECT MAX(pid)+1` | A known race pattern; **do not copy the idea** |
| Audit | `src/Common/Logging/EventAuditLogger.php`: log row plus a `log_comment_encrypt` row carrying a checksum (`:325`, `:745-752`), break-glass user handling (`:81-140`), optional ATNA sink (`src/Common/Logging/Audit/AtnaSink.php`) | Idea of per-entry checksum (tamper evidence), break-glass reasons, and sink abstraction. Source cannot be reused (GPL) |
| ACL | `src/Common/Acl/AclMain.php` present, not read | no claim |

### OpenMRS core (Java, MPL-2.0) and esm-patient-management (TypeScript, MPL-2.0)

| Topic | Verified | Meaning |
|---|---|---|
| Identifier check digit | `api/src/main/java/org/openmrs/patient/impl/LuhnIdentifierValidator.java` ("Regenstrief Institute's version of the Luhn Algorithm") | Luhn is a public algorithm; implement independently in SQL |
| Void, not delete | `BaseOpenmrsData.java`, `Voidable.java`, `api/handler/RequireVoidReasonVoidHandler.java` | Clinical rows are voided with reason and actor, never deleted; maps directly to RM's missing void/amend |
| Immutable entities | `api/db/hibernate/ImmutableEntityInterceptor.java:109` throws `UnchangeableObjectException` on edits to immutable fields | RM can achieve this with a trigger |
| Queue entry model | `packages/esm-service-queues-app/src/types/index.ts:190-203`: `QueueEntry` has `priority` (concept) + `priorityComment`, `status`, `sortWeight`, `startedAt`, `endedAt`, `locationWaitingFor`; separate call/requeue actions (`modals/call-modal/call-queue-entry.resource.ts`) | Template for RM's queue states (waiting → called → in consultation → done, priority and requeue) |
| Not read | appointments and registration apps beyond file names | no claim |

### Marley (earthians/marley, Frappe healthcare, GPL-3.0)

`healthcare/healthcare/doctype/patient_appointment/patient_appointment.py:151-210` validates overlaps in application code (`validate_overlaps`, `get_overlapping_appointments`): **check-then-insert with no database constraint**, so two simultaneous requests can both pass. It does contain two business rules worth noting: "patient already has an appointment booked for the same day" (`:164`) and optional per-service-unit overlap capacity (`overlap_appointments`, `service_unit_capacity`). RM has neither rule.

## 2.3 Secondary references

| Repository | What was verified | Value / caution |
|---|---|---|
| MedCore (AGPL-3.0) | `packages/db/prisma/schema.prisma:1996,2000`: `@@unique([doctorId, date, tokenNumber])` and `@@unique([doctorId, date, slotStart])`; `apps/api/src/routes/appointments.ts:545,721`: catch unique-violation `P2002`, retry up to 4 times, "same patient must not hold two" check; three booking modes (token, slot, calling) in the model comment at schema `:1920-1935`; `apps/api/src/middleware/audit.ts:59` writes `auditLog` | Same constraint-first approach RM uses; its **walk-in/calling mode** is the idea RM lacks. AGPL: no code reuse, and network-use clause makes it incompatible with a closed deployment |
| EHRConnect (Apache-2.0) | `ehr-api/src/database/migrations/20240101000005-audit_enhancements.js:39-43`: audit categories with `retention_days` (180 for HTTP requests, 2555 for data changes/auth/admin/security) and `capture_diffs`; README says deployment compliance "is your responsibility" | Retention classes per audit category and diff capture are worth copying as concepts. Node/Express + FHIR tables; a different architecture |
| ClinicDesk (no licence) | tree: 117 `.tsx`, 19 `.ts`, 1 test-like file, no backend or migrations seen | Frontend-only; unlicensed, so all rights reserved. Nothing to reuse |
| zaidswe/hospital-management-system (no licence) | tree: 74 `.tsx`, 20 `.ts`, no migrations | Frontend-only; unlicensed. Nothing to reuse |
| Owinovative/invinceible_core_hms_v2 (MIT) | tree: Prisma Postgres migrations (4 listed), 742 `.ts`; README *claims* lockout, idempotent M-Pesa callbacks, production secret validation (claims not verified) | Kenya-specific integrations (M-Pesa, DHA eTIMS). Pattern value only |

## 2.4 Documentation claims vs verified behaviour

| Claim | Where | Verified? |
|---|---|---|
| EHRConnect "designed to run in environments handling protected health information" but compliance is the deployer's job | EHRConnect README | Quoted accurately; no compliance verified |
| Owinovative: lockout, session tracking, idempotent payment callbacks | README "Production Priorities" | **Not verified** |
| MedCore double-booking prevented | (not claimed in README as far as read) | Verified in schema constraints and retry loop |
| OpenEMR audit is tamper-evident | (inferred from checksum) | Checksum exists; whether it is validated on read was not checked, so "tamper-evident" is not established |
| CARE booking is concurrency-safe | (inferred) | Safe only while the cache lock holds; cache failure or lock timeout (`LOCK_TIMEOUT`) is a window. No DB-level uniqueness on slot capacity was read |

## 2.5 Comparison on the requested focus areas

| Area | RM Hospital | Best reference approach | Verdict |
|---|---|---|---|
| Booking concurrency | DB exclusion + partial unique index + ordered row locks + idempotency key | MedCore (constraints + retry) is closest; CARE (cache lock + counter) weaker; Marley (check-then-insert) weakest | **RM ahead**; needs a real concurrency test |
| Patient identifiers | Sequences, `PT-`/`BK-` prefixes, unique per org, enumerable, no check digit, no identifier table | OpenMRS Luhn + identifier types; CARE configurable identifiers | Improve modestly |
| Clinical record integrity | Versioned notes and Rx snapshots, but no finalisation, no amend/void, no DB immutability | OpenMRS void + reason + immutable interceptor; Medplum `_History` + `ifMatch` | **RM behind** |
| Permission boundaries | Branch-scoped RBAC + AAL2 + assignment, enforced in SQL | Medplum field-level policy | RM adequate; add test matrix |
| Appointment lifecycle | Many states, scattered transitions | CARE statuses incl. in_consultation; Marley set_status | Centralise |
| OPD queue | Token on check-in, nothing else | ESM queue entry (priority, call, requeue); CARE token queues/rooms | **RM behind** |
| Financial reconciliation | Strong provider matching; narrow webhook set; no settlement/cash close | CARE `payment_reconciliation` (not read) | Partial |
| Private document storage | Private bucket, scan, signed URL after RPC | CARE two-phase + archive | RM adequate; add archive/retention |
| Audit logging | Writes success only, no context | EHRConnect retention classes + diffs; OpenEMR checksum; Medplum success/failure | **RM behind** |
