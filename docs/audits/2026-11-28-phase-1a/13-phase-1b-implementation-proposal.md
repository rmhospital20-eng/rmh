# Phase 1A / Deliverable 13: Phase 1B implementation proposal

**Proposal only. Nothing in Phase 1B, 1C or 1D is authorised.** Phase 1B = authorisation, care-assignment lifecycle, database immutability and audit security (primary defects D-1, D-2, D-5; policy in ADR report 3). Method as in Phase 1A: spec first, failing test first (the defect reproduction is the red test), append-only migrations `202611240020+`, `hms-role-security-review` before each merge, the standard gate plus `pnpm test:db`, defects manifest and the upgrade path green on every slice, hosted read-only verification before the phase closes. No push, merge or deploy without approval.

## Preconditions (owner)

1. Hosted read-only verification of Phase 1A's checks (R-5) approved, or an explicit decision to carry R-5 as an open risk into 1B.
2. Clinical lead confirms the continuing-care window; the medical-records custodian is named (ADR open questions).
3. Decision on nurse (remove from invite list now?) and content-manager scope (ADR report 3).

## Tasks

Sizes: S <= 2 days, M 3 to 8 days. Dependencies in brackets.

| # | Task | Acceptance criteria | Verification | Size |
|---|---|---|---|---|
| 1 | **Least privilege (D-1).** Remove `patients.demographics.read` from `super_admin`; keep receptionist as is; spec revision with the policy cited | `[G16/S-06]` passes and flips to `fixed`; matrix 03 still green | `test:db`, defects manifest | S |
| 2 | **Immutability (D-2).** Row triggers on notes, prescriptions, items, diagnoses, vitals, status history, audit, payments, refunds, webhook events with an allow-list of legitimate transitions (void/supersede only through their future RPCs); owner-path `REVOKE` where Supabase allows | `[G03/S-02]` passes; suites 04/05 (legitimate flows) still pass; `service_role` cannot bypass; **upgrade path** proves old rows survive | `test:db`, `upgrade.cjs`, new trigger bypass tests | M |
| 3 | **Audit core (D-5), split 3a to 3d.** (a) request-context helper (source of `correlation_id`); (b) denials and failures that survive rollback; (c) per-stream hash chain with concurrency-safe append and an external checkpoint export plus verification function; (d) readable view with actor names and `audit.read`. `security_events` joins as a second stream (report 5) | `[G04/S-01]` both reproductions pass; 50 parallel audited calls leave an unbroken chain; tampering is detected; limits stated (no protection from a privileged administrator beyond detection with externally held checkpoints) | new concurrency and tamper tests; load test for contention | M-L [2] |
| 4 | **Care-assignment lifecycle** per ADR: pending / active / continuing-care / expired / revoked; renewal with reason; revocation effective on the next call; custodian permission; cancellation never revokes another valid relationship; searching never extends access | new suite 10 generated from the approved table; each matrix row verified; `hms-role-security-review` clean | suite 10, role review | M [2,3] |
| 5 | **Patient access recording** (log only, no patient screen): actor, time, scope per chart read | rows recorded for each read RPC; no clinical text in the log | suite 10 | S [3] |
| 6 | **Role clean-up per ADR**: block provisioning of nurse accounts; content-manager draft/submit only; reviewer and publisher as separate permissions; super-admin loses content-author | role matrix spec revised and green | `test:db` | S-M |
| 7 | **Close R-2:** add the onboarding check to `hms_v3_document_add` and `hms_v4_paper_add` (or retire the actor parameter); shrink the allow-list test to one entry | allow-list test passes with fewer exceptions | suite 09 | S |
| 8 | **R-1 and step-up UX:** per-user attempt limiting for the confirmation code; inline step-up prompt in the admin screens | tests plus a browser test against a live local stack (R-8) | suite 09, new browser test | S-M |
| 9 | Hosted staging read-only verification (grants, RLS, auth-schema reads, MFA settings) | hosted equals local expectations or differences are filed | owner-approved read-only run | S [access] |

## Checkpoints

After 1 and 2: standard gate green, D-1 and D-2 closed. After 3: audit drills (tamper, concurrency) and a chain-verification report. After 4 to 6: matrix suite green, no unsigned-draft leakage, role review clean. After 7 and 8: R-1, R-2, R-8 closed or re-accepted. Phase exit: D-1, D-2, D-5 closed, upgrade path green with populated data, hosted verification done, owner review. **1C (finalisation, prescription void/supersede, allergy visibility, version conflicts) starts only after the 1B review.**

## Risks

| Risk | Mitigation |
|---|---|
| Immutability triggers break a legitimate flow (void, finalise) | design the allow-listed transitions first; suites 04/05 and the upgrade path are the safety net |
| Hash chain becomes a write bottleneck | per-stream chains and batching decided in 3c with a load test before enabling |
| Old data in a hosted project predates the triggers | one-off read-only audit script before enabling there |
| Matrix not approved in time | tasks 1, 2, 3, 7 and 8 do not depend on it; 4 to 6 wait |
| Hosted checks fail (B-1, B-2) | design change before any hosted migration; local proof is not enough to close the phase |

## Out of scope for 1B

Encounter finalisation, prescription void/supersede, allergy and version-conflict work (1C); walk-ins, patient identity, scheduler (Phase 2); invoice numbering and Razorpay reconciliation (Phase 3); pharmacy, laboratory, IPD, ABDM.
