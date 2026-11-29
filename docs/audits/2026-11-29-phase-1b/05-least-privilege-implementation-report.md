# Phase 1B / Deliverable 5: Least-privilege implementation report (slice 1B.2, defect D-1)

Migration `202611240021_least_privilege_roles.sql`. Tests: `tests/db/11-least-privilege.test.cjs` (14), the matrix suite 03 (spec revision 3), the original D-1 reproduction (now passing, listed `fixed` in the defect manifest).

## Changes

| Policy (ADR, report 2) | Implementation | Test |
|---|---|---|
| Super-admin has no implicit patient or clinical access (D-1) | `patients.demographics.read` removed from `super_admin` (it had been added by migration 009). Reception keeps it. | `hms_staff_patients` denied for admin1, allowed for reception; catalogue sweep: no clinical/patient permission is held by `super_admin` |
| Super-admin does not author content | `cms.manage` removed from `super_admin`; admin1 is now an explicit "denied" in the independent spec (it was "unspecified, owner decision") | `hms_content_save` denied for admin1 |
| Content authoring, medical review and publishing are separate | Permissions already separate (`cms.manage` / `cms.review` / `cms.publish`); now also separate **people**: `created_by` and `last_edited_by` recorded; the reviewer must not be either; the publisher must not be either; `content_manager` and `doctor` cannot be combined in one account | author cannot review; reviewer cannot publish; author holding review or publish rights cannot pass their own text on (rights granted temporarily by the owner in the test); draft is locked once submitted |
| Nurse provisioning disabled | Invitation refuses `nurse`; approval refuses a legacy invitation planned for `nurse`; `hms_v3_roles` refuses a **new** nurse assignment (existing nurse accounts and the role key remain, so nothing existing breaks); the UI and route enums no longer offer it | invite, role change and a pre-021-style invitation all refused at the database boundary |
| Medical-records custodian | New role `records_custodian` with permission `records.custodian`; assigned to nobody; only an existing doctor of the branch can hold it; the custodian cannot designate another custodian; `records.custodian` is a sensitive permission (recent TOTP) | designation rules; the custodian approves access but is **not** given the chart |
| Generic role management cannot bypass onboarding, nurse, administrator or custodian restrictions | `hms_v3_roles` hardened twice (020, 021): target onboarding must be active; cannot grant or remove `super_admin`; nurse and custodian rules above | suites 10 and 11 |

## Reporting and indirect exposure review

Functions reachable by `super_admin` that return patient-identifying data: the appointment list, queue and invoice views show patient names to administrators and billing for scheduling and money (the independent spec, approved in Phase 0, lists these as operational access). They do **not** include clinical notes, diagnoses, prescriptions, history, documents or the patient search. Treated as accepted operational access and recorded as residual R-12 (report 13): if the owner wants administrators limited to opaque references there too, that is a separate decision and change.

## Compatibility

Existing nurse1, content1 and every other fixture account keep working. The independent access spec changed only where this report cites the ADR: super-admin patient list (D-1) and super-admin content authoring. No migration 001 to 019 file was edited.
