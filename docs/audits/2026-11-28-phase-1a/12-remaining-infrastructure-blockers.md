# Phase 1A / Deliverable 12: Remaining infrastructure blockers and owner actions

Status words as in Phase 0 report 10: **Verified-local**, **Documented**, **Unverified**, **Blocked**. Nothing here was checked against a hosted service. Phase 0's table (`docs/audits/2026-11-28-phase-0/10-infrastructure-blockers-and-owner-actions.md`) still applies; this file adds what Phase 1A changed or learned.

## Owner actions (carried forward and new)

| # | Action | When | Notes |
|---|---|---|---|
| 1 | Say whether `rmhospital20` is development, staging or production | **now** | gates every hosted step; see report 2 |
| 2 | Rotate the exposed privileged Supabase credential using the official procedure; Turnstile secret if unsure | **now** | runbook in report 2; do not paste new keys anywhere |
| 3 | Confirm the 90-day continuing-care default with the clinical lead; name the medical-records custodian | before 1B | report 3 |
| 4 | Decide how many administrators exist and who the second one is | before any staff pilot | the two-person onboarding rule needs two administrators; the second is created by the owner attestation script (R-4) |
| 5 | Approve a **read-only** hosted verification (grants, RLS, function list, auth schema readability, MFA settings) | before 1D closes | needed to turn R-5 into evidence |
| 6 | Confirm GitHub repository visibility and plan; approve the first CI run of `db-tests.yml` and `security.yml` | before enabling | CI changes are staged only |
| 7 | Confirm separate staging and production Supabase projects | before pilot | |
| 8 | Confirm backups, PITR and private-storage backup | before pilot | unverified |
| 9 | GST registration and invoice formats (accountant) | Phase 3 | |
| 10 | Private malware scanner | before uploads | uploads stay disabled |
| 11 | Vercel plan and scheduler | before operational pilot | no activation in 1A |

## New technical blockers and unknowns from this slice

| # | Item | Status | Detail |
|---|---|---|---|
| B-1 | `SECURITY DEFINER` functions reading `auth.sessions`, `auth.mfa_factors`, `auth.mfa_amr_claims` | Verified-local, **Unverified hosted** | works on the local stack as owner `postgres`; the hosted project must be tested read-only before any migration is applied there |
| B-2 | JWT `session_id` claim present on hosted tokens | Unverified | the gate refuses tokens without it (fail-closed), so a hosted GoTrue without it would deny all staff |
| B-3 | Hosted MFA settings (TOTP enrol/verify enabled, enforcement options) and plan limits on session time-boxing | Unverified | Supabase documents session time-boxing and inactivity timeouts as plan-dependent |
| B-4 | CAPTCHA on password recovery (`resetPasswordForEmail`) | Unverified | the re-onboarding route calls it with the service client; if hosted CAPTCHA protection is on it may need a token and the e-mail would not be sent. The database part is complete either way |
| B-5 | SMTP and invitation e-mail delivery on the hosted project | Unverified | invitations use Auth's own e-mail; the local stack accepts them without a mail server |
| B-6 | Apply order for any hosted environment | Documented | apply migration 019, **immediately** run `02_attest_staff.sql` for current administrators, verify, then attest or re-onboard the rest. Until attested, staff there are locked out by design |
| B-7 | First real GitHub Actions run of the updated workflows | Blocked on owner | syntax is Prettier-checked; runner differences may show up on the first run |
| B-8 | gitleaks not run locally | Unverified | prepared in CI with a checksum-verified binary; a plain pattern scan was repeated and found only the known `.env.local` files |
| B-9 | Playwright clean run on the user's real dev servers | Not run | the isolated copy was used instead, because ports 3000/3001 are held by the user's servers (not stopped) |

## Constraints respected

No hosted service contacted; no `supabase link`, `db push`, `db pull` or linked-project command; existing `supabase/.temp` and `.env*` files left unmodified (the env files were read locally once, only to classify credential categories by prefix; no value was printed or copied); no paid service bought or enabled; no commit, push, merge or deploy.
