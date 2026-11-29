# Phase 1A / Deliverable 4: Staff onboarding architecture and threat model (task A2)

Status: **design, written before the implementation**; implementation evidence is in report 07. Scope: local synthetic stack only; hosted behaviour is `Unverified`.

## 1. Problem (defect D-11, reproduced)

Staff authorization today is "AAL2 session + active membership + role permission". **Nothing ties the second factor to the person.** Measured on local GoTrue (`evidence/` probes, 2026-11-28):

| Fact | Result |
|---|---|
| Password-only session (AAL1) enrols a first TOTP factor when none is verified | **Allowed** → verifies it → session becomes `aal2` |
| Same session enrols a second factor while one is verified | Refused (`AAL2 required to enroll a new factor`) |
| `auth.sessions.factor_id` | set to the factor that produced `aal2` |
| `auth.mfa_amr_claims.updated_at` for `totp` | set at TOTP verification; **not** moved by token refresh; **moved** by a fresh TOTP verification in an AAL2 session |
| Database owner can read `auth.sessions / mfa_factors / mfa_amr_claims`; role `authenticated` cannot | confirmed |
| Deleting an `auth.sessions` row | GoTrue rejects that session (`getUser` fails) |

Consequence: anyone who learns a staff member's password, before that staff member enrols a factor, can enrol *their own* authenticator and obtain a full staff session. A verified TOTP factor therefore proves nothing about identity. The fix must hold at the database boundary, because direct Supabase Auth and PostgREST calls bypass any portal route.

## 2. Principles

1. **Staff access is bound to an approved onboarding record**, not to "has a role" or "has some factor".
2. **The approved factor is pinned.** The session must have reached AAL2 *with a factor that was approved*, and the account must hold no verified factor that was not approved. A factor added or replaced outside the process fails closed (for everyone, including the legitimate holder) until re-approved.
3. **Independent approval.** Inviter, identity verifier/approver and invitee are distinct people; nobody approves their own access.
4. **Identity is proven out of band.** Possession of the invitation link or password proves nothing. A one-time code is shown only to the verifier, who hands it to the invitee in person (or over an independent verified channel). The invitee presents it from their own AAL2 session.
5. **No role before approval.** Roles are stored as `planned_role` and attached at approval; membership stays inactive until then.
6. **Fail-closed migration, no permanent backdoor.** Existing staff have no onboarding record, so they are denied until an owner-run attestation. Attestation is a database-owner action (not an API, no grant), explicit and recorded.
7. **Authentication evidence is read from Auth's tables, not from token issue time.**

## 3. State machine

```
              invite (inviter, users.manage, recent MFA, service-mediated)
                 │
                 ▼
            ┌─────────┐  verify_identity (verifier ≠ inviter ≠ invitee,        ┌───────────────────┐
            │ invited │  users.manage, recent MFA) → issues one-time code ───▶ │ identity_verified │
            └─────────┘                                                        └───────────────────┘
              ▲  ▲                                                                   │ confirm(code)
              │  │ reonboard (admin, recent MFA)                                     │ by the invitee, own AAL2 session,
              │  │ — deletes factors + sessions                                      │ exactly ONE verified factor,
              │  │                                                                   │ ≤5 wrong tries, ≤15 min
              │  └───────────────┬───────────────────────────────────────┐           ▼
              │                  │                                       │      ┌───────────┐
        ┌───────────┐     deactivate (admin, recent MFA,                 │      │ confirmed │  factor set snapshotted
        │ suspended │◀──── ≠ self; membership inactive, sessions         │      └───────────┘
        └───────────┘       deleted, Auth ban by portal)                 │           │ approve (approver ≠ inviter ≠ invitee,
              ▲                                                          │           │ factor set unchanged since confirm)
              └──────────────────────────────────────────────────────────┴───────── active ◀┘
                                                                    (membership active, role attached,
                                                                     approved_factor_ids pinned, old sessions deleted)
```

Rules: transitions are one-way except `deactivate` (any → suspended) and `reonboard` (suspended/active → invited). Every transition is a single SQL function, row-locked, state-checked (replay of a finished step fails), and records a security event.

## 4. Steps in detail

| Step | Actor | Preconditions (all enforced in SQL) | Effect |
|---|---|---|---|
| Invite | inviter (admin) via portal; Auth user created with Auth's invite e-mail | actor has `users.manage` in the branch, actor ≠ invitee, actor holds an active onboarding and a recent TOTP; invitee has no membership | inactive membership, profile, **no roles**, onboarding `invited`, expires after `invite_ttl_hours` (72 h) |
| Invitee sets password, enrols TOTP | invitee | Auth's own flow (AAL1 may enrol the first factor) | nothing grants access yet |
| Verify identity | verifier (admin) | state `invited`, not expired, verifier ≠ inviter, ≠ invitee, `users.manage`, recent TOTP | state `identity_verified`; one-time 8-digit code (hash stored, 15 min) **returned once to the verifier** with method (`in_person` / `second_channel`) and a short note (never an ID number) |
| Confirm | invitee, own session | state `identity_verified`, code valid/unexpired/<5 failures, session is AAL2 with a **verified** factor, user holds **exactly one** verified factor | state `confirmed`, factor id snapshotted. Wrong codes are counted and **committed** (function returns a result instead of raising so the counter survives) |
| Approve | approver (admin) | state `confirmed`, approver ≠ inviter, ≠ invitee, `users.manage`, recent TOTP; invitee's verified factors **equal** the confirmed snapshot | `approved_factor_ids` pinned, membership active, planned role attached, invitee's sessions deleted (forces a clean sign-in), state `active` |
| Deactivate | admin | `users.manage`, recent TOTP, target ≠ self | membership inactive, onboarding `suspended`, target's sessions deleted; the portal then bans the Auth user so refresh tokens stop |
| Reonboard (recovery / factor replacement) | admin | `users.manage`, recent TOTP, target ≠ self | all the target's MFA factors and sessions deleted, onboarding `invited` (new expiry), membership inactive; portal unbans and sends Auth's recovery e-mail; the full verify → confirm → approve sequence repeats |

**Who is "admin"?** Holders of `users.manage` (today `super_admin`). With one administrator, the two-person rule cannot be met: the **second administrator must be provisioned by the owner attestation path** (section 6). This is stated as an owner decision (report 12).

## 5. Runtime check on every staff call

`hms_private.staff_session_ok(org)` (called from `staff_permission` and `hms_staff_context`) requires all of:

1. a JWT whose `session_id` exists in `auth.sessions` for `auth.uid()`, not expired, `aal='aal2'` in the table *and* the claim;
2. the session's `factor_id` ∈ the user's `approved_factor_ids`;
3. every verified factor of the user ∈ `approved_factor_ids` and at least one exists;
4. onboarding `state='active'` and membership active for that organization.

Then the existing branch/role/permission check applies. For **sensitive permissions** (`refunds.approve`, `roles.manage`, `users.manage`, `settings.manage`) the function additionally requires a TOTP verification on **that session** within `recent_mfa_seconds` (default 600 s, per-organization policy row), read from `auth.mfa_amr_claims.updated_at`, never from token issue/refresh time. Otherwise it raises `STEP_UP_REQUIRED` (revealed only to callers who hold the permission, so there is no permission oracle).

## 6. Bootstrap and migration of existing accounts

* **Fail-closed on upgrade.** Migration 019 adds tables and functions and changes no existing row. After it, every existing staff account is denied (no onboarding record). Patient (phone-OTP) paths are untouched.
* **Owner attestation** `supabase/setup/02_attest_staff.sql` (run as database owner in the SQL editor / psql; no API, no grant): for each listed e-mail it records `source='owner_attestation'` with the verification method and note and pins the account's **current** verified factors. The owner confirms in person that those factors belong to that person before running it; the script prints factor creation times to help. This is also how the first two administrators are created.
* **No bypass flag, no shared default password, no permanent recovery backdoor:** the owner's database credential is the root of trust and is the only path that skips the two-person rule; every use is recorded as a security event.
* Deployment order for any hosted environment (not authorized in Phase 1A): apply migration 019 → immediately run attestation for the current administrators → verify → attest the rest or re-onboard them.

## 7. Threat model (STRIDE over the new boundaries)

| # | Threat | Control | Test |
|---|---|---|---|
| T1 | Password-only attacker self-enrols TOTP and uses staff RPCs (D-11) | no onboarding record → denied at SQL; direct PostgREST path covered | 09: self-enrol, direct RPC |
| T2 | Attacker enrols a factor on an onboarded account | GoTrue refuses at AAL1; if a factor is added by any other means, the account fails closed | 09: second factor (GoTrue refusal + injected factor) |
| T3 | Legitimate holder replaces factor outside the process | new factor not in approved set → denied until re-approval | 09 |
| T4 | Invitation/link theft: attacker sets password, enrols own factor first | attacker lacks the one-time code; ≤5 tries then locked; confirm needs exactly one factor; approve rechecks the snapshot; sessions purged at approval | 09 |
| T5 | Self-approval / inviter approves own invite / invitee verifies | distinct-actor rules in SQL; invitee holds no `users.manage` | 09 |
| T6 | Replay or reuse of invitation, code or approval | one-way states, row lock, code cleared on use, expiry | 09 |
| T7 | Expired invitation activates access | expiry checked at verify, confirm and approve | 09 |
| T8 | Role attached before approval | roles stored as `planned_role`; membership inactive | 09 |
| T9 | Stale MFA used for refunds/roles/users/settings | `recent_mfa_seconds` from `mfa_amr_claims`, refresh does not renew | 09 |
| T10 | Revoked/deactivated user keeps working with a valid JWT | `session_id` must exist in `auth.sessions`; membership inactive; sessions deleted; Auth ban stops refresh | 09, 06 |
| T11 | Security events leak secrets | events carry codes of result only; test scans for the TOTP secret, password, code, tokens | 09 |
| T12 | Brute-forcing the confirmation code | 10^8 space, ≤5 attempts then lock, 15 min TTL, failures committed | 09 |
| T13 | Service-role path abused for invitations | `hms_v5_invite_staff` re-checks the actor's permission, onboarding and recent TOTP in SQL; the old `hms_v3_link_invite` loses its grant | 01/03/09 |

## 8. What this does not protect (stated plainly)

* A compromised **database owner** or Supabase project owner can attest accounts or read/alter anything; the controls give recorded evidence, not prevention, against that actor (Phase 1B's audit chain with external checkpoints addresses detection).
* **Social engineering of the verifier** (handing the code to the wrong person) defeats the control; the procedure and the second approver are the mitigation.
* **JWT lifetime.** An access token stays cryptographically valid until expiry (default 1 h). The controls above make PostgREST calls fail immediately (session row and membership are checked per call), but token validity at *other* services cannot be revoked. Documented in report 05.
* **Hosted behaviour** (`auth.*` schema readability from `SECURITY DEFINER` functions on the hosted project, GoTrue version differences, MFA enforcement settings) is `Unverified` until the owner approves a read-only hosted check.
* Patients are unaffected and still authenticate with phone OTP only.
