# Phase 1B / Deliverable 3: Residual authentication-risk remediation (slice 1B.1)

Migration `202611240020_session_bound_operations_and_admin_safety.sql`. Tests: `tests/db/10-session-bound-and-admin-safety.test.cjs` (21), `09-staff-onboarding` (adapted), the live browser spec.

## 1. R-2: service-mediated operations are now bound to the initiating session

**Before.** `hms_v3_document_add`, `hms_v4_paper_add` and `hms_v5_invite_staff` were service-role-only but trusted a caller-supplied `p_actor`. The upgrade harness proves this on the real 018 and 019 bases: the service role could store a document "as" the doctor with no session of that doctor at all (`r2_service_accepts_unauthenticated_actor: true`, in `evidence/up018.log` and `evidence/up019.log`).

**Now**, a three-step flow enforced in SQL:

1. The user's **own session** calls a grant function (`hms_v5_document_grant`, `hms_v5_paper_grant`, `hms_v5_invite_grant`). It runs the full staff gate (approved onboarding, approved factor, permission, assignment or branch, recent TOTP for sensitive permissions) and stores a row in `hms.operation_grants`: user, **session id**, organisation, branch, permission, resource, patient, a 120-second expiry, single use.
2. The portal passes only the grant id to the service-only function (`hms_v5_document_add`, `hms_v5_paper_add`, `hms_v5_invite_staff`). No actor parameter exists.
3. `hms_private.consume_grant` locks the row and re-validates **at consumption time**: operation matches; unexpired; unspent; the **same session is still live, AAL2, reached with an approved factor**; onboarding active; no unapproved factor; the permission is still held; for sensitive permissions, a TOTP on that session within the window. The recorded uploader is the grant's user.

Tested: replay refused; a grant of one operation refused for another (and not spent by the refusal); expired grant refused; ending the initiating session kills the grant **even though the same doctor has other live sessions** (other sessions do not substitute); membership or onboarding revoked between grant and use is honoured; a stale TOTP on the initiating session is refused at grant time and again at use; the storage path must stay inside the patient folder. The retired functions are revoked from every API role and the old 7-argument invite signature is dropped. The catalogue allow-list test now holds one reviewed entry (the denial recorder) instead of three.

Uploads stay disabled until an approved scanner exists (route behaviour unchanged: no scanner URL, no upload).

**Limit.** The grant id is a bearer secret held by the portal for at most two minutes. Someone holding the service key and the id can consume it once, but only as that user and for the operation it was issued for, never as someone else.

## 2. Rate limiting

Retained: five wrong codes lock a confirmation. Added: 15 confirmation failures per user per hour refuse further attempts (returned as `RATE_LIMITED` and recorded); 30 issued codes per organisation per hour. Code expiry, factor binding and independent approval are unchanged.

## 3. Revocation: exact effects (resolves the Phase 1A discrepancy)

| Event | Database effect | Auth account |
|---|---|---|
| Remove one permission (role set without it) | next call lacks it | untouched |
| Remove a role (`hms_v3_roles`) | permissions drop on the next call; **all sessions of that user are deleted** (tested) | **not banned** |
| Deactivate membership | membership inactive, onboarding `suspended`, all sessions deleted, next call denied | portal bans the Auth user **only if** the database reports no other active membership and no patient identity (`authBanAdvised`); a person who is also a patient, or works in another organisation, keeps that access (tested) |
| Factor replacement (`reonboard`) | factors and sessions deleted, onboarding restarts, membership inactive until approved | ban lifted, recovery e-mail sent |
| Suspected compromise | `emergency` deactivation (report 4) or the owner's incident script | the owner decides on a ban in the Auth dashboard |
| Whole-account suspension | only when explicitly intended | banned by the owner |

An access token already issued stays valid at other services until it expires (it carries the old session id); the database refuses it on the next call because the session and membership are gone. Branch scope: every one of these functions requires the permission at the target's branch, so a branch-level administrator gains no organisation-wide authority.

## 4. Managed-Auth dependency (an infrastructure blocker, not a reason to change the design)

The gate reads `auth.sessions`, `auth.mfa_factors` and `auth.mfa_amr_claims`. Supabase documents checking the JWT `session_id` against `auth.sessions`, and notes that a session row can outlive configured inactivity limits, so row existence alone is not complete validity. The gate also checks `not_after`; it does **not** know the project's inactivity timeout. Compatibility strategy: (1) the reads are isolated in four helpers (`staff_session_ok`, `session_ok_for`, `recent_mfa`, `session_recent_mfa`), so a change in the managed Auth schema is a one-place fix; (2) the local suites fail at once if a table or column changes; (3) hosted behaviour stays **Unverified** (report 14, B-1).

## 5. UX

An inline recent-authenticator prompt in the administrator panel retries the action on the same session after a fresh code (proven in the live browser spec). The emergency option is offered only after the database reports `LAST_ADMIN_PROTECTED`. The onboarding panel's lint warning is removed: the load effect no longer depends on the action helper.
