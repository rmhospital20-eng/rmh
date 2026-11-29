# Phase 1A / Deliverable 7: D-11 remediation evidence

Defect D-11 (Phase 0): a password-only attacker can enrol their own authenticator on a staff account that has no factor and obtain a staff context. Reproduced on local GoTrue in Phase 0; reproduced again at the start of this slice.

## 1. Red, then green

| Step | Result | Evidence |
|---|---|---|
| New test written first, run against the unmodified (018) schema | **FAILED for the right reason**: `must not return a staff context` with the attacker's `organizationId`, `branchId`, `name: 'QA victim'` returned | `evidence/red-09-before-fix.log` |
| Other new tests on the 018 schema | failed because the `hms_v5_*` interface and `attest_staff` did not exist (expected); the patient control test passed | same log |
| After migration 019 (fresh rebuild) | all 39 onboarding tests pass | `evidence/final-test-db.log` |
| Original Phase 0 reproduction `[G15/S-04]` in suite 07 | **passes** now; listed `fixed` in the manifest, so it fails the run if it ever regresses | `evidence/final-defects.log` |

## 2. Platform facts that shaped the fix (measured on local GoTrue, 2026-11-28)

* A password session (AAL1) can enrol the **first** TOTP factor and reach AAL2: the takeover is real.
* With a verified factor present, enrolling another at AAL1 is refused (`AAL2 required to enroll a new factor`): the second-factor hijack is blocked by GoTrue (asserted as a documented platform behaviour, plus a fail-closed test in case that ever changes).
* `auth.sessions.factor_id` pins a session to the factor that produced AAL2.
* `auth.mfa_amr_claims.updated_at` is the TOTP verification time; refresh does not move it.
* Deleting a session row makes GoTrue reject the session.

## 3. Required behaviours and the test that proves each

All tests are in `tests/db/09-staff-onboarding.test.cjs` (database/RPC level) unless noted; `06` is over HTTP against the built portal.

| Requirement | Test |
|---|---|
| AAL1 cannot access staff data | "an AAL1 session of a fully onboarded staff member is refused" |
| Password-only attacker cannot activate access by self-enrolling | "a password-only attacker who self-enrols a factor ... gets no staff access" (context null, direct `hms_staff_patients` and `hms_staff_appointments` refused) |
| Direct Supabase factor enrolment does not bypass onboarding | same test, plus "GoTrue itself refuses a second factor at AAL1" and "a verified factor that was not approved fails the account closed, and removing it restores access" |
| Expired invitation cannot activate | "an expired invitation cannot be verified or approved" (checked at verify, confirm and approve) |
| Revoked / replayed steps cannot activate | "replayed steps fail" (second verify, confirm, approve all refused), reonboarding wipes state |
| Attacker cannot approve own invitation; inviter cannot approve; invitee cannot verify | "the inviter cannot verify or approve their own invitation; the invitee cannot either"; the same over HTTP (403) |
| Factor replaced outside the process does not restore access | "a factor replaced outside the approved process does not restore access" |
| Role attachment impossible before approved completion | "roles are attached only at approval" (zero `user_roles` rows and an inactive membership until approval); the same over HTTP |
| Invitation theft (attacker has the password and enrolled first) | "invitation theft: an attacker holding the password but not the code cannot activate access"; "five wrong codes lock the code"; "reonboarding wipes the attacker" (factors and sessions deleted) |
| Brute-forcing the code | 8 digits, 5 attempts then lock (state back to `invited`, old code dead, admin must re-verify); failures commit because the function returns a result instead of raising |
| Legitimate onboarding works end to end | "invite -> identity -> confirm -> approve activates access with the planned role" (DB) and "onboarding over HTTP ..." (portal) |
| Existing patient OTP unchanged | "patient phone-OTP accounts are unchanged", the 91 Phase 0 tests (patient paths), and the upgrade test |
| Fail-closed for existing staff, controlled recovery | upgrade test: staff denied after migration; the owner script restores exactly the people listed |

## 4. Residual risks (honest list)

* **R-1 Availability grief.** Anyone holding a pending invitee's password and their own AAL2 session can burn the five confirmation attempts, forcing the administrator to re-verify. Availability only; no access is gained. Mitigation: re-verification; consider per-user rate limits in Phase 1B.
* **R-2 Two legacy service-role upload functions** (`hms_v3_document_add`, `hms_v4_paper_add`) authorise their `p_actor` by membership without the onboarding gate. They are service-only, reached after a gated user-session RPC, and uploads are disabled until a scanner exists. A test pins this exact allow-list so a new ungated path fails CI. Fix in Phase 1B.
* **R-3 Social engineering of the verifier** (handing the code to the wrong person) defeats the control. Mitigation: a written procedure, the second approver, and the audit trail.
* **R-4 Single-administrator hospital.** The two-person rule cannot be satisfied; the second administrator must be created by the owner attestation script. Owner decision.
* **R-5 Hosted behaviour is unverified:** hosted GoTrue version, whether `session_id` is in the JWT, whether `SECURITY DEFINER` functions may read `auth.*` there, MFA enforcement settings, CAPTCHA on `resetPasswordForEmail`, SMTP for invitations.
* **R-6 Owner-level compromise** can attest or alter anything; detection is Phase 1B's job.
