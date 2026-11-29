# Phase 0: verification foundation (evidence pack)

Date: 2026-11-28. Base commit `9d844a593d60a2cf1823d6f8f78cd51268e679cf` (branch `feature/next-work`). Status: **complete locally, awaiting review. Stop at the approval gate.** No application code, migration, existing test or existing workflow was changed; nothing was committed, pushed, deployed or purchased.

The historical audit in `../2026-11-28-os-hms-comparative/` is preserved unchanged. This folder adds evidence, tests, tooling and an addendum.

## Headline results

| Area | Result |
|---|---|
| Baseline commands | install, lint (0 errors, 22 warnings), typecheck, build, contracts 9/9, security 11/11, audit (no known vulnerabilities): **Passed**. Format check **Failed on this Windows checkout only (CRLF)** and **Passed on an LF export** of the same commit. Playwright: 73/75 on first run (2 timeouts under load on shared dev servers), the failing test **Passed 3/3** on re-run; CI-mode run **Blocked** by occupied ports |
| Real local Supabase stack | all 18 migrations apply; schema **reproducible byte-for-byte** after a full reset |
| `pnpm test:db` (suites 01-06) | **91 passed, 0 failed**: grants/RLS, Data API/Storage closure, 40-test authorization matrix against an independent spec, 14 concurrency tests (50-way booking race etc.), 8 integrity tests, 13 API-route tests against the built portal |
| `pnpm test:db:defects` (suite 07) | **13 failed by design**: each reproduces a confirmed defect |
| Project's own verify scripts | 3 pass; **`verify_live.sql` fails on a correct database** (stale vs migration 018) |
| Licences | 211 installed + 36 platform packages checked, **no GPL/AGPL/unlicensed**; 2 recorded conditional exceptions (sharp/libvips LGPL, caniuse-lite CC-BY) |

## Deliverables

| # | File |
|---|---|
| 1 | [01-baseline-verification-report.md](01-baseline-verification-report.md) |
| 2 | [02-local-database-setup-and-execution-guide.md](02-local-database-setup-and-execution-guide.md) |
| 3 | [03-migration-verification-report.md](03-migration-verification-report.md) |
| 4 | [04-rpc-and-role-authorization-matrix.md](04-rpc-and-role-authorization-matrix.md) |
| 5 | [05-concurrency-test-execution-report.md](05-concurrency-test-execution-report.md) |
| 6 | [06-confirmed-refuted-and-unverified-findings.md](06-confirmed-refuted-and-unverified-findings.md) |
| 7 | [07-defect-register.md](07-defect-register.md) |
| 8 | [08-ci-security-and-quality-report.md](08-ci-security-and-quality-report.md) |
| 9 | [09-dependency-license-and-notices-report.md](09-dependency-license-and-notices-report.md) and [license/THIRD_PARTY_NOTICES.md](license/THIRD_PARTY_NOTICES.md) |
| 10 | [10-infrastructure-blockers-and-owner-actions.md](10-infrastructure-blockers-and-owner-actions.md) |
| 11 | [11-revised-roadmap-and-priority-addendum.md](11-revised-roadmap-and-priority-addendum.md) |
| 12 | [12-changed-file-inventory.md](12-changed-file-inventory.md) |
| 13 | [13-phase-1-implementation-plan-and-chart-access-matrix.md](13-phase-1-implementation-plan-and-chart-access-matrix.md) |
| extra | [SCHEDULER-DESIGN.md](SCHEDULER-DESIGN.md), raw logs in [evidence/](evidence/) |

## What local proof does not prove

Everything here is local. Hosted Supabase settings and grants, backups, Vercel plan/cron, Razorpay dashboard settings, GitHub plan/visibility, a malware scanner, real devices and real providers are `Unverified` or `Blocked` (report 10). A failing baseline is not production readiness and authorises no promotion.
