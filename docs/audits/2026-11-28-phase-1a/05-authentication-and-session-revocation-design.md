# Phase 1A / Deliverable 5: Authentication, recent-authentication and session-revocation design (tasks A4 and A5)

Status: implemented and tested locally (migration 019, portal routes). Hosted behaviour is `Unverified`.

## 1. Trusted evidence

| Question | Evidence read in SQL | Why not the token |
|---|---|---|
| Who and which session? | `auth.jwt()->>'session_id'`, joined to `auth.sessions` for `auth.uid()` | a signed JWT stays cryptographically valid until it expires even after the session is deleted |
| Is it multi-factor? | `auth.sessions.aal = 'aal2'` **and** the JWT `aal` claim | the table is the live truth |
| Which factor? | `auth.sessions.factor_id` must be in the account's approved factors | verifies the session was reached with the *approved* device |
| Is MFA recent? | `auth.mfa_amr_claims.updated_at` for `totp` on **this session** | measured: a token refresh does **not** move it; a new TOTP verification in an AAL2 session **does**. `iat` and `refreshed_at` are never used |

## 2. Per-call enforcement

`hms_private.staff_permission` (the single gate behind 50 of the 83 callable `hms_*` functions) and `hms_staff_context` now require `staff_session_ok` (live AAL2 session, approved factor, no unapproved factor, onboarding `active`, membership active). Because it is evaluated on **every** call:

* deactivating a membership, removing a role, deleting a session, or injecting an unapproved factor takes effect on the **next** request (tested: deletion of the session row stops an unexpired JWT immediately);
* cached client role data (`roles` in the context response, `localStorage`, UI state) grants nothing.

## 3. Recent-authentication gate

`staff_permission` raises `STEP_UP_REQUIRED` for these permissions when the session's last TOTP verification is older than `recent_mfa_seconds`:

`refunds.approve` (refund review and processing), `roles.manage` (role changes), `users.manage` (team list, invitations, onboarding steps, deactivation, re-onboarding), `settings.manage` (branch and doctor settings, schedule generation, notification settings).

* Default **600 s**, per-organisation policy row `hms.security_policy.recent_mfa_seconds` (60 to 3600). The policy table is changed only by the database owner today (no API): "approved policy" means the owner's decision.
* The error is raised **only after** the permission check passes, so a caller without the permission sees plain `FORBIDDEN` and learns nothing.
* Service-mediated invitations (`hms_v5_invite_staff`) cannot name a session. The portal first calls `hms_v5_admin_gate` with the caller's own session (session-level check, **before** any Auth user is created), and the SQL function then requires *any live AAL2 session of the acting administrator* with a recent TOTP (user-level check). Both must pass.
* Portal behaviour: `/api/v1|v2|v3` map it to HTTP 401 with `code: "STEP_UP_REQUIRED"` and the message *"Your last authenticator check is too old. Sign out, sign in again with your authenticator code, then retry."* Step-up without signing out is possible through `POST /api/v1/auth/mfa-verify` with a fresh code (tested); the admin screen does not yet offer an inline prompt (owner decision, report 13).

## 4. Revocation

| Event | Database | Supabase Auth (portal, supported mechanism) |
|---|---|---|
| Deactivate staff | membership inactive, onboarding `suspended`, **all sessions of the user deleted** (refresh tokens go with them) | `auth.admin.updateUserById(id, { ban_duration })` so refresh and password sign-in fail (tested: a banned user cannot sign in or refresh) |
| Reonboard (lost device, suspected misuse) | membership inactive, factors and sessions deleted, onboarding back to `invited` | ban lifted, Auth's own recovery e-mail sent so a new password is set; full verify, confirm, approve sequence repeats |
| Role removed | next call refused by the existing permission check | none needed |
| Approval | the invitee's earlier sessions (including any held by an attacker) are deleted | none |

**Documented JWT limitation.** Revocation of a *Supabase access token* is not possible before it expires (default 1 hour). What the design guarantees is that every `hms_*` RPC refuses it at once (session row and membership are checked per call). Other services that trust the JWT without consulting the database (for example Storage signed access through the same token) are outside this guarantee; the portal's private-document path always goes through a gated RPC first.

## 5. Security events (task A5)

`hms.security_events` (append-only at row level, RLS on, no grants, no Data API access). Columns: `occurred_at`, `event_type`, `actor_user_id`, `target_user_id`, `organization_id`, `branch_id`, `result` (`success` / `failed` / `denied`), `correlation_id`, `detail` (small JSON object; a CHECK rejects keys named password, secret, token, code, otp, totp, session, jwt).

Recorded: `onboarding.invited`, `.identity_verified`, `.code_failed`, `.code_locked`, `.code_expired`, `.confirmed`, `.approved`, `.attested`, `staff.deactivated`, `staff.reonboard_started`. Never recorded: passwords, OTPs, TOTP secrets, the confirmation code, tokens, patient information. A test scans every event of a full onboarding for the invitee's password and TOTP secret, the administrators' credentials, the issued code and any JWT-shaped string.

Correlation id: the portal supplies a fresh UUID per action (`p_correlation`).

**Known limitation (deliberate).** An **authorisation denial that raises an exception rolls back its own event row.** Failure paths that must persist (a wrong confirmation code and its counter) therefore return a result instead of raising; ordinary `FORBIDDEN` denials are not yet recorded. Phase 1B's audit core must provide denial events that survive rollback (task D-5).

### Integration with Phase 1B's audit architecture

1. Phase 1B's request-context helper becomes the single source of `correlation_id`; `hms_private.sec_event` will call it instead of taking a parameter.
2. The hash chain and external checkpoint export cover `hms.audit_logs` first; `hms.security_events` joins as a second stream (its own chain head) once the chain's concurrency design is proven.
3. The two tables stay separate: `security_events` is identity and access (retention and access rules differ from clinical `audit_logs`); a read function with `audit.read` is added in 1B.
4. The row-level append-only trigger here is replaced by the general immutability triggers (D-2).
