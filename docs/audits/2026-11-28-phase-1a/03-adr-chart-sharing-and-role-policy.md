# Phase 1A / Deliverable 3: ADR-0001, chart-sharing and role policy

## Status

**Accepted as target policy** by the owner's Phase 1A authorisation (2026-11-28). **Not implemented in Phase 1A.** Implementation belongs to Phase 1B (assignment lifecycle, immutability, audit) and Phase 1C (finalisation, signed history). The 90-day window and the medical-records custodian role are the owner's proposed operational defaults; **the hospital's clinical lead must confirm them** (owner action). This ADR amends the *draft* matrix in Phase 0 report 13, which is preserved unchanged as historical evidence.

## Context

Doctors need the longitudinal record of a patient they are treating, including what colleagues signed. Unrestricted access would expose patients' records to every doctor forever. The existing system gives a doctor access only through an active care assignment tied to their own booking.

## Decision

Controlled shared longitudinal medical records.

### Care relationship lifecycle

| Stage | Meaning |
|---|---|
| Appointment confirmed | **Pending** care relationship. Scheduling information only; no clinical history |
| Verified check-in, or explicitly authorised pre-visit review | Clinical access **activated** |
| Consultation in progress | previous signed history available |
| Consultation finalised | **90-day continuing-care window starts** (default; configurable within an approved hospital policy) |
| Follow-up | a new verified encounter or an explicitly authorised renewal extends the relationship; the renewal records reason, actor, expiry and scope |
| Expired or revoked | all chart access ends |

Rules: searching or viewing never extends access; cancelling an appointment ends only the relationship created by that appointment and never another valid one; explicit revocation takes effect on the **next database request**; no lifetime access; no cross-branch or cross-organisation access; every grant, renewal and revocation records actor, time, reason and previous state.

### What an actively assigned or continuing-care doctor may see

Demographics needed for treatment; **signed** consultations from previous doctors; signed diagnoses and observations; allergies and relevant conditions; previous issued prescriptions; documents approved for clinical sharing.

### Matrix (doctors)

| Data or action | Active treating | Continuing-care | Expired / revoked | Unrelated |
|---|---|---|---|---|
| Search patient by exact MRN | yes | yes | no | no |
| Own unsigned notes | yes | yes | **no** (preserved, not accessible) | no |
| Other doctors' unsigned notes | no | no | no | no |
| Signed consultation history | yes | yes | no | no |
| Allergies and diagnoses | yes | yes | no | no |
| Previous prescriptions | yes | yes | no | no |
| Clinically authorised documents | yes | yes | no | no |
| Edit another doctor's record | no | no | no | no |
| Amend own signed record | yes (new version, reason) | yes | **re-authorisation required** | no |
| Void or replace own prescription | yes | yes | **re-authorisation required** | no |
| Delete historical records | no | no | no | no |

**Change from report 13:** an expired or revoked doctor no longer reads even their *own* unsigned drafts through normal access; the record is preserved and a narrowly scoped, audited re-authorisation is the only way back. Unsigned drafts additionally require a valid relationship. All original records are retained. **No break-glass** access is authorised.

### Who may revoke or renew

| Role | Authority |
|---|---|
| Treating doctor | relinquish their own assignment |
| Designated medical-records custodian | revoke, or approve a justified renewal (a narrowly scoped permission, not a new department) |
| Super-admin | administrative revocation and staff deactivation; **no medical-chart access** |
| Receptionist | appointment management only |
| Patient | submit a privacy or access-review request |
| Billing, nurse | none |

### Roles kept simple for the first release

* **Nurse:** workflow deferred. No active nurse accounts until a delegation model is approved. No patient medical history, registration, prescription or doctor-leave access by default.
* **Content manager:** create and edit drafts, submit for review. Medical content needs a separately authorised clinical reviewer; publishing is a separate administrative action; cannot approve own medical content. No patient, billing or clinical access. **Super-admin does not inherit content-author permissions.**
* **Patient access log:** record the data needed (actor, time, scope) in Phase 1B; the patient-facing screen is deferred.

## Consequences

* Phase 1B must add: assignment expiry, renewal, revocation, custodian permission, signed-only visibility, read auditing, and the least-privilege fix for D-1.
* Phase 1C must add: encounter finalisation (D-3) and prescription void/supersede (D-4) before any shared signed history exists.
* Changing the matrix later requires a new ADR that supersedes this one; do not edit this file's decisions silently.

## Open questions for the owner

1. Clinical lead's confirmation of the 90-day default and its configurable range.
2. Who is the medical-records custodian (a person, not a department)?
3. Re-authorisation after expiry: who approves, how quickly, and is a patient notice required?
4. Does the hospital want the nurse role removed from the invite list now, or only blocked from provisioning at Phase 1B?
