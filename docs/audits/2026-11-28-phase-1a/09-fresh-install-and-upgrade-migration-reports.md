# Phase 1A / Deliverable 9: Fresh-installation and upgrade migration reports

Both paths run on the disposable local stack only (`hms-phase0-local`, ports 55xxx, behind the guard). Hosted databases were not touched.

## 1. Fresh installation: empty database, migrations 001 to 019

| Check | Result | Evidence |
|---|---|---|
| `supabase db reset --local` applies all 19 migrations | passes, last line `Applying migration 202611240019_staff_onboarding.sql` | `evidence/db-reset-final.log` |
| Schema reproducible byte for byte | the nine-section fingerprint (columns, constraints, indexes, function bodies and grants, triggers, policies, table ACL and RLS flags, reference data, migration list) is **identical** before and after a second full rebuild | `evidence/schema-fingerprint-before-rebuild.json`, `evidence/schema-fingerprint-after-rebuild.json` |
| Migration history | `supabase_migrations.schema_migrations` lists exactly the 19 files, in order (suite 01 asserts it) | suite 01 |
| Behaviour | `pnpm test:db`: **152 passed, 0 failed, 0 skipped** | `evidence/test-db-final-152.log` |
| Defects | `pnpm test:db:defects`: 12 open defects reproduced with their signatures, 1 fixed with guard, 0 violations | `evidence/defects-manifest-run.log` |

Fingerprint size now: 417 columns, 258 constraints, 113 indexes, 120 functions, 9 triggers, 5 policies, 56 table ACL rows, 54 reference rows, 19 migrations. (Phase 0 had 18 migrations; the new tables, functions and one trigger account for the difference.)

## 2. Upgrade of an existing installation: migration 018 with synthetic records, then 019

Script: `tests/db/upgrade.cjs` (resets the disposable stack **to version 018**, then migrates forward with `supabase migration up`), verified by `tests/db/upgrade-verify.test.cjs`. Run command: `HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local node tests/db/upgrade.cjs`. It is wired into the CI workflow as its own step (staged, not run on GitHub).

### Data seeded at 018 (all synthetic)

Two organisations, three branches, twelve staff with enrolled authenticators, 64 patient accounts, two doctors with schedules and 160 slots, two bookings (one checked in and in consultation), a clinical draft note, an online booking paid through the payment RPCs with synthetic provider identifiers, and the audit rows these produce. A content hash and row count of 18 tables was recorded.

### Results

| Check | Result |
|---|---|
| Baseline really is 018 and has no onboarding table | asserted |
| Migration 019 recorded; three new tables exist and are empty | pass |
| **Existing data preserved**: count and content hash of all 18 tables identical after the upgrade | pass |
| **Fail-closed**: the pre-existing administrator and a receptionist get no staff context and are refused by team and patient RPCs until attested | pass |
| **Patients unaffected**: owner still sees their booking; a new booking can be made | pass |
| **Payment invariants**: the paid invoice stays `settled`; a repeated capture is idempotent (still exactly one payment row) | pass |
| **Owner attestation script**: refuses while placeholders remain; after substitution restores access for exactly the eight listed people, one unlisted staff member stays denied; eight `owner_attestation` rows | pass |
| **Existing clinical draft** still readable by the assigned doctor | pass |
| **Role boundaries, booking concurrency, payment invariants on the upgraded database**: suites 03 (42), 04 (14) and 05 (8) re-run on it | **64 of 64 pass** |

Total: 7 upgrade checks plus 64 behavioural tests, all passed. Log: `evidence/upgrade-path-018-to-019.log` ("UPGRADE PATH VERIFIED").

### What the upgrade test is not

* It does not prove anything about a **hosted** database (its data, extensions, Supabase platform version or `auth.*` readability).
* It upgrades one step (018 to 019). Each future migration must be added to this path; Phase 1B's immutability and audit-chain migrations especially need populated data.
* Two failures were found and fixed in the tests themselves while building it (a fixture left off the attestation list, and a patient account whose name had already been bound by the seed). Both were the product's rules working as designed, not defects; they are recorded in report 10, section 3, rather than hidden.

## 3. Operational consequence to plan for

Applying migration 019 anywhere that already has staff **locks all of them out until attestation** (by design: fail closed). For any hosted environment the order is: apply migration, immediately run `supabase/setup/02_attest_staff.sql` for the current administrators after confirming their devices in person, verify, then attest or re-onboard the rest. Not authorised or attempted here.
