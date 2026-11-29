# Phase 1B / Deliverable 12: Full regression report

Actual outcomes only. Run on 2026-11-28 and 2026-11-29 on the disposable local stack or the working tree; logs in `evidence/`. Status vocabulary: **verified-local** (ran here and passed), **failed**, **not run**, **blocked**, **hosted-unverified**, **code-only**.

## 1. Required verification

| Check | Result | Status | Evidence |
|---|---|---|---|
| `pnpm format:check` | passes | verified-local | run on the final tree |
| `pnpm lint` | **0 errors, 22 warnings** (Phase 1A had 23: the new-panel warning is removed; 22 is the Phase 0 baseline) | verified-local | `gate-lint.log` |
| `pnpm typecheck` | passes | verified-local | `gate-typecheck.log` |
| `pnpm build` | passes (portal rebuilt after the last application change) | verified-local | run on the final tree |
| `pnpm test:contracts` | 9 of 9 | verified-local | `gate-test-contracts.log` |
| `pnpm test:security` | 11 of 11 (static SQL, route, PWA, payment guards) | verified-local | `gate-test-security.log` |
| `pnpm test:db` | **253 of 253**, 0 skipped, 0 cancelled, on a fresh 001 to 024 install | verified-local | `test-db-final-253.log` |
| API-route suite re-run on the final portal build | 19 of 19 | verified-local | run after the last application change |
| `pnpm test:db:defects` | 8 open reproduced with their signatures, 5 fixed with guard, 0 violations | verified-local | `defects-manifest-run.log` |
| Four SQL verification scripts, with three negative controls | pass (inside suite 08) | verified-local | `test-db-final-253.log` |
| Fresh install 001 to 024 | passes | verified-local | report 10 |
| Populated upgrade 018 to 024 | 14 upgrade checks + 162 behavioural tests | verified-local | `upgrade-018-to-024.log` |
| Populated upgrade 019 to 024 | 13 upgrade checks + 162 behavioural tests | verified-local | `upgrade-019-to-024.log` |
| Live-mode Playwright (onboarding interface) | 7 of 7 | verified-local | `live-playwright-onboarding.log`, report 11 |
| Demo-mode Playwright | **not re-run** in Phase 1B (the demo mode is unchanged and the 75 of 75 run is from Phase 1A) | not run | n/a |
| `pnpm audit --prod` | no known vulnerabilities | verified-local | `gate-audit.log` |
| Licence policy | OK: 75 production packages, 73 allowed, 2 recorded exceptions, 0 review, 0 deny | verified-local | `gate-licenses.log` |
| `hms-role-security-review` | done read-only | verified-local (findings in report 14) | report 14 |
| Secret-shaped content in the new evidence and sources | none found by pattern scan; a dedicated scanner (gitleaks) was **not run** | verified-local / not run | scan, see report 14 B-8 |

## 2. Test counts (253 in `pnpm test:db`)

| Suite | Tests | Covers |
|---|---|---|
| 00 guard | 6 | the destructive-setup guard fails closed |
| 00 inventory (new) | 3 | every test file is classified; the package script uses the checked runner; each fixed defect's regression suite is in the blocking run |
| 01 catalogue | 11 | schema, grants, RLS, migration history, function classification against the independent spec |
| 02 direct access | 5 | Data API and Storage closed |
| 03 authorisation matrix | 43 | 14 principals against the independent spec |
| 04 concurrency | 14 | 50-way booking race, idempotency, payment races (no new deadlock under the chain) |
| 05 integrity | 8 | rollback, ledger, audit presence |
| 06 API routes | 19 | built portal over HTTP |
| 08 defect runner + verify scripts | 8 | negative controls of the runner and the SQL verification scripts |
| 09 staff onboarding | 39 | Phase 1A: D-11, state machine, step-up, revocation, events, allow-list |
| **10 session-bound operations and administrator safety (new)** | 21 | grants, lockout protection, revocation scope, attempt limits |
| **11 least privilege (new)** | 12 | D-1, nurse, content separation, custodian |
| **12 immutability (new)** | 20 | D-2, legitimate finance flows |
| **13 audit integrity (new)** | 24 | chains, tamper, concurrency, denials, checkpoints (D-5) |
| **14 care lifecycle (new)** | 20 | lifecycle matrix, revocation, renewal, delayed events |
| Sum | **253** | |

## 3. Expectations that changed (each linked to an approved requirement) and tests that were repaired

| Change | Requirement |
|---|---|
| Independent spec, revisions 3 to 5: super-admin patient list denied and no content authoring (D-1, ADR 10); retired `hms_v3_document_add` and `hms_v4_paper_add`, new grant-based functions (R-2); audit and care functions classified as authenticated; the service-only denial recorder | prompt sections 3, 4, 6, 7; ADR report 2 |
| D-1 reproduction: its precondition (the matrix exempts admin1) is now `assert.ok(!probe.knownDefects)`; the behavioural assertion is **unchanged** | D-1 fixed |
| D-2 reproduction: setup now creates a payment row if none exists, so the assertion on `payments` cannot pass vacuously on a fresh seed; the assertion is **unchanged** | found by running the manifest on a fresh seed |
| D-5a and D-5b reproductions: **unchanged**; both now pass | D-5 closed |
| Suite 09: the invitation helper goes through the grant; the catalogue allow-list is now keyed on "gate or grant" | R-2 |
| Defect runner negative control retargeted to defects that are still open | D-1, D-2, D-5 fixed |
| `pnpm test:db` now runs an inventory-checked runner, not a glob; `pnpm test:db:defects` re-seeds first | prompt 8 ("a newly created test file cannot be silently excluded") |
| Test fixtures: suites 10 and 12 and the upgrade seed use fresh patient accounts instead of the shared pool (name binding on shared accounts caused collisions on upgraded databases) | test robustness |

## 4. Failures seen during development (all in new work, found by the tests, none hidden)

`min(uuid)`-style and `CASE ... END` statement-splitter problems in the migration runner (fixed); trigger bypass in the harness left orphaned Auth rows (fixed); the first immutability graph rejected a legitimate duplicate webhook and a legitimate second capture (found by suite 04 and by the D-8 reproduction "unexpectedly passing"; graph corrected); lazily created chain heads stored the wrong empty digest (found by suite 13; fixed); the audit denial recorder wrote a forbidden detail key (found; fixed); the defect runner depended on prior suites' leftovers (BOOKING_LIMIT and an empty `payments` table; runner now seeds itself); live browser: invitation did not refresh the queue, and a stale check on page load showed a generic error (both product defects, fixed).

## 5. Not verified

Hosted behaviour of any of this; the demo-mode browser run after Phase 1B; a production-scale load test of the chain; GitHub CI execution of the updated workflow (prepared, not run, not pushed).
