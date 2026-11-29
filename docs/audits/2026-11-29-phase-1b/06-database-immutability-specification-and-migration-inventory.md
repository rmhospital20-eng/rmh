# Phase 1B / Deliverable 6: Database immutability specification and migration inventory (slice 1B.3, defect D-2)

Migration `202611240022_record_immutability.sql`. Tests: `tests/db/12-immutability.test.cjs` (20), the original D-2 reproduction (passing), suites 04 and 05 (legitimate flows), populated upgrade paths.

## Method

The lifecycle of every protected table was mapped **before** any trigger was written, by listing every function that issues UPDATE or DELETE against it. Findings: every existing function only **inserts** clinical and audit rows, and only **advances status** on finance rows. Rules are **content-based**: a trigger decides from OLD and NEW alone, so no session variable or caller-supplied flag can reopen a row. They apply to every role, including `service_role` and the SECURITY DEFINER functions that run as the owner.

## Lifecycle specification

| Table | INSERT | UPDATE | DELETE / TRUNCATE |
|---|---|---|---|
| `clinical_notes`, `encounters`, `prescriptions`, `prescription_items`, `vitals`, `diagnoses`, `appointment_status_history`, `invoice_items`, `audit_logs`\*, `security_events`\*, `care_assignment_events` | yes (a correction is a new row: new note version, amendment, superseding prescription) | **never** | never |
| `payments` | yes | `status` only, along: pending → captured / failed / reconciliation_required; reconciliation_required → captured / failed / (partially_)refunded; captured → partially_refunded / refunded; partially_refunded → partially_refunded / refunded. Amount, currency, method, provider reference, invoice link never change | never |
| `refunds` | yes | `status` along the refund graph; `provider_refund_id` and `approved_by` may be filled **once** (NULL to value); amount, payment, reason, key never change | never |
| `invoices` | yes | `status` (draft → issued / void; issued → settled / void), `order_claim`, `order_claimed_at`; number, total, owner, currency, dates never change | never |
| `payment_orders` | yes | `status` along created → paid / failed / expired / reconciliation_required; paid → reconciliation_required / expired (second capture, refund); reconciliation_required → paid / failed / expired; facts never change | never |
| `webhook_events` | yes | `state`; once `processed` it is final and a duplicate re-stamp **keeps the first processing time**; facts never change | never |
| `paper_prescription_archive` | yes | verification set **once** | never |
| `prescription_handover`, `audit_chain_heads` | yes | none (heads advance one step at a time) | never |

\* chained tables: the only permitted update is the one-time seal of an unsealed row (chain columns only; report 8).

Clinical finalisation (`signed_at`, encounter status) and prescription void/supersede have **no function yet**, so nothing may change those rows now, not even a status the future function will need. **Phase 1C ships its controlled transition functions together with a migration that relaxes exactly those triggers** and tests them; this phase does not pre-authorise them.

TRUNCATE is refused on all 21 protected tables (statement-level trigger).

## Two real problems found and fixed by running the legitimate flows

1. A duplicate webhook delivery re-stamps `processed_at`: rejecting it broke idempotent capture. Fixed by keeping the first time rather than refusing (suite 04 test 7).
2. A second capture on an already-paid order legitimately moves the order to `reconciliation_required` (money received twice). The first graph forbade it, which **silently turned the reconciliation record into an error**; the D-8 reproduction "unexpectedly passed" and exposed it. Graph widened to the real flows of migrations 007, 010 and 018; a regression test now pins the legitimate behaviour.

## Threat model, stated honestly

| Actor | Result |
|---|---|
| Browser roles, `service_role` through the API | no table privileges at all (Data API closed); catalogue test asserts no UPDATE/DELETE/TRUNCATE/INSERT grants |
| The application's own functions (owner) | bound by the triggers; legitimate transitions still work (suites 04, 05) |
| Ordinary owner DML | refused (every tamper case in suite 12 runs as the owner) |
| A superuser or owner who **disables the trigger**, alters the table or restores a backup | **not prevented.** Detection of that actor is the audit hash chain with external checkpoints (report 8). Owner/privilege restriction beyond this depends on hosting (Supabase does not offer a separate non-superuser table owner for definer functions without re-owning all 130+ functions); revoking the owner's own UPDATE/DELETE on append-only tables would add a speed bump on the hosted platform but has **no effect on a superuser** and was not applied: hosted-unverified, not claimed. |

## Test harness change

`destroySyntheticData` (guarded, disposable database only) sets `session_replication_role=replica` for its truncate loop only, then resets it so Auth's cascades still run. Found by a failed setup (orphaned Auth identities) and fixed before use.

## Migration inventory (all append-only; 001 to 019 untouched)

| Migration | Phase | Summary |
|---|---|---|
| 019 | 1A | staff onboarding, recent MFA, security events |
| 020 | 1B.1 | operation grants, session-bound upload and invite, administrator safety, attempt limits, incident function |
| 021 | 1B.2 | D-1, nurse, content separation, custodian role |
| 022 | 1B.3 | immutability triggers (D-2) |
| 023 | 1B.4 | audit and security chains, request context, durable denials, checkpoints (D-5a, D-5b) |
| 024 | 1B.5 | care-assignment lifecycle and policy windows |
