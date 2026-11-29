# Phase 0 / Deliverable 3: Migration verification report

Target: disposable local Supabase stack (Postgres 17.6.1.106, GoTrue v2.188.1, PostgREST v14.10, Storage v1.54.1, Kong 2.8.1). Evidence: [evidence/db/](evidence/db/). Hosted databases were **not** touched; whether the hosted project matches is **Unverified**.

| Check | Result | Evidence |
|---|---|---|
| All 18 migrations apply to an empty database with no error | **Passed** | `01b-supabase-start-clean-workdir.log`, `02-db-reset-reproducibility-run1.log`, `06-db-reset-reproducibility-run2.log` ("Applying migration ... 18") |
| `schema_migrations` lists exactly the 18 files, in order | **Passed** | suite 01 test 1 |
| **Reproducibility:** schema fingerprint before and after a full `db reset` | **Passed: identical** | `04-fingerprint-before-reset.json` = `07-fingerprint-after-reset.json` |
| Objects created | 48 `hms` tables, 76 `public.hms_*` functions, 100 functions in total fingerprinted (incl. `hms_private`), 375 columns, 239 constraints, 106 indexes, 8 triggers, 5 policies | fingerprint |
| RLS enabled on every `hms` table | **Passed** | suite 01 |
| No privilege on any `hms` table or sequence for `anon`, `authenticated` | **Passed** (all 7 table privilege types x 48 tables) | suite 01 |
| `anon`/`authenticated` have no USAGE on schemas `hms`, `hms_private` | **Passed** | suite 01 |
| `hms_private` functions not executable by `anon`/`authenticated` | **Passed** | suite 01 |
| Every `SECURITY DEFINER` function in `public`/`hms_private` pins an **empty** `search_path` | **Passed** | suite 01 |
| No function has `PUBLIC` EXECUTE (NULL ACL or explicit grant) | **Passed** | suite 01 (default-privilege leak check) |
| EXECUTE grants on all 76 `public.hms_*` functions match the independent classification (4 public, 55 authenticated, 15 service-only, 2 retired) | **Passed** | suite 01; the set of functions equals the spec exactly |
| Default privileges | No default grant to client roles on `hms` objects is observable through the table, sequence and function privilege tests above (the `pg_default_acl` listing itself was not independently asserted) | suite 01 |
| `service_role` access to `hms` tables | **Refuted as a risk on the local stack:** `service_role` has no USAGE on schema `hms` and no table privileges (it has BYPASSRLS, but without schema usage it cannot reach tables); it reaches data only through the definer RPCs | suite 01 test 10; direct queries |
| Data API cannot reach `hms` or `hms_private` for anon, patient, staff, super-admin or service key (reads and writes) | **Passed** | suite 02 |
| Anonymous Data API lists exactly the 4 public RPCs | **Passed** (OpenAPI served and compared) | suite 02 |
| Private bucket `hms-private-documents`: not public, 3 MIME types, no object policy for client roles; anon/patient/reception cannot list, upload or read | **Passed** | suites 01, 02 |
| Project's own `verify_baseline.sql` | **Passed** | `05-project-verify-scripts.log` |
| Project's own `verify_clinical_notifications.sql` | **Passed** | same |
| Project's own `verify_cancellation_history.sql` | **Passed** (no output = no exception) | same |
| Project's own `verify_live.sql` | **Failed: `Invalid workforce/patient RPC privilege: hms_book_self`** | same |

## The `verify_live.sql` failure (new finding, V-1)

`supabase/tests/verify_live.sql` asserts that a fixed list of functions, including `hms_book_self` and `hms_cancel_self`, is executable by `authenticated`. Migration 018 deliberately **revokes** both from `authenticated` (`018:177-178`) so that booking must go through the policy-acknowledging `hms_v4_book_self`. The script was written for an earlier state and was never updated, so it fails on a correct, freshly migrated database. **Classification: stale verification tooling, not an application defect.** It is evidence that no one runs these scripts as a gate, and it would have produced a misleading failure during a real deployment check. Not edited in Phase 0 (constraint: do not alter tests to change outcomes). Recommended Phase 1 fix: update the expectation to the 018 state and run all four scripts in CI via the new database workflow.

## Not verified

Grants and RLS on the **hosted** project(s); behaviour under Supabase's hosted Postgres minor version (17.12.0.002 recorded in the link vs 17.6.1.106 locally); upgrade path from earlier migration states (only the fresh path 001-018 was run); `supabase db advisors` (not run: requires a different CLI mode/network access and a decision about linked-project safety).
