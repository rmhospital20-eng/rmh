# Phase 1B / Deliverable 13: Updated defect and residual-risk register

Supersedes `docs/audits/2026-11-28-phase-1a/11-updated-defect-register.md` for status only (the earlier folders stay as history). Each defect has a reproduction in `tests/db/07-defect-repro.test.cjs` and an entry in `tests/db/defects.manifest.json`; the runner fails on any unexpected pass, crash, skip, unrelated failure, regression or unlisted test.

## Unique defects and reproductions are counted separately

| | After Phase 1A | After Phase 1B |
|---|---|---|
| Distinct original product defects still open | **11** (D-1 to D-10 and D-12; D-11 was fixed in 1A) | **8** |
| Open **reproduction tests** that fail as expected | 12 (D-5 has two) | **8** |
| Fixed product defects, each with its original reproduction preserved and a blocking regression suite | 1 (D-11) | **5 reproductions / 4 defects**: D-11, D-1, D-2, D-5 (reproductions D-5a and D-5b) |
| Tooling defects fixed | V-1 | V-1 |

## Defect status

| ID | Defect | Status | Evidence |
|---|---|---|---|
| D-11 | Password-only attacker obtains staff access by self-enrolling TOTP | **Fixed locally** (1A) | suite 09 |
| **D-1** | Super-admin could list patient demographics | **Fixed locally and guarded** | suite 11; reproduction passes; upgrade path |
| **D-2** | Clinical, audit and ledger rows mutable in place, even by the table owner | **Fixed locally and guarded**, within the stated limit that a privileged owner who disables triggers is detected by the chain and checkpoints, not prevented | suite 12; reproduction passes |
| **D-5a** | A denied call left no audit row and no request id | **Fixed locally** for the cases in report 7's matrix; **not** for direct RPC calls to older functions (R-9) | suite 13; reproduction passes |
| **D-5b** | Audit rows not tamper-evident | **Fixed locally**: per-organisation hash chains over both streams, checkpoints, verification; trust anchor still external (B-6) | suite 13; reproduction passes |
| D-3 | Encounters cannot be finalised | open, Phase 1C | reproduction fails as expected |
| D-4 | A signed prescription cannot be voided or superseded | open, Phase 1C | |
| D-6 | Online patients created with name only | open, Phase 2 | |
| D-7 | Duplicate patient charts | open, Phase 2 | |
| D-8 | A second capture flips a paid visit to `needs_review` in the patient's view | open, Phase 3 (the underlying order status change is a legitimate reconciliation record, pinned by a test; the defect is what the patient sees) | |
| D-9 | Expired holds never released; no scheduler | open, Phase 2 | |
| D-10 | No walk-in path | open, Phase 2 | |
| D-12 | Invoice number format | open, accountant approval needed, Phase 3 | |
| O-1 | `/api/v2` returns 409 for validation errors | open, low | |

Fixed-defect evidence rule (A6, carried forward): original reproduction preserved; failing on the vulnerable baseline (the upgrade harness records the baseline behaviour for D-1, D-2 and R-2 before migrating; D-5 was red in the Phase 0 evidence and in the first Phase 1B manifest run); passing after the fix; behaviour promoted to a blocking suite named in the manifest; the inventory test fails if that suite is not in the blocking run.

## Residual risks (R-series, tracked separately from defects)

| ID | Observation | Sev | Status |
|---|---|---|---|
| R-1 | A holder of a pending invitee's credentials could burn confirmation attempts | Low | **Closed** in 1B (per-user and per-organisation limits, recorded) |
| R-2 | Two service-role uploads trusted a caller-supplied actor | Medium | **Closed** in 1B (session-bound single-use grants) |
| R-3 | Verifier social engineering defeats the one-time code | Medium | open: procedure and audit; owner process |
| R-4 | A single-administrator hospital cannot satisfy the two-person rule | Medium | open: owner designates two independent administrators; lockout protection and recovery procedures added (report 4) |
| R-5 | Hosted behaviour of the new checks is unverified | High until checked | **open**: needs an owner-approved read-only hosted check; now also covers `response.status` handling, request headers, the deferred sealing trigger |
| R-6 | Denials that raise are not recorded | Medium | **Partly closed**: see R-9 |
| R-7 | Deactivation is organisation-wide while the permission is branch-scoped | Low | open, documented; `authBanAdvised` now prevents a ban from removing other access |
| R-8 | Administrator panel not exercised in a real browser | Medium | **Closed** (7 live-mode browser tests; two product defects fixed) |
| R-9 | **Denials in about 50 older RPCs still raise, so a direct (non-portal) denial there is not recorded in the database** | Medium | open: rewrite them in the commit-and-403 style, or ship Postgres/PostgREST logs to a sink; scoped to Phase 1D with a per-function contract review |
| R-10 | Hash chain trust anchor: checkpoints are not yet stored anywhere an administrator cannot write | High for tamper-evidence claims | open (B-6) |
| R-11 | A privileged database owner can disable triggers; nothing in the database can prevent that | Accepted, documented | detection via R-10 |
| R-12 | Administrators and billing see patient **names** in appointment, queue and invoice views (operational access in the approved spec) | Low | decision for the owner: opaque references instead? |
| R-13 | `hms_v5_audit_verify` is an O(rows) scan callable by any `audit.read` holder | Low | add a per-user limit before wide use |
| R-14 | Commit-time chain sealing serialises writes per organisation; 50 parallel calls pass locally | Low to Medium | production-scale load test before relying on it |
| R-15 | Active window of 48 hours is not in the original ADR; a visit never finalised loses doctor access after it ends until the custodian renews | Medium | clinical-lead decision; configurable |
| R-16 | Until a records custodian is designated, pre-visit access, renewal and custodian revocation are unavailable | Medium | owner designation |
| R-17 | Chart reads write an audit row each (one more small write per read) | Low | monitor |
| R-18 | The grant id is a 2-minute bearer secret held by the portal | Low | accepted, documented |
| E-7 / E-8 | Tooling notes from 1A (`node:http` after restarts; 8-worker Playwright on cold servers) | Info | unchanged |
| E-10 | The portal's Next.js dev route announcer exposes `role=alert` on every page; browser tests must not key on it | Info | documented in report 11 |
