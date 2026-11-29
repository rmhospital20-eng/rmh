# Phase 1B / Deliverable 10: Fresh-installation and populated-upgrade evidence

All runs on the disposable local stack (`hms-phase0-local`, ports 55xxx, behind the guard). No hosted database was touched.

## 1. Fresh installation: empty database, migrations 001 to 024

| Check | Result |
|---|---|
| `supabase db reset --local` applies all 24 migrations | passes; repeated five times during the phase, each time after a migration was edited (the new migrations 020 to 024 are uncommitted, so editing them is allowed; 001 to 019 were never touched) |
| Full database regression on the fresh install | `pnpm test:db`: **253 passed, 0 failed, 0 skipped, 0 cancelled** (`evidence/test-db-final-253.log`) |
| Defect manifest | 8 open reproduced with their signatures, 5 fixed with guard, **0 violations** (`evidence/defects-manifest-run.log`) |

A fresh-install problem found and fixed on the way: the guarded harness reset first disabled triggers for its Auth cleanup too, leaving orphaned Auth identities; the trigger bypass is now scoped to the truncate loop only.

## 2. Populated upgrade: 018 to 024 and 019 to 024

`tests/db/upgrade.cjs` (base set by `HMS_UPGRADE_BASE`, default 018) resets the disposable stack **to the base version**, seeds synthetic records, records a snapshot, applies the remaining migrations with `supabase migration up`, then verifies (`tests/db/upgrade-verify.test.cjs`) and re-runs suites 03, 04, 05 and 10 to 14 on the upgraded database.

Seed: two organisations, three branches, twelve staff with authenticators, 64 patient accounts, two doctors with schedules, bookings (one checked in and in consultation, one confirmed), a clinical draft note, a **paid online booking** (synthetic provider ids), and a **historical visit completed before the upgrade**.

| Check | 018 to 024 | 019 to 024 |
|---|---|---|
| The base really was vulnerable (recorded before the upgrade): service role accepts an unauthenticated actor (R-2); owner can update an audit row (D-2); super-admin can list patients (D-1); the historical visit's relationship was live | true (all four) | true (all four) |
| Every migration after the base recorded, in order, nothing else | pass | pass |
| **Row preservation: count and content hash over the ORIGINAL columns of 18 tables (21 from 019)** | identical | identical |
| No data loss from immutability triggers (finance and clinical rows present, now immutable) | pass | pass |
| Audit chain: old rows never given chain values; each stream's genesis commits to them; both streams verify; new activity is sealed and the chain stays unbroken | pass | pass |
| Policy defaults (90 days, 48 hours) for an organisation without a policy row | pass | pass |
| Retired upload functions closed; grant-based ones present | pass | pass |
| Staff: base 018 fails closed until attested, then exactly the 8 listed are restored, an unlisted staff member stays denied | pass | n/a |
| Staff: base 019 staff keep access with the same approved factors | n/a | pass |
| Patients unaffected; a new booking still works | pass | pass |
| Payment invariants: paid invoice stays settled; duplicate capture idempotent (no second payment row) | pass | pass |
| D-1 on the upgraded database (super-admin denied, reception allowed) | pass | pass |
| **Care conversion:** the live visit stays readable (active); the historical visit gets **no** automatic access (pending); no encounter marked signed | pass | pass |
| Existing draft intact and readable by the assigned doctor in the live visit | pass | pass |
| Suites 03, 04, 05, 10, 11, 12, 13, 14 re-run on the upgraded database | **162 of 162** | **162 of 162** |
| Upgrade checks | 14 of 14 (`evidence/upgrade-018-to-024.log`) | 13 of 13 (`evidence/upgrade-019-to-024.log`) |

## 3. What these runs are not

* Not evidence about a **hosted** database (its data, extensions, platform version, `auth.*` readability, PostgREST behaviour).
* The 018 and 019 bases are the two supported starting points; each future migration must extend this path with populated data.
* Rerun after the last test-only lint clean-up: not repeated (no migration or application SQL changed after these runs).
