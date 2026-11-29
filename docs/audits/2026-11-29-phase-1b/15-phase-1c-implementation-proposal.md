# Phase 1B / Deliverable 15: Phase 1C implementation proposal

**Proposal only. Nothing in Phase 1C, 1D or later is authorised.** Phase 1C = clinical finalisation, prescription correction, allergy visibility and version conflicts (defects D-3 and D-4), built on the Phase 1B foundations (relationship gate, immutability, audit chain, custodian). Method as before: specification first, the original reproduction as the red test, append-only migrations from `202611240025`, focused tests per slice and **one full gate at the end** (the owner's test-cadence preference), `hms-role-security-review` before the report, populated upgrade from 018 and 019, no hosted access, no commit, push, merge or deploy.

## Preconditions (owner)

1. Clinical lead confirms the 90-day continuing-care window, the 48-hour active window and what "finalised" means clinically (who may sign, whether a second review is ever needed).
2. The medical-records custodian is designated (or the owner accepts that custodian functions stay unused in 1C).
3. Decision on how a signed note may be **amended** (new version linked to the original, reason required, who may amend, for how long) and on what a **void** versus **supersede** of a prescription mean to the hospital.
4. Hosted read-only verification approved, or R-5 explicitly carried forward.

## Tasks

| # | Task | Acceptance | Verification | Size |
|---|---|---|---|---|
| 1 | **Finalisation (D-3):** controlled function `hms_v5_finalise_encounter`: assigned doctor, active or continuing relationship, recent authenticator check, an explicit attestation; sets note `signed_at`, encounter `signed`; calls `care_start_continuing`; recorded in both audit streams | the D-3 reproduction passes; an unsigned draft remains visible only to its author while active; nobody else sees an unsigned draft; **concurrent finalisation of one encounter: exactly one wins** | focused suite 15 first; trigger relaxation migration limited to exactly this transition | M |
| 2 | **Trigger relaxation, narrow:** allow only the finalisation update on `clinical_notes`/`encounters` and only the void/supersede status move on `prescriptions`, still content-based (no session flag) | every other update still refused (suite 12 stays green and gains the new allowed cases) | suites 12 and 15, upgrade path with populated data | S to M |
| 3 | **Amendment:** new note version linked to the signed one, reason required, original never altered; amendment access follows the relationship window or a custodian-approved correction (report 9) | original text byte-identical after amendment; colleagues see the latest signed version and the history | suite 15 | M |
| 4 | **Prescription void and supersede (D-4):** doctor-initiated, reason required, patient and pharmacy-facing views show the status; content immutable | the D-4 reproduction passes; a void cannot be un-voided; a supersede links old and new | suite 15 | M |
| 5 | **Allergy visibility:** allergies recorded at any visit are shown to every authorised clinician at the start of any later consultation, without exposing other history | an allergy recorded by doctor A is visible to doctor B in an authorised visit and not to an unrelated doctor | suite 15, matrix | S |
| 6 | **Version conflicts:** optimistic concurrency on drafts and amendments (a stale save is refused with the current version, never overwrites) | two doctors or two tabs: one wins, the other gets a conflict, nothing lost | concurrency test | S |
| 7 | **Carry-overs:** (a) rewrite the older raising RPCs in the commit-and-403 style per a contract review (R-9) for the functions touched by 1C first; (b) per-user limit on `hms_v5_audit_verify` (R-13); (c) decide R-12 | residual register updated | suites 13 and matrix | S to M |
| 8 | Integrated local verification: full gate, both upgrade paths, a live-mode browser test of finalise, amend and void, role review, updated registers, the Phase 1D proposal | as Phase 1B | the usual | S |

## Order and checkpoints

1 then 2 (finalisation is the foundation and the narrow relaxation), then 3 and 4, then 5 and 6, then 7 and 8. Checkpoint after 1 and 2: D-3 closed and the immutability suite still proves everything else is refused. Phase exit: D-3 and D-4 closed, upgrade paths green on populated data, role review clean, owner review.

## Risks

| Risk | Mitigation |
|---|---|
| Relaxing the triggers reopens history | the relaxation is content-based and tested negative-first: every update that is not the one allowed transition must still be refused |
| Finalisation without a clinical policy invents rules | preconditions 1 and 3 are the gate; tasks 1 to 4 do not start until answered |
| Doctors lose access after 48 hours on day one | resolved by finalisation (task 1) and the custodian |
| Chain contention under real load | production-scale load test planned before enabling at a hospital (R-14) |

## Out of scope for 1C

Walk-ins, patient identity and duplicate detection, the scheduler (Phase 2); invoice numbering and reconciliation (Phase 3); pharmacy, laboratory, IPD, ABDM; patient-facing access-log screen; any hosted deployment.
