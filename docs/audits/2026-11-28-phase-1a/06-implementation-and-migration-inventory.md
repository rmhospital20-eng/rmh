# Phase 1A / Deliverable 6: Implementation and migration inventory

Nothing was committed, pushed, merged or deployed. Migrations 001 to 018 are **unchanged** (`git status` shows none modified). The only new migration is `202611240019_staff_onboarding.sql`. For each change: why / acceptance / outcome / remaining risk.

## A. Database (append-only)

| File | Why | Outcome / risk |
|---|---|---|
| `supabase/migrations/202611240019_staff_onboarding.sql` (new) | D-11 and A4/A5: onboarding state machine, factor pinning, recent-MFA gate, security events, owner attestation | Applies cleanly fresh (001 to 019) and as an upgrade from 018 (report 9). **Behaviour change by design:** existing staff are denied until attested. Risk: reads `auth.sessions`, `auth.mfa_factors`, `auth.mfa_amr_claims` from `SECURITY DEFINER` functions; `Unverified` on the hosted project |

What it contains: tables `security_policy`, `staff_onboarding`, `security_events` (RLS on, all grants revoked, append-only trigger on events); private helpers (`policy_value`, `current_session_id`, `sensitive_permission`, `user_has_permission`, `user_onboarding_active`, `staff_session_ok`, `recent_mfa`, `actor_recent_mfa`, `sec_event`, `verified_factor_ids`, `deny_mutation`); `CREATE OR REPLACE` of two existing functions with unchanged signatures (`hms_private.staff_permission`, `public.hms_staff_context`); nine public functions `hms_v5_*` (one service-only); owner-only `hms_private.attest_staff`; `REVOKE` of `hms_v3_link_invite` from `service_role`.

| File | Why |
|---|---|
| `supabase/setup/02_attest_staff.sql` (new) | owner-run fail-closed transition and first administrators |
| `supabase/setup/01_provision_hospital.sql` (comment only) | points to the new required step |
| `supabase/tests/verify_live.sql` | **V-1**: retired RPCs asserted closed instead of required open (report 8) |

## B. Portal (no new dependency)

| File | Change |
|---|---|
| `apps/portal/app/api/v1/[...action]/route.ts` | `STEP_UP_REQUIRED` and onboarding error mapping with a stable `code`; `auth/mfa-verify` returns `{verified:true, staff:false}` for a not-yet-onboarded invitee instead of failing; new `auth/onboarding-confirm` |
| `apps/portal/app/api/v2/[...action]/route.ts` | `team/invite` rewritten (gate, then Auth invite, then `hms_v5_invite_staff`); new `team/onboarding` (GET), `team/onboarding/verify`, `team/onboarding/approve`, `team/deactivate` (plus Auth ban), `team/reonboard` (plus unban and recovery e-mail) |
| `apps/portal/app/api/v3/[...action]/route.ts` | `STEP_UP_REQUIRED` mapping only |
| `apps/portal/features/live/login.tsx` | invitee confirmation step (8-digit code) |
| `apps/portal/features/live/extended.tsx` | administrator "Staff onboarding and access" panel on the Team page (live mode only) |

Risk: the administrator panel is functional but minimal; it was type-checked, linted and the API under it tested over HTTP, but **not exercised in a browser** with a live backend (Playwright runs in demo mode, where the panel is hidden). Lint warnings 22 to 23 (same `react-hooks/exhaustive-deps` pattern as the neighbouring effect).

## C. Test infrastructure (all under `tests/db/`, none runs against any non-disposable database)

| File | Purpose |
|---|---|
| `guard.cjs` (new), `lib.cjs`, `setup.cjs` | **A1** layered fail-closed destructive guard: explicit opt-in, expected ports, project id, Docker container identity, database system-identifier match, in-database marker; no connection is opened to an endpoint that already failed the static checks |
| `00-guard.test.cjs` (6) | guard negative controls |
| `fixtures.cjs` | shared synthetic account helpers |
| `09-staff-onboarding.test.cjs` (39) | D-11, onboarding, step-up, revocation, events, grants, ungated-path allow-list |
| `06-api-routes.test.cjs` (+6, 19 total) | the same flows over HTTP against the built portal |
| `08-verify-scripts.test.cjs` (7), `08-defects-runner.test.cjs` (1) | the four SQL verify scripts with negative controls; the defect runner's own negative control |
| `run-defects.cjs`, `defects.manifest.json` | **A6** manifest-checked defect management |
| `upgrade.cjs`, `upgrade-verify.test.cjs` (7) | existing-installation upgrade path (018 to latest) |
| `spec/expected-access.cjs` | **SPEC REVISION 2**: `hms_v3_link_invite` retired, `hms_v5_*` classified, two matrix probes added |

## D. Tooling and CI (prepared for review, not run on GitHub)

| File | Change |
|---|---|
| `.prettierrc.json` | `endOfLine: "auto"` (the Windows CRLF working tree no longer fails `format:check`; CI on LF unaffected) |
| `.prettierignore`, `.gitignore` | local tool state (`.playwright-mcp/`, `supabase/.temp/`) ignored by Prettier |
| `playwright.config.ts`, `tests/*.spec.ts` (3), `scripts/e2e-isolated.cjs` (new) | **A1** isolated ports and servers; defaults unchanged; `testMatch` limited to `*.spec.ts` so node:test files are never picked up |
| `package.json` | `test:db` glob now `0[0-689]`; `test:db:defects` runs the manifest runner |
| `.github/workflows/db-tests.yml` | opt-in env, blocking manifest-checked defects (no `continue-on-error`), upgrade-path step |

## E. Machine-level side effects

Docker containers `*_hms-phase0-local` (local stack) are running; a scratch directory `hms-e2e-KsTmbR` was created next to the repository by the isolated Playwright run and can be deleted; scratch files under the session scratchpad. Another project's containers on the same Docker engine and the user's dev servers on 3000/3001 were not touched.
