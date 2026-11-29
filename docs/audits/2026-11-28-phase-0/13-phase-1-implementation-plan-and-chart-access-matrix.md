# Phase 0 / Deliverable 13: Recommended Phase 1 plan and draft chart-sharing access matrix

**Proposal only. Nothing in Phase 1 is authorised.** Phase 1 = security and clinical integrity (report 11). Method per `CLAUDE.md`: spec first, thin vertical slices, test first (the failing suite-07 test is each slice's red test), append-only migrations `202611240019+`, `hms-role-security-review` before each merge, `pnpm test:db` plus the standard gate green on every slice, hosted staging read-only verification before the phase closes. No push, merge or deploy without approval.

## A. Draft access matrix for approval (blocks tasks 4-6)

Reading of terms: **TD** = treating doctor with an *active* care assignment; **CC** = same doctor within the *continuing-care window*; **ED** = doctor whose assignment *expired or was revoked*; **OD** = doctor with no relationship; **Rec/Bill/Admin/Nurse/CMS** = receptionist, billing, super-admin, nurse, content manager; **Pt** = the patient.

Assignment lifecycle proposed (values to be set by clinical lead, configurable per branch):
- Created when a booking is confirmed (as today). Active until `valid_until`.
- `valid_until` = end of the latest visit + continuing-care window **N days (proposal 90, for approval)**; extended by a new confirmed visit or by a follow-up date recorded by the doctor (follow-up date + window).
- Ended early by: cancellation with no other active visit (as today); explicit revocation by the treating doctor or the designated medical-records custodian (role to be decided; super-admin may *not* read the chart but may be allowed to *revoke* administratively, audited: decision needed).
- Never crosses branch or organisation.

| Data / action | TD | CC | ED | OD | Rec | Bill | Admin | Nurse | CMS | Pt |
|---|---|---|---|---|---|---|---|---|---|---|
| Search patient by exact MRN | yes | yes | no | no | admin-metadata only (name, MRN, visits, no clinical text) | no | no | undecided | no | self |
| Own unsigned draft notes | author only | author only | author only | n/a | no | no | no | no | no | no |
| Other doctors' unsigned drafts | no | no | no | no | no | no | no | no | no | no |
| Signed notes of any doctor (same branch) | yes | yes | no | no | no | no | no | undecided | no | released parts |
| Diagnoses, vitals (signed visits) | yes | yes | no | no | no | no | no | undecided | no | released parts |
| Allergies and conditions (shown while prescribing) | yes | yes | no | no | no | no | no | undecided | no | self |
| Issued prescriptions (any doctor) | yes | yes | no | no | register metadata, no clinical instructions edit | no | no | no | no | released |
| Released documents | yes | yes | no | no | no | no | no | no | no | released |
| Unreleased documents | uploader + TD | uploader + CC | no | no | no | no | no | no | no | no |
| Edit another doctor's signed record | no | no | no | no | no | no | no | no | no | no |
| Amend own signed record | yes (new version, reason) | yes | no | no | no | no | no | no | no | no |
| Void/supersede own prescription | yes (reason) | yes | no | no | no | no | no | no | no | no |
| Read audit trail of chart reads | no | no | no | no | no | no | yes (audit.read, no clinical content) | no | no | own access log (proposal) |
| Break-glass emergency access | not provided | | | | | | | | | |

Rules: every chart read is audited with actor, patient, branch, request id; search returns the same neutral answer for "no such MRN" and "no access"; access is evaluated in the database on every call (no cached UI role); revocation is effective on the next call; clinical text is never returned to roles marked "no". **Questions for approval:** window length; who may revoke; nurse scope (delegation is not designed yet); whether the patient can see an access log.

## B. Task breakdown

Sizes: S <= 2 days, M 3-8 days. Dependencies in brackets.

| # | Task | Acceptance criteria | Verification | Size |
|---|---|---|---|---|
| 0 | **Approve** access matrix, assignment values, MFA onboarding process, nurse/CMS decisions | signed decisions recorded in a short ADR | owner sign-off | owner |
| 1 | Fix `verify_live.sql` for migration 018 (V-1) and run all four verify scripts in the db workflow | scripts pass on a fresh stack; fail if a grant regresses | CI run; local run | S |
| 2 | Least privilege: remove `patients.demographics.read` from super-admin; record nurse and content-author decisions in the spec | D-1 test (07-1) passes; 03 matrix still 40/40 | `pnpm test:db`, `test:db:defects` | S [0] |
| 3 | Immutability triggers on notes, prescriptions, items, diagnoses, vitals, status history, audit, payments, refunds, webhook events with allow-listed transitions (void/supersede only through their RPCs); `REVOKE` write on the owner path where Supabase allows | D-2 test passes; legitimate flows (suite 04/05) still pass; trigger cannot be bypassed by `service_role` | suites 04/05/07 | M |
| 4 | **Audit core**: request-context helper; denial/failure events that survive rollback; per-stream hash chain with concurrency-safe append; external checkpoint export; verification function; retention class; readable view with actor names | D-5 tests pass; 50 parallel audited calls leave an unbroken chain; tampering detected; documented limits (no protection from a privileged administrator beyond detection with external checkpoints) | new concurrency + tamper tests | M-L (split 4a-4d) [3] |
| 5 | **Staff onboarding**: invite-bound factor enrolment, role attached only after verification, independently verified identity step, audited recovery; deny enrolment path for accounts that already hold roles | D-11 test (07-12) passes; admin can onboard a new staff member end to end on staging; recovery drill documented | suite 07 + manual drill | M [0] |
| 6 | **Care-assignment lifecycle** and shared history read per the approved matrix (expiry, renewal, revocation, signed-only, audited reads) | matrix rows verified by a new 'chart-sharing' test file generated from the approved table | new suite 08 + `hms-role-security-review` | M [0,7] |
| 7 | **Encounter finalisation + amendment** (G01) | D-3 test passes; finalised records reject edits; other authorised doctors see signed notes; amendments keep originals | suites 04/07 | M [3] |
| 8 | **Prescription void and supersede** as distinct, original retained (G02) | D-4 test passes; originals unchanged and retrievable; patient sees current valid version | suite 07 + new tests | M [3,7] |
| 9 | **Allergy and condition visibility** in the prescribing flow (API + UI banner) | allergy list returned with the prescribing context and always rendered; test with a patient having an allergy | API test + Playwright demo test | S-M |
| 10 | **Clinical version-conflict protection** (base version required on save; stale save refused without loss) | two saves from one base: one wins, the other gets a conflict and keeps its text | new concurrency test | S |
| 11 | Step-up authentication (recent AAL2) for refund approval, role changes, invites; membership deactivation with session revocation | stale-AAL2 test refused; deactivated user's next call refused and token refresh fails | suite 03/06 additions | M |
| 12 | Hosted staging read-only verification of grants/RLS using the suite 01-02 queries; record outcomes | hosted equals local expectations or differences are filed | owner-approved read-only run | S [access] |

## C. Checkpoints

After tasks 1-3: standard gate green, `test:db` green, defects D-1/D-2 closed. After 4-5: audit and onboarding drills on staging. After 6-8: access matrix test file green, no unsigned-draft leakage, `hms-role-security-review` report clean. After 9-11: simulated prescriber day on staging (synthetic) with allergy, conflict and void/supersede cases. Phase exit: all of D-1..D-5, D-11, V-1 closed, suite 07 reduced to the Phase 2-3 defects, hosted verification done, owner review.

## D. Risks

| Risk | Mitigation |
|---|---|
| Immutability triggers break legitimate flows (void, finalise) | design allow-listed transitions first; keep suite 04/05 as the safety net |
| Hash chain under concurrency becomes a bottleneck | per-stream chains and batching decided in task 4a with a load test |
| Matrix not approved in time | task order lets 1-5, 9-11 proceed; 6-8 wait |
| Hosted staging unavailable | local proof only; no gate may close on local evidence alone |
| Old data in the hosted project predating triggers | one-off audit script (read-only) before enabling triggers there |
