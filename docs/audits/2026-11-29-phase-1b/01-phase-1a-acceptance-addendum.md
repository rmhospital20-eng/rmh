# Phase 1B / Deliverable 1: Phase 1A acceptance addendum

Recorded status: **`PHASE_1A_LOCAL_ACCEPTED_HOSTED_VERIFICATION_PENDING`**.

The owner reviewed the thirteen Phase 1A reports and execution evidence in `docs/audits/2026-11-28-phase-1a/` and accepted them as local evidence: 152 database tests, 75 demo-mode Playwright tests, reproducible migrations, populated upgrade from 018. D-11 is accepted as fixed locally and regression-guarded; V-1 is accepted as fixed. **This is not production readiness and authorises no deployment, hosted migration, real patient processing or live payment.**

## Corrections carried forward (the earlier folders are unchanged)

| Item | Correction |
|---|---|
| Defect count | Phase 1A report 11 said "12 open defects". Precisely: **11 distinct open product defects** after D-11, represented by **12 failing reproductions**, because D-5 has two reproductions (D-5a, D-5b). Report 13 of this folder counts defects and reproductions separately. |
| Role removal vs sessions | The Phase 1A summary said role removal deletes sessions; its report 5 said it only takes effect on the next database call. Those are different guarantees. Resolved in report 3 section 3: role removal now deletes the user's sessions in the database and never bans the Auth account. |
| Test count | The 91-test Phase 0 baseline and the 152-test Phase 1A suite are retained; every Phase 1B suite is additive. The expectations that had to change are listed in report 12 with the approved requirement each follows from. |

## What stays open (unchanged by this phase)

Hosted verification (R-5), GitHub CI execution, full secret scanning, and the owner decisions in report 14. Nothing in Phase 1B contacted a hosted service, ran a linked-project command, used a real credential, or committed, pushed, merged or deployed anything.
