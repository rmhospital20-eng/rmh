# Phase 1A / Deliverable 10: Full regression results

Actual outcomes only. All runs on 2026-11-28 against the disposable local stack or the working tree. Logs are in `evidence/`.

## 1. Required verification

| Check | Result | Evidence |
|---|---|---|
| `pnpm format:check` (the Windows CRLF working tree, no rewrite) | **pass** | `gate-format-check.log` |
| `pnpm lint` | **pass: 0 errors, 23 warnings** (Phase 0: 22; +1 `react-hooks/exhaustive-deps` in the new onboarding panel, same pattern as the neighbouring effect) | `gate-lint.log` |
| `pnpm typecheck` | **pass** | `gate-typecheck.log` |
| `pnpm build` | **pass** | `gate-build.log` |
| `pnpm test:contracts` | **9 / 9** | `gate-test-contracts.log` |
| `pnpm test:security` | **11 / 11** (static SQL, route, PWA, payment guards unchanged and passing) | `gate-test-security.log` |
| `pnpm test:db` | **152 / 152**, 0 skipped, 0 cancelled | `test-db-final-152.log` |
| `pnpm test:db:defects` | exit 0: 12 open defects reproduced with their own signatures, 1 fixed with guard, 0 violations | `defects-manifest-run.log` |
| Upgrade path 018 to 019 | 7 upgrade checks + 64 behavioural tests, all pass | `upgrade-path-018-to-019.log` |
| Four SQL verification scripts | all pass, plus three negative controls | in `test-db-final-152.log` (suite 08) |
| Isolated Playwright (demo mode, 3 projects x 25 tests) | **75 / 75** with 3 workers (2.1 min) | `playwright-isolated-full-3workers.log` |
| `pnpm audit --prod` | no known vulnerabilities | `gate-audit.log` |
| Licence policy (`--prod`) | OK: 75 production packages, 73 allowed, 2 recorded exceptions, 0 review, 0 deny | `gate-licenses.log` |
| `hms-role-security-review` | done read-only; findings in section 4 | this file |

### Suite counts inside `pnpm test:db` (152)

| Suite | Tests | What it proves |
|---|---|---|
| 00 guard | 6 | the destructive-setup guard fails closed (no opt-in, other project's ports, remote host without connecting, wrong database, missing marker) |
| 01 catalog | 11 | schema, grants, RLS, migration history, function classification |
| 02 direct access | 5 | Data API and Storage closed |
| 03 authorisation matrix | 42 | 14 principals x independent spec (Phase 0's 40 + 2 probes for the new RPCs) |
| 04 concurrency | 14 | 50-way booking race, idempotency, payment races |
| 05 integrity | 8 | rollback, ledger, audit presence |
| 06 API routes | 19 | built portal over HTTP (Phase 0's 13 + 6 onboarding routes) |
| 08 verify scripts + defect runner | 8 | four SQL scripts, three negative controls, runner negative control |
| 09 staff onboarding | 39 | D-11, onboarding state machine, step-up, revocation, events, grants, ungated-path allow-list |

The Phase 0 baseline (91 tests) is retained unchanged except for the documented additions above; none was edited to make it pass except the independent spec's SPEC REVISION 2.

## 2. Playwright: honest account

| Run | Result |
|---|---|
| Phase 0, shared dev servers, 8 workers | 73 / 75 (2 timeouts) |
| Phase 1A isolated copy, 8 workers, cold dev servers | **65 / 75**: all 10 failures were 30 s timeouts waiting for `<main>` on pages the cold servers were compiling for the first time (`playwright-isolated-run1-8workers.log`) |
| Re-run of exactly those 10 failures, 2 workers | **10 / 10 pass** (`playwright-isolated-rerun-of-run1-failures.log`) |
| Full run again, 3 workers, warm cache | **75 / 75 pass** |

Conclusion: no functional failure, but 8 workers against two cold `next dev` servers is too aggressive; use 2 to 3 workers (recorded as E-8). The run used an isolated copy with free ports and never touched the existing servers on 3000 and 3001. **It is demo mode only** and cannot see the live-mode administrator panel (report 11, R-8).

## 3. Regressions

None found in the Phase 0 baseline. Failures seen during development, all in new or adapted test code or fixtures, all fixed and none hidden: a lost backslash in a validation regex (caught by the HTTP test), a test that accidentally banned the shared admin fixture (test fixed, fixtures rebuilt), fixtures missing from an attestation list, a silent process exit from an awaited `fetch` after a container restart (replaced by `node:http`).

## 4. `hms-role-security-review` (read-only; scope: migration 019, `/api/v1|v2|v3` changes, login and team UI)

**Findings, most severe first**

| # | Severity | Where | Finding | Evidence | Deploy status |
|---|---|---|---|---|---|
| 1 | Medium | `hms_v3_document_add` (migration 014), `hms_v4_paper_add` (migration 017) | service-role-only functions authorise `p_actor` by membership and permission without the onboarding gate or factor pinning. A caller holding the service key, or a portal bug that passes the wrong actor, could perform an upload as a doctor whose onboarding was never approved or has been revoked | catalog scan: 3 functions outside the central gate (these two plus `hms_v5_invite_staff`, which re-implements the checks) | code-only. Smallest fix: call `user_onboarding_active(p_actor, org)` inside both; test: the allow-list test in suite 09 shrinks |
| 2 | Medium | all `hms_*` that raise `FORBIDDEN` | denials are not recorded (a raised exception rolls its audit insert back) | pre-existing (D-5); noted because the new events cannot capture denials either | code-only. Phase 1B |
| 3 | Medium | hosted project | the new gate reads `auth.sessions`, `auth.mfa_factors`, `auth.mfa_amr_claims` and needs `session_id` in the JWT; unverified on hosted | not checkable from here | prod-unverified |
| 4 | Low | `hms_v5_staff_deactivate`, `hms_v5_staff_reonboard` | an administrator can deactivate or re-onboard **another** administrator, including the last other one; there is no "last active administrator" guard. Requires onboarding, AAL2 with an approved factor and a recent TOTP, so it is a compromised-administrator availability risk, not a privilege escalation | by reading; self-action is blocked and tested | code-only. Phase 1B guard + test |
| 5 | Low | `hms_v5_onboarding_confirm` | the five-attempt lock can be triggered by anyone with the pending invitee's session, forcing re-verification (availability only) | by design, report 7 R-1 | code-only |
| 6 | Low | `hms_v5_staff_deactivate` | deactivation flips the organisation-wide membership flag while the permission is branch-scoped | by reading | code-only |
| 7 | Info | `staff_permission` | a stale-MFA administrator calling an endpoint that also accepts a non-sensitive alternative via `OR` gets `STEP_UP_REQUIRED` before the alternative is evaluated | by reading (examples in migrations 012) | acceptable |

**Per-endpoint checklist for the new routes** (`team/invite`, `team/onboarding` GET, `team/onboarding/verify`, `team/onboarding/approve`, `team/deactivate`, `team/reonboard`, `auth/onboarding-confirm`, changed `auth/mfa-verify`): authenticated before data access (`currentUser` / `staffContext`; the invite route checks `hms_v5_admin_gate` before any Auth user exists, tested); correct principal and permission enforced in SQL, not in the route (`users.manage` through `staff_permission`); AAL2 and approved factor enforced per call; no IDOR (ids resolve inside the permission check, foreign ids return a generic `FORBIDDEN`); identity and role come from the session and server records, never from the body (`planned_role` is stored at invite time; the body supplies only an id, a method and a note); service role used only after a user-session gate and with the actor re-checked in SQL; CSRF (`origin` check) on every state-changing POST (tested); responses `no-store` (tested); errors mapped through safe tables with no SQL detail (tested); the one-time code is returned once, to the verifier only.

**What I checked:** the diff and migration text; the grant and gate catalog scan; behaviour through 14 principals, direct RPC and HTTP; the four verify scripts.
**What I could not check:** live RLS, grants and auth schema on a hosted project; Supabase Auth hosted settings (MFA enforcement, rate limits, CAPTCHA, SMTP); Vercel and Razorpay settings; the administrator panel in a real browser against a live backend; rate limiting of the HTTP routes.
**Owner actions:** report 12.
