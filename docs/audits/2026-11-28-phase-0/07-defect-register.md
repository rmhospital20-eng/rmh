# Phase 0 / Deliverable 7: Defect register

Severity: **High** = can corrupt or expose clinical/financial data or block safe operation; **Medium** = significant gap with a workaround; **Low** = cosmetic or narrow. "Reproduced by" is a runnable test: `pnpm test:db:defects` (suite 07) unless noted. All are `Open`; none was fixed in Phase 0 (constraint).

| ID | Audit gap | Defect | Severity | Reproduced by | Evidence | Status |
|---|---|---|---|---|---|---|
| D-1 | G16 / S-06 | `super_admin` can list patient names, MRNs and birth dates, contradicting "no implicit clinical access for super-admins" | Medium | 07-1; 03 matrix | `hms_staff_patients` returns rows for admin; grant at `009:3` | Open |
| D-2 | G03 / S-02 | Clinical notes, prescriptions, prescription items, audit logs, status history and payments can be modified or deleted in place by the table owner. No trigger prevents it | High | 07-2 | 7/7 probes modifiable | Open |
| D-3 | G01 / CLN-1 | No finalisation of encounters/notes; `status` stays `draft`, `signed_at` NULL. Colleague-visibility conditions in the history view can never be true | High | 07-3 | `encounters` 0 non-draft after full workflows | Open |
| D-4 | G02 / CLN-3 | No way to void or supersede a signed prescription; a second prescription is blocked (`SIGNED_RECORD`) | High | 07-4 | no function transitions to `void`/`superseded` | Open |
| D-5 | G04 / S-01 | Audit log: forbidden calls leave no row; `request_id` never populated; no integrity (hash) column; patient self-reads written with NULL branch | High | 07-5, 07-6 | `result` only ever `success` | Open |
| D-6 | G08 / PAT-1 | Online-created patients have name only (no DOB, no sex): wrong-patient risk, no age for dosing | High | 07-7 | `birth_date`/`gender` NULL | Open |
| D-7 | G08 / PAT-2 | Registering the same person (same phone and DOB) twice creates two charts without warning | Medium | 07-8 | 2 rows | Open |
| D-8 | G14 / FIN-4 | A second capture on an already-paid order flips what the patient sees to `needs_review` | Medium | 07-11 | `paymentStatus='needs_review'` for a paid visit | Open |
| D-9 | G06 / APT-2 | Expired holds are not released by the maintenance function; no scheduler is configured in the repository | High (operational) | 07-9; static | status `held` after expiry; no `crons` | Open |
| D-10 | G07 | No walk-in path; `appointments.slot_id` NOT NULL; no queue states beyond check-in token | High (business: mandatory for pilot) | 07-10 | schema | Open |
| D-11 | G15 / S-04 | Password-only attacker can enrol their own TOTP on a staff account lacking a factor and obtain a staff context | High | 07-12 | local GoTrue; staff RPCs accept any AAL2 | Open (hosted: Unverified) |
| D-12 | G11 / FIN-2 | Invoice numbers `INV-<32 hex>`; not a human financial-year sequence | Medium | 07-13 | `INV-E072...` | Open; format needs accountant approval |
| V-1 | n/a | `supabase/tests/verify_live.sql` fails on a correct freshly migrated database (expects `hms_book_self` executable by `authenticated`; migration 018 revokes it) | Low (tooling) | run the script | `evidence/db/05-project-verify-scripts.log` | Open |
| O-1 | n/a | `/api/v2` returns 409 for validation errors; `/api/v1` and `/api/v3` return 400 | Low | 06-12 | log line | Open |

## Process and environment observations (not product defects)

| ID | Observation | Impact | Action |
|---|---|---|---|
| E-1 | Windows checkout is CRLF (`core.autocrlf=true`), so `pnpm format:check` reports 120 files locally though HEAD is clean | blocks local gate | owner: `core.autocrlf=input` or a `.gitattributes`; CI unaffected |
| E-2 | `supabase/.temp` links this checkout to a **hosted** project and pins a non-existent PostgREST image tag, breaking local `supabase start` | blocks local DB; hazard for `db push`/`link` commands | use the clean-workdir method (guide); never run linked commands here |
| E-3 | `apps/portal/.env.local` and `apps/website/.env.local` (git-ignored) hold what appear to be real hosted Supabase publishable and secret keys. They were printed by a pattern scan during this session, so they appear in this session's tool output | credential hygiene | owner decision: rotate those keys if this transcript is retained or shared; keep hosted keys out of working directories used by test servers |
| E-4 | Two Next dev servers (not started by this audit) occupy ports 3000/3001 | blocks CI-mode Playwright locally | none |
| E-5 | `pnpm lint` passes with 22 warnings in `apps/portal/features/live/*` (react-hooks) | none today | Phase 1+ cleanup, optional |
| E-6 | gitleaks could not be run locally (running a freshly downloaded binary was declined); a manual pattern scan of the repo and evidence found only the E-3 files | secret scanning not exercised locally | CI workflow installs a checksum-verified gitleaks on the runner |

## Remaining risk after Phase 0

All D-items remain open. Phase 0 changed no behaviour, so nothing is safer than before; what changed is that each risk now has a failing test, a baseline suite protecting the strengths, and an agreed priority (report 11).
