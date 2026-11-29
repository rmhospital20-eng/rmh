# Phase 1A / Deliverable 11: Updated defect register

Supersedes `docs/audits/2026-11-28-phase-0/07-defect-register.md` for status only (that file stays as the historical record). Each open defect has a reproduction in `tests/db/07-defect-repro.test.cjs` and an entry in `tests/db/defects.manifest.json`; `pnpm test:db:defects` passes only when every open defect fails **with its recorded signature** and every fixed defect passes.

## Status after Phase 1A (local, synthetic)

| ID | Defect | Sev | Status | Phase |
|---|---|---|---|---|
| **D-11** | Password-only attacker obtains staff access by self-enrolling TOTP | High | **FIXED locally, guarded** (migration 019, suite 09, manifest `fixed`). Hosted: Unverified | 1A |
| **V-1** | Stale `verify_live.sql` | Low | **FIXED** (report 8) | 1A |
| D-1 | Super-admin can list patient demographics | High | open (signature `super_admin received patient demographics`) | 1B |
| D-2 | Clinical, audit, payment rows mutable in place | High | open | 1B |
| D-3 | Encounters cannot be finalised | High | open | 1C |
| D-4 | Signed prescription cannot be voided or superseded | High | open | 1C |
| D-5 | Audit gaps (no denials, no request id, no tamper evidence) | High | open (two reproductions, 5a and 5b) | 1B |
| D-6 | Online patients created with name only | Medium | open | 2 |
| D-7 | Duplicate patient charts | High | open | 2 |
| D-8 | Second capture flips a paid visit to `needs_review` | Medium | open | 3 |
| D-9 | Expired holds never released; no scheduler | High | open | 2 |
| D-10 | No walk-in path | High | open | 2 |
| D-12 | Invoice number format | Medium | open (accountant approval needed) | 3 |
| O-1 | `/api/v2` returns 409 for validation errors | Low | open | any |

**Counts:** 12 product defects open (8 High, 4 Medium as classified in Phase 0), 1 product defect fixed (D-11), 1 tooling defect fixed (V-1).

## New in Phase 1A

| ID | Observation | Severity | Disposition |
|---|---|---|---|
| R-1 | A password-only attacker holding a pending invitee's credentials can burn the five confirmation attempts (availability only) | Low | accepted for 1A, rate limiting in 1B |
| R-2 | Two service-role upload functions (`hms_v3_document_add`, `hms_v4_paper_add`) authorise `p_actor` by membership without the onboarding gate; pinned by a test allow-list | Medium | 1B |
| R-3 | Verifier social engineering defeats the one-time code | Medium | procedure and audit; owner process |
| R-4 | A single-administrator hospital cannot satisfy the two-person rule | Medium | owner decision (second administrator via attestation) |
| R-5 | Hosted behaviour of the new checks unverified (`auth.*` reads, `session_id`, MFA settings, CAPTCHA, SMTP) | High until checked | needs owner-approved read-only hosted check |
| R-6 | Authorisation denials that raise are not yet recorded | Medium | 1B (D-5) |
| R-7 | Deactivation is organisation-wide (the membership flag), while the administrator's permission is branch-scoped | Low | document; revisit with multi-branch rollout |
| R-8 | The administrator onboarding panel was not exercised in a real browser against a live backend | Medium | add a browser test with a live local stack in 1D |
| E-7 | After `spawnSync` restarts a container, an awaited global `fetch` once stayed pending and the Node process exited 0 in silence | Tooling | worked around with `node:http` in `tests/db/upgrade.cjs`; noted so nobody reintroduces it |
| E-8 | Isolated Playwright with 8 workers on cold dev servers times out on first-compile pages; passes with fewer workers | Tooling | documented in report 10 |
| E-9 | Lint warnings 22 to 23 (same `react-hooks/exhaustive-deps` pattern) | Info | clean up with the existing 22 |

## Fixed-defect evidence rule (A6)

For D-11: original reproduction preserved (suite 07), shown failing on the vulnerable baseline (`evidence/red-09-before-fix.log`), passing after remediation, behavioural regression promoted into the blocking suite (`09-staff-onboarding` and the HTTP tests in `06`), manifest status flipped to `fixed` in the same change. The same procedure applies to every future fix.
