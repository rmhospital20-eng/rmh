# Phase 1A: authentication and security foundation (evidence pack)

Date: 2026-11-28. Base commit `9d844a593d60a2cf1823d6f8f78cd51268e679cf` (branch `feature/next-work`). Status: **complete locally, awaiting review. Stop at the approval gate.** Nothing was committed, pushed, merged, deployed or purchased; no hosted service was contacted; no `supabase link`, `db push` or `db pull` was run. Phase 1B, 1C and 1D are **not** started. Phase 0 status recorded as `PHASE_0_LOCAL_ACCEPTED_HOSTED_VERIFICATION_PENDING`.

Both earlier audit folders (`2026-11-28-os-hms-comparative/`, `2026-11-28-phase-0/`) are preserved unchanged.

## Headline results

| Area | Result |
|---|---|
| **D-11** staff takeover via first MFA enrolment | **Fixed locally and guarded.** Failed on the vulnerable baseline for the right reason, passes after migration 019; direct RPC and HTTP paths both covered |
| **V-1** stale `verify_live.sql` | **Fixed** (retired RPCs asserted closed, not re-granted); four scripts pass with three negative controls |
| Sensitive-operation re-authentication | recent TOTP on the **session** (default 10 min, per-organisation policy) required for refunds, role changes, user management, settings; refresh does not renew it |
| Revocation | deactivation and role removal stop the **next** database call; sessions deleted; portal bans the Auth user; JWT limits documented |
| Harness safety | layered fail-closed guard (opt-in, ports, project, container, database identity, marker); six negative-control tests |
| `pnpm test:db` | **152 / 152** (Phase 0 baseline 91 retained) |
| Defect management | manifest-checked: 12 open defects reproduced **with their signatures**, 1 fixed with guard, 0 violations; the runner's own negative control passes |
| Upgrade path 018 to 019 | data byte-identical, staff fail closed, attestation restores exactly those listed, payments idempotent, **64 more behavioural tests pass on the upgraded database** |
| Fresh install | 19 migrations, schema fingerprint **identical** after a second full rebuild |
| Gates | format, typecheck, build, contracts 9/9, security 11/11, audit, licences: **pass**. Lint: 0 errors, **23 warnings (was 22)** |
| Playwright (isolated, demo mode) | 75 / 75 with 3 workers; a first run with 8 workers on cold servers had 10 timeouts that all passed on re-run |
| `hms-role-security-review` | no critical or high finding in the new code; 3 medium (legacy service-only functions, denials unrecorded, hosted unverified), 3 low, listed in report 10 |

## One behaviour change to plan for

After migration 019 **every existing staff account is denied until the owner runs `supabase/setup/02_attest_staff.sql`** (fail-closed by design). This is the intended transition, not a bug; it must be planned before applying 019 anywhere that has staff.

## Deliverables

| # | File |
|---|---|
| 1 | [01-phase-0-acceptance-addendum.md](01-phase-0-acceptance-addendum.md) |
| 2 | [02-credential-incident-assessment-and-rotation-runbook.md](02-credential-incident-assessment-and-rotation-runbook.md) (sanitised: no values) |
| 3 | [03-adr-chart-sharing-and-role-policy.md](03-adr-chart-sharing-and-role-policy.md) |
| 4 | [04-staff-onboarding-architecture-and-threat-model.md](04-staff-onboarding-architecture-and-threat-model.md) |
| 5 | [05-authentication-and-session-revocation-design.md](05-authentication-and-session-revocation-design.md) |
| 6 | [06-implementation-and-migration-inventory.md](06-implementation-and-migration-inventory.md) |
| 7 | [07-d11-remediation-evidence.md](07-d11-remediation-evidence.md) |
| 8 | [08-v1-verification-correction-evidence.md](08-v1-verification-correction-evidence.md) |
| 9 | [09-fresh-install-and-upgrade-migration-reports.md](09-fresh-install-and-upgrade-migration-reports.md) |
| 10 | [10-full-regression-results.md](10-full-regression-results.md) (includes the role-security review) |
| 11 | [11-updated-defect-register.md](11-updated-defect-register.md) |
| 12 | [12-remaining-infrastructure-blockers.md](12-remaining-infrastructure-blockers.md) |
| 13 | [13-phase-1b-implementation-proposal.md](13-phase-1b-implementation-proposal.md) |
| extra | raw logs in [evidence/](evidence/) (scanned: no secret-shaped content) |

## How to reproduce (disposable stack only)

1. Start the local stack (see Phase 0 report 2). If `supabase/` is linked to a hosted project, use the clean-workdir method there; never run `link`, `db push` or `db pull` from this checkout.
2. `export HMS_TEST_DESTRUCTIVE_OK=hms-phase0-local` (explicit opt-in; the guard also checks ports, project id, container and database identity).
3. `pnpm --filter @hms/portal build`, then `pnpm test:db`, `pnpm test:db:defects`, `node tests/db/upgrade.cjs`, and `node scripts/e2e-isolated.cjs -- --workers=3`.

## What local proof does not prove

Everything here ran on a disposable local Supabase stack. The hosted project's grants, `auth.*` readability from `SECURITY DEFINER` functions, JWT claims, MFA and CAPTCHA settings, SMTP, backups, Vercel and Razorpay settings are `Unverified` (report 12). A passing local suite is not production readiness and authorises no promotion.
