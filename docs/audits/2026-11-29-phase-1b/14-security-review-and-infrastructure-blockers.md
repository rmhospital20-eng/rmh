# Phase 1B / Deliverable 14: Security review and infrastructure blockers

## 1. `hms-role-security-review` (read-only; scope: migrations 020 to 024, `/api/v1|v2|v3` changes, the onboarding and team UI, the harness)

Findings, most severe first. "Deploy status" is code-only unless stated: nothing here was verified on a hosted project.

| # | Sev | Where | Finding | Evidence | Deploy status |
|---|---|---|---|---|---|
| 1 | Medium | about 50 pre-1B RPCs that `RAISE EXCEPTION 'FORBIDDEN'` | Direct (non-portal) denials there are not recorded in the database; only the portal records the denials it serves and the 12 functions written for it | report 7 matrix; R-9 | code-only |
| 2 | Medium | whole 1A/1B design | Everything depends on managed-Auth tables, the JWT `session_id`, PostgREST's `response.status` and a commit-time trigger behaving on the hosted platform as they do locally. A fail-safe in the portal's `rpc()` now refuses a 200 response whose body is a `FORBIDDEN` denial | B-1 to B-3 | prod-unverified |
| 3 | Medium | `hms_v5_care_*`, deadlines | The 48-hour active window and the unavailability of custodian functions until a custodian is designated change what doctors can do on day one | ADR, R-15, R-16 | code-only |
| 4 | Medium | audit chain | No external checkpoint destination exists; without one the chain does not protect against a privileged administrator | report 8; R-10 | blocked on owner |
| 5 | Low | `hms_v5_audit_verify` | O(rows) scan by any `audit.read` holder | R-13 | code-only |
| 6 | Low | `deny_response`, `hms_v5_record_denial` | An authenticated user can add denial rows; throttled (30 and 60 per actor per minute, exact under parallel calls). They can still fill their own minute's quota | tested | code-only |
| 7 | Low | `x-request-id` | Client-chosen UUID label; can collide with another request's id and blur correlation. Not used for authorisation; stored with `request_source='header'` | report 7 | accepted |
| 8 | Low | grants | 2-minute bearer id | R-18 | accepted |
| 9 | Info | `hms_v5_staff_deactivate` | Organisation-wide membership flag vs branch-scoped permission | R-7 | accepted |

No critical or high finding in the new code. The review checked, per new route and function: authentication before data access; the correct principal and permission enforced **in SQL**; AAL2 and approved factor per call; no identity or money taken from request bodies; service role used only after a user-session grant and re-checked in SQL; CSRF origin check on state-changing routes (unchanged); error mapping through safe tables; no clinical text in audit or security rows; no break-glass path; no function that reads clinical tables outside the care gate (catalogue sweep in suite 14); no API-callable function in `hms_private`; no direct table grants (suites 12 and 13).

**What I checked:** the diffs and migration text; a grant and gate catalogue scan; the access matrix through 14 principals plus custodian, administrator and treating-doctor cases; the tamper cases; the browser flows. **What I could not check:** live RLS, grants and auth schema on a hosted project; hosted Auth settings (MFA enforcement, CAPTCHA, SMTP, session limits); Vercel and Razorpay settings; PostgREST behaviour on the hosted version; performance under production load.

## 2. Owner actions (carried forward and new)

| # | Action | When |
|---|---|---|
| 1 | Say what `rmhospital20` is (development, staging or production) and **rotate the exposed privileged Supabase credential** (and the Turnstile secret if exposure cannot be ruled out). Do not paste replacement keys anywhere | **now** |
| 2 | Designate **two independent administrators** (not one person with two accounts) | before any pilot |
| 3 | Designate the **medical-records custodian** (a senior doctor or the hospital's medical officer) | before pre-visit access, renewal or custodian revocation can be used |
| 4 | Clinical lead to confirm the 90-day continuing-care value **and the 48-hour active window** | before real patient use |
| 5 | Decide the **external checkpoint destination** (append-only bucket with object lock, second account, third party) and the checkpoint routine | before the audit log is called tamper-evident to the hospital |
| 6 | Approve a **read-only** hosted verification after rotation (grants, RLS, auth-schema reads, MFA settings, PostgREST status handling) | before any hosted migration |
| 7 | Retention periods for audit, clinical and financial data (legal) | before any purge is designed |
| 8 | Confirm GitHub visibility and plan, then approve the first run of the updated workflows | before enabling CI |
| 9 | Confirm staging/production separation, backups and PITR, GST, a private scanner, the Vercel plan and scheduler | before pilot |
| 10 | Decide whether administrators and billing should see opaque references instead of patient names (R-12) | any time |

## 3. Technical blockers and unknowns

| # | Item | Status |
|---|---|---|
| B-1 | `SECURITY DEFINER` functions reading `auth.*`, JWT `session_id`, PostgREST `response.status` and request headers, deferred constraint triggers on the hosted platform | Verified-local, **Unverified hosted** |
| B-2 | Session inactivity and time-box limits on the plan; the gate checks `not_after` only | Unverified |
| B-3 | Hosted MFA settings; CAPTCHA on recovery; SMTP for invitations | Unverified |
| B-4 | Apply order for any hosted environment: migrations 019 to 024 change who can do what. Apply, **immediately** run `02_attest_staff.sql` for the current administrators, verify, designate the custodian, then onboard the rest. Until attested, staff are denied; until a custodian exists, relationship renewals are unavailable; existing finished visits are not readable by doctors | Documented |
| B-5 | First GitHub Actions run of the updated workflow (db tests, upgrade from 018 and 019, defect manifest) | Blocked on owner |
| B-6 | External checkpoint destination | Blocked on owner |
| B-7 | Restoring a backup would bypass triggers and could roll the chain back; checkpoints taken after each backup are the detection | Documented |
| B-8 | gitleaks not run locally; a pattern scan of the new sources and evidence found nothing | Unverified |
| B-9 | Demo-mode Playwright not repeated in this phase | Not run |

## 4. Constraints respected

No hosted service contacted; no `supabase link`, `db push`, `db pull` or any linked-project command (the local stack ran from a scratch work directory); existing `.env*` files and `supabase/.temp` untouched (the live-browser copy deliberately excludes every `.env` file); no credential printed or transmitted; the CAPTCHA widget was stubbed so no third party was contacted; nothing committed, pushed, merged or deployed; migrations 001 to 019 not edited; no Phase 1C, 1D or later work started.
