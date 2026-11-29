# 5. Security and privacy audit

Read-only review following the project's `hms-role-security-review` procedure. **Deploy status for every database finding: `code-only`** (migration text read; nothing applied or run). Static suite `pnpm test:security` passed 11/11 locally; it checks text patterns, so it supports but does not prove runtime behaviour. Dummy principals only; no secrets or patient data were read or printed.

## 5.1 Findings (most severe first)

### S-01 Audit trail is neither tamper-evident nor complete: High (all roles; compliance)
- **Where:** `supabase/migrations/202611240003_finance_cms_audit.sql:66-72` (table), every `INSERT INTO hms.audit_logs`, `008:92-96` (reader), `011:87` (patient self-read written with `branch_id NULL`).
- **What:** (a) `request_id` is never populated; (b) `result` is always the literal `'success'`, so **denied and failed attempts are not recorded** (`'denied'`/`'failed'` appear only in the CHECK); (c) no IP, user agent, role or before/after values; (d) rows can be updated or deleted by any role holding table privileges: no trigger or revoke; (e) no hash chain or checksum; (f) the admin audit view returns no actor name and omits `NULL`-branch rows (patient self-reads).
- **Exploit path:** a user with database access (including a compromised service-role key, or a mis-granted `service_role`: **needs validation**) edits or deletes an audit row; repeated forbidden probes by a rogue staff account leave no trace.
- **Evidence:** confirmed in code. **Fix:** report 3 G03/G04 (append-only trigger, hash chain, denial logging, request context). **Test:** `verify_audit_chain()` after a tamper attempt; forbidden RPC yields a `denied` row.

### S-02 No database-level immutability of clinical and financial history: High (doctor, reception, admin)
- **Where:** absence of triggers across all migrations; relevant tables `clinical_notes`, `prescriptions`, `prescription_items`, `diagnoses`, `vitals`, `appointment_status_history`, `payments`, `refunds`, `webhook_events`.
- **What:** "issued prescriptions are immutable" is true only through the RPCs. `hms_v3_issue_rx` snapshots names (`011:73-74`), but nothing stops an `UPDATE hms.prescription_items` by a privileged role.
- **Exploit path:** a mistaken or malicious SQL session changes a dose after issue; no record shows it.
- **Evidence:** confirmed in code. **Fix:** G03. **Test:** UPDATE/DELETE as owner and as `service_role` must error on each table.

### S-03 Privacy lifecycle undefined: High for go-live (patients; hospital)
- **Where:** callback consent validated but not stored (`apps/portal/app/api/public/inquiry/route.ts:48`; table has no notice column, `015:18`); no retention or purge for inquiries, audit, documents; no data-subject workflow; no breach procedure in the repo.
- **What:** the platform stores identifiable health data and phone numbers. India's DPDP Act 2023 and clinical-establishment record rules attach duties (notice, consent, access/correction, retention). **Counsel must confirm which apply and the retention periods.**
- **Evidence:** confirmed absence in code and docs (`grep` for retention/erasure/anonymise found nothing). **Fix:** G18. **Test:** every inquiry carries a notice version; purge job removes expired rows; DSR export is patient-scoped.

### S-04 Staff TOTP can be enrolled by whoever signs in first: Medium (staff accounts; **needs validation**)
- **Where:** `apps/portal/app/api/v1/[...action]/route.ts:221-236` (`auth/mfa`): any authenticated session with no verified factor receives a new enrolment (existing unverified factors are removed and re-enrolled).
- **Exploit path:** staff account created with a known or leaked temporary password; before the real owner enrols, an attacker signs in, enrols their own authenticator, reaches AAL2 and uses the account.
- **Evidence:** code; whether Supabase additionally blocks this depends on project MFA settings (**unverified**). **Fix:** G15. **Test:** attacker with password-only cannot reach any `staff/*` RPC if a role is attached before factor verification.

### S-05 No step-up authentication and weak session revocation: Medium (staff)
- **Where:** `008:3-5` checks `aal = 'aal2'` only; refund approval (`010:25-45`), role change (`014:8-20`) and invites use the same check. Session tokens survive role revocation (documented in `docs/OPD-EXPANSION-HANDOVER.md`); DB rechecks membership each call, so *database* access is revoked immediately (`004:30`, `has_permission` joins `m.active`), but the JWT and any open page remain.
- **Fix:** G15 (recent-AAL2 requirement for money and role actions; admin "deactivate and sign out everywhere" via admin API).

### S-06 `super_admin` can read patient demographics: Medium (privacy, least privilege)
- **Where:** `009:3`. Contradicts `004:6` ("no implicit clinical rights") and is not caught by `supabase/tests/verify_baseline.sql`, which only asserts no `clinical.%` permission.
- **Fix:** G16.

### S-07 Doctor access never expires after a visit: Medium (privacy)
- **Where:** `confirm_care` (`006:51-56`) creates the assignment; revocation only on cancellation (`008:115`, `010:16`, `018:105`). See report 4 section 4.6.
- **Impact:** lifetime access for any doctor who once had a confirmed booking; after G01 it will include colleagues' signed notes. **Fix:** decide a chart-sharing policy, then add an expiry or a consent flag.

### S-08 Document handling gaps: Medium (doctor, reception, patient)
- **Where:** `apps/portal/app/api/v2/[...action]/route.ts:131-198`, `v3:65-119`, `014:36-70`.
- **What:** scanner is an external service that the repository does not provide, so uploads are blocked until one is built (fail-closed, good); no release/retract after upload; no archive or retention; `original_name` stored raw (rendered through React, escaped); size cap relies on `Content-Length` then re-checks `file.size` (adequate); signed URL TTL 60 s issued only after `hms_v3_document_access` succeeds (`v2:84-91`), good.
- **Fix:** G19.

### S-09 Minimal CSP, no HSTS in app config: Medium (all)
- **Where:** `apps/portal/next.config.ts`, `apps/website/next.config.ts`: CSP = `frame-ancestors 'none'; base-uri 'self'; object-src 'none'` only. Cookies are `httpOnly`, `sameSite=lax`, `secure` in production (`lib/server/supabase.ts`, `proxy.ts`). **Fix:** G17.

### S-10 Password change relies on Supabase settings: Medium, **needs validation**
- **Where:** `v2:208-214`: `auth.updateUser({password})` then global sign-out; no current-password check in app code. If Supabase "secure password change" is off, a hijacked session can set a new password. **Fix:** confirm the setting; enforce recent sign-in.

### S-11 Abuse and rate limits depend entirely on Supabase and CAPTCHA: Low
- **Where:** no limiter in `/api/v*`; `payments/order` and `payments/recover` call Razorpay per request for authenticated users (`razorpay.ts:46-107`); SQL limits exist for bookings (`006:103`) and inquiries per phone (`015:26`), not per IP. **Fix:** Vercel firewall rule or an `rate_limit` table; per-user cap on provider calls.

### S-12 Link scanners can consume invite/recovery tokens: Info
- **Where:** `app/auth/confirm/route.ts:1-14` uses `GET` with `token_hash`; an email security scanner that prefetches links may use the one-time token. Mitigation: confirmation page that requires a click (`POST`).

### S-13 Nurse role has no working permissions: Info
- `nurse` holds only `appointments.assigned.read` (`004:20`) but every assigned-read check also requires the caller to be an assigned *doctor* (`is_assigned_doctor`), so nurses see nothing. Documented as deferred delegation; avoid creating nurse accounts until implemented.

## 5.2 Role and surface review: results

| Scenario | Result (code reading) |
|---|---|
| Patient A reads patient B's booking, invoice, cancellation quote, document, order | Denied: ownership predicates `booking_user_id = auth.uid()` or `v4_owner` / `patient_owners` in `hms_v3_invoice` (`012:73`), `hms_v4_cancel_quote` (`018:62`), `hms_v3_document_access` (`014:68`), `hms_claim_order` (`007:7`) |
| Patient → any `staff/*`, `v2`/`v3` staff action | Denied: `hms_staff_context` returns NULL without membership and AAL2 (`008:6-10`); route throws `FORBIDDEN` |
| Anonymous → anything except catalog, slots, public content, policy, callback, OTP | Denied by grants (`006:117-119`, `009:81-82`, `018:181`); **must be re-asserted in a live DB** (`verify_live.sql`) |
| Receptionist → clinical notes, prescriptions, refund approval, role change | Denied: lacks `clinical.assigned.*`, `prescriptions.issue`, `refunds.approve`, `roles.manage` (`004:16-22`) |
| Billing → clinical data | Denied; only `billing.read`, `payments.collect` |
| Doctor → unassigned patient or another doctor's appointment | Denied for `hms_v3_care`/draft/record/Rx via `v3_clinical_access` (`011:15-21`). MRN timeline allows any doctor with *an* assignment to the patient (S-07) |
| Content manager → publish | Denied: publish needs `cms.publish`, held only by `super_admin` (`009:32`) |
| `super_admin` → clinical records | Denied (no clinical permission); demographics allowed (S-06); can assign roles including `super_admin`, with no four-eyes control (`014:8-20`) |
| Staff with AAL1 session | Denied by `staff_permission` (`008:3-5`) |
| Deactivated or role-revoked member | Denied on the next RPC (`004:30` joins `m.active`, `user_roles`) |
| Cross-branch / cross-organisation | Denied by `p_branch`/`p_org` predicates; single branch today, so **untested in practice** |

## 5.3 Route checklist (per the skill's 11 questions)

| Check | Result |
|---|---|
| Authenticated before data access, uses `auth.getUser()` | Yes (`supabase.ts` `currentUser`); order verified in v1 GET, v1/v2/v3 POST |
| Specific permission in SQL, not "is staff" | Yes (`staff_permission(org, branch, key)`) |
| AAL2 on staff RPCs | Yes (`008:3-5`) |
| IDOR on ids from URL/body | Scoped inside SQL; no handler passes a user id except service-role payment RPCs, which are given `user.id` from the verified session |
| Identity/money from body | No: fee read from `doctors.fee_paise`, org/branch from env + `staffContext` |
| Service-role usage | Document download/upload, invite, payment settlement, callback: each preceded by a user-scoped authorization RPC, except callback (public, CAPTCHA-gated) |
| CSRF `sameOrigin` on all state-changing POST | Yes except the HMAC-verified webhook; `public/inquiry` uses its own allow-listed origin; cron uses a bearer secret |
| Response over-sharing | Errors mapped through fixed tables; `no-store` set |
| Enumeration | CAPTCHA on OTP/login/recover; booking lookup owner-scoped; `BOOKING_LIMIT` |
| Fail-closed | 401/403/503 as expected; cron requires secret ≥ 32 chars, constant-time compare and `HMS_DEMO_MODE==='false'` |
| Payments | Raw-body HMAC before state change; event id persisted; amount/order/currency matched to DB and provider; settlement RPCs `service_role` only; test/live key guard (`payment-crypto.ts:allowedPaymentKey`) |

## 5.4 Re-verification of the skill's "leads to verify"

1. v1 GET order: `catalog`, `slots`, `bookings`, `auth/session` precede `staffContext`; nothing else above it. 2. v2/v3 patient RPCs scope to `auth.uid()` inside SQL: confirmed by reading. 3. `hms_clinical_draft` checks assignment, `clinical.assigned.write`, AAL2 and audits reads (`008:121-140`). 4. `hms_v3_roles`: `roles.manage` only, cannot target self, cannot cross organisation; can grant `super_admin` (S-note). `hms_v3_link_invite` restricts roles to four non-clinical roles and rejects existing memberships (`014:26-28`). 5. Refund path as above. 6. Grants: only `hms_catalog`, `hms_available_slots`, `hms_public_content`, `hms_v4_policy` to `anon`; `hms_book_self` and `hms_cancel_self` revoked from `authenticated` (`018:177-178`). 7. Auth callback and confirm use fixed redirects; no `next` parameter. 8. Inquiry: allow-listed origin, Turnstile with hostname check, 503 when unconfigured. 9. Missing Supabase env makes pages redirect to `/login`, not open. 10. Seed is fictional.

## 5.5 What I could not check

Live grants and RLS state; Supabase Auth configuration (MFA enforcement, SMS provider, rate limits, secure password change, session lifetime); Vercel environment variables and headers (HSTS); Razorpay dashboard (auto-capture, subscribed events, webhook secret rotation); whether `service_role` holds table privileges on `hms.*`; scanner implementation and data-processing terms; any production data; real-device behaviour.

## 5.6 Owner actions

1. Decide chart-sharing policy among doctors (S-07) before finalising encounters.
2. Confirm Supabase MFA, CAPTCHA, SMS and secure-password-change settings; record screenshots in the staging evidence file.
3. Engage counsel on DPDP and record-retention periods; approve the privacy notice text and version.
4. Provision a scanner or decide to disable clinician uploads at launch.
5. Rotate any key that has ever been pasted into chat, tickets or documents; keep `SUPABASE_SERVICE_ROLE_KEY` out of the website project.
