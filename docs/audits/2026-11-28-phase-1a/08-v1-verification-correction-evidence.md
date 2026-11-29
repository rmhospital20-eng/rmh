# Phase 1A / Deliverable 8: V-1 verification-script correction (task A1)

## Defect

`supabase/tests/verify_live.sql` failed on a **correctly migrated** database: `ERROR: Invalid workforce/patient RPC privilege: hms_book_self`. The script listed `hms_book_self` and `hms_cancel_self` among functions that `authenticated` must be able to execute. Migration 018 (`202611240018_cancellation_policy.sql`, lines 177 onward) intentionally revokes both in favour of the policy-aware `hms_v4_*` replacements, and `verify_cancellation_history.sql` already asserts the same. The Phase 0 failure log is preserved in `docs/audits/2026-11-28-phase-0/evidence/db/05-project-verify-scripts.log`.

## Correction (permissions were **not** restored)

* Removed the two retired names from the "must be executable by `authenticated`" list.
* Added a separate assertion: `hms_book_self` and `hms_cancel_self` must be **executable by neither `anon` nor `authenticated`**, and must still exist (migration 018's `hms_v4_book_self` calls `hms_book_self` internally).
* Nothing in the database was changed; only the verification script and its expectation.

## Evidence

| Check | Result |
|---|---|
| All four scripts on the freshly migrated database (`tests/db/08-verify-scripts.test.cjs`, tests 1 to 4) | **pass** (`verify_baseline`, `verify_live`, `verify_clinical_notifications`, `verify_cancellation_history`) |
| Negative control: re-grant `hms_book_self` to `authenticated` inside a rolled-back transaction, run `verify_live.sql` | **fails** with `Retired RPC is executable by a browser role` |
| Negative control: open `hms_capture_payment` to `authenticated` | **fails** with `Invalid gateway privilege: hms_capture_payment` |
| Negative control: open `hms_staff_patients` to `anon` | **fails** with `Invalid workforce/patient RPC privilege: hms_staff_patients` |
| Run on the upgraded (018 to 019) database | the four scripts also run inside `pnpm test:db` after a fresh rebuild; the upgrade run exercises the same grants through the matrix suite |

These are in the blocking suite, so a regressed grant now fails CI instead of relying on someone remembering to run the scripts.

## Not covered

Hosted databases: these scripts have not been run against any hosted project (not authorised); `Unverified` until the owner approves a read-only run.
