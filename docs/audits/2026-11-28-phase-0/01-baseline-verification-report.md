# Phase 0 / Deliverable 1: Baseline verification report

Status vocabulary: **Passed**, **Failed**, **Blocked** (could not run for an environment reason), **Not Run**, **Unverified**.
No test was edited to change an outcome. Raw logs are in [evidence/baseline/](evidence/baseline/).

## Environment

| Item | Value |
|---|---|
| Commit | `9d844a593d60a2cf1823d6f8f78cd51268e679cf`, branch `feature/next-work`, tree clean before Phase 0 (only the previously added `docs/audits/` untracked) |
| OS | Windows 11 Home 10.0.26300 |
| Node / pnpm | v22.23.4 / 10.11.0 (lockfile-pinned; `engines` >= 20.9) |
| Key locked versions | next 16.4.6, react 19.3.1, @supabase/supabase-js 2.119.2, @supabase/ssr 0.7.0, zod 4.6.7 |
| Git | `core.autocrlf=true`: index is LF, working tree is CRLF (matters for Prettier, below) |
| Hosting | none: everything local |
| Env used for build/tests | same variables as `.github/workflows/ci.yml`: `HMS_DEMO_MODE=true`, `NEXT_PUBLIC_WEBSITE_URL=http://localhost:3000`, `NEXT_PUBLIC_PORTAL_URL=http://localhost:3001`, `CI=true` |

## Results

| # | Command | Result | Duration | Notes |
|---|---|---|---|---|
| 1 | `pnpm install --frozen-lockfile` | **Passed** | 4 s | lockfile honoured, nothing changed |
| 2 | `pnpm format:check` | **Failed (environment)** | 9 s | 120 files flagged. Cause: CRLF working tree. See 2b |
| 2b | `prettier --check .` on an LF export of the same commit (`git archive`) | **Passed** | 3 s | "All matched files use Prettier code style". **Verdict: environment blocker, not an application defect** (CI on Linux checks out LF) |
| 3 | `pnpm lint` | **Passed with 22 warnings** | 16 s | 0 errors. 12 `react-hooks/exhaustive-deps`, 10 `react-hooks/set-state-in-effect` warnings in `apps/portal/features/live/*`. Pre-existing application warnings; not hidden, not fixed |
| 4 | `pnpm typecheck` | **Passed** | 12 s | |
| 5 | `pnpm build` | **Passed** | 41 s | website 28 static pages; portal compiled |
| 6 | `pnpm test:contracts` | **Passed** 9/9 | 1 s | |
| 7 | `pnpm test:security` | **Passed** 11/11 | 1 s | static text-pattern guards (not runtime proof) |
| 8 | `pnpm audit --prod` | **Passed** | 1 s | "No known vulnerabilities found" (queries the npm registry with package names) |
| 9 | `pnpm licenses list --prod` | **Passed** | 1 s | feeds report 9 |
| 10 | `playwright install chromium` | **Passed** | 2 s | already present |
| 11a | `pnpm test` with `CI=true` | **Blocked** | 1 s | `http://localhost:3000 is already used`. Two Next dev servers from this same working tree (PIDs not started by this audit) hold :3000 and :3001. Not killed |
| 11b | `pnpm test` with `CI` unset (`reuseExistingServer`) | **Failed 2 of 75** (73 passed) | 113 s | Reused the pre-existing dev servers (their pages show "Demo preview only", i.e. demo mode). The 2 failures are the same test, `visual-refresh: staff ignores Hindi preference...`, on desktop and mobile: 30 s test timeouts under 3-worker load on a shared dev server |
| 11c | re-run of that test alone | **Passed** 3/3 | 23 s | **Verdict: environment/load flake**, not a reproduced defect. The first-run failure stays on record |

### Classification summary

- **Application defects found by the baseline commands: none.** Warnings only (22 lint).
- **Environment blockers:** CRLF working tree vs Prettier (Windows); occupied ports 3000/3001; no CI-mode Playwright run was possible on this machine (it would have run in GitHub CI).
- **Not Run:** `pnpm test` in a clean CI-mode environment on :3000/:3001 (needs those ports free).

## Representativeness and limits

- Demo-mode Playwright covers demo screens only; it exercises no authorization, database or payment path (see report 4/5 for the real-database suites that do).
- The format result depends on line endings; to reproduce on Windows use `git -c core.autocrlf=false archive HEAD` into a scratch directory, as in step 2b, or set `core.autocrlf=input`.
- Build and tests ran against developer files in `apps/*/.env.local` that exist on this machine (ignored by git). They set `HMS_DEMO_MODE=true`, `HMS_PUBLIC_LIVE=false` and Razorpay test mode, so no hosted service was contacted. See report 10 (infrastructure) for the credential-hygiene note.
