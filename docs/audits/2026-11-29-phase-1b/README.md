# Phase 1B: authorization and data integrity (evidence pack)

Date: 2026-11-28 to 2026-11-29. Base: branch `feature/next-work`, base commit `9d844a593d60a2cf1823d6f8f78cd51268e679cf` plus the uncommitted Phase 0 and 1A work. Status: **complete locally, awaiting review. Stop at the approval gate.** Nothing was committed, pushed, merged, deployed or purchased; no hosted service was contacted; no linked-project command was run. Phase 1C, 1D and later are **not** started. Phase 1A recorded as `PHASE_1A_LOCAL_ACCEPTED_HOSTED_VERIFICATION_PENDING`. All earlier audit folders are unchanged.

## Headline results

| Area | Result |
|---|---|
| **R-2** service-mediated uploads and invitations | Bound to the initiating **session**: single-use, 120-second grants re-validated at use; the actor parameter is gone; legacy functions closed |
| Administrator availability | A routine action can never leave fewer than two administrators; emergency suspension leaves one; the last is only removable by the owner's incident script; concurrency tested; recovery procedures documented; no bypass |
| Revocation scope | Role removal deletes the user's sessions and never bans the Auth account; deactivation bans only when the identity has no other access |
| **D-1** | **Fixed and guarded**: super-admin loses the patient list and content authoring |
| Roles | Nurse provisioning disabled in SQL; author, reviewer and publisher are separate permissions and separate people; narrow `records_custodian` role (assigned to nobody) |
| **D-2** | **Fixed and guarded**: 21 protected tables, content-based triggers, legitimate finance flows proven; two real flows the first design would have broken were found and corrected |
| **D-5a, D-5b** | **Fixed locally and guarded**: per-organisation SHA-256 chains over audit and security events, request context, committed denials, checkpoints and verification; denial coverage is **partial by design** (report 7) and the trust anchor is **external** (report 8) |
| Care-assignment lifecycle | pending, active, continuing, expired, revoked; viewing never extends; custodian renew, pre-visit and revoke; administrator revokes without chart access; delayed events and cancellations handled; existing data converted fail-closed |
| Test cadence | focused tests per slice, one full gate at the end |
| `pnpm test:db` | **253 of 253** on a fresh 001 to 024 install; defects: 8 open reproduced, 5 fixed with guard, 0 violations |
| Populated upgrades | 018 to 024 and 019 to 024, **both verified**: original rows identical, 162 behavioural tests each |
| Live-mode browser tests | **7 of 7** on the real onboarding interface (found and fixed two UI defects) |
| Gates | format, lint (0 errors, 22 warnings = Phase 0 baseline), typecheck, build, contracts 9/9, security 11/11, audit, licences: pass |
| Test inventory | a new test file cannot be silently excluded (inventory test and checked runner) |

## Deliverables

| # | File |
|---|---|
| 1 | [01-phase-1a-acceptance-addendum.md](01-phase-1a-acceptance-addendum.md) |
| 2 | [02-adr-authorization-and-role-policy.md](02-adr-authorization-and-role-policy.md) |
| 3 | [03-residual-authentication-risk-remediation.md](03-residual-authentication-risk-remediation.md) |
| 4 | [04-administrator-lockout-and-recovery-design.md](04-administrator-lockout-and-recovery-design.md) |
| 5 | [05-least-privilege-implementation-report.md](05-least-privilege-implementation-report.md) |
| 6 | [06-database-immutability-specification-and-migration-inventory.md](06-database-immutability-specification-and-migration-inventory.md) |
| 7 | [07-audit-event-architecture-and-coverage-matrix.md](07-audit-event-architecture-and-coverage-matrix.md) |
| 8 | [08-hash-chain-concurrency-and-checkpoint-verification.md](08-hash-chain-concurrency-and-checkpoint-verification.md) |
| 9 | [09-care-assignment-lifecycle-and-access-matrix.md](09-care-assignment-lifecycle-and-access-matrix.md) |
| 10 | [10-fresh-installation-and-populated-upgrade-evidence.md](10-fresh-installation-and-populated-upgrade-evidence.md) |
| 11 | [11-live-mode-browser-test-results.md](11-live-mode-browser-test-results.md) |
| 12 | [12-full-regression-report.md](12-full-regression-report.md) |
| 13 | [13-defect-and-residual-risk-register.md](13-defect-and-residual-risk-register.md) |
| 14 | [14-security-review-and-infrastructure-blockers.md](14-security-review-and-infrastructure-blockers.md) |
| 15 | [15-phase-1c-implementation-proposal.md](15-phase-1c-implementation-proposal.md) |
| extra | raw logs in [evidence/](evidence/) (scanned: no secret-shaped content) |

## Behaviour changes to plan for (apply to any environment that has data)

1. Migration 021 removes super-admin's patient list and content authoring; 022 makes clinical, financial and audit history immutable; 024 turns every existing care relationship into **pending**, except a visit in progress, so **doctors cannot read finished historical charts** until a new visit, a custodian grant or Phase 1C's finalisation.
2. Until the owner designates a custodian, pre-visit access, renewal and custodian revocation are unavailable.
3. Migration 019's rule still applies: staff are denied until attested (`supabase/setup/02_attest_staff.sql`).

## How to reproduce (disposable stack only)

Start the local stack from a scratch work directory (Phase 0 report 2); never run `link`, `db push` or `db pull` from this checkout. Then, with `HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local`: `pnpm --filter @hms/portal build`; `pnpm test:db`; `pnpm test:db:defects`; `node tests/db/upgrade.cjs` and `HMS_UPGRADE_BASE=202611240019 node tests/db/upgrade.cjs`; `node scripts/e2e-live.cjs`.

## What local proof does not prove

Everything ran on a disposable local Supabase stack. The hosted project's grants, `auth.*` readability, JWT claims, PostgREST status handling, MFA, CAPTCHA, SMTP, backups, Vercel and Razorpay settings are **Unverified** (report 14). The audit log is not tamper-proof until an external checkpoint destination exists. A passing local suite is not production readiness and authorises no promotion.
