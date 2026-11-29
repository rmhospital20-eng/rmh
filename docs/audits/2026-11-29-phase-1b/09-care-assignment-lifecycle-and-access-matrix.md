# Phase 1B / Deliverable 9: Care-assignment lifecycle and access matrix (slice 1B.5)

Migration `202611240024_care_assignment_lifecycle.sql`. Tests: `tests/db/14-care-lifecycle.test.cjs` (20), upgrade paths (conversion), suite 03 matrix probe.

## States and transitions

```
 confirmed booking                verified check-in                 finalised consultation (Phase 1C calls the private transition)
   (pending) ───────────────────────► (active, 48 h) ────────────────────────► (continuing, 90 days)
       │  custodian pre-visit grant (1 to 72 h) ─►(active)                          │
       │                                           custodian renewal (reason, scope, days) ◄─┘
       └──── explicit revoke (treating doctor / custodian / administrator) ──► (revoked, final)
       └──── cancellation of the only live appointment ──────────────────────► (revoked, "cancellation")
   active/continuing past access_expires_at ──► (expired, derived; denied everywhere)
```

Stored: `phase` (pending, active, continuing), `access_expires_at` (required for active and continuing, enforced by a CHECK: fail closed), `revoked_at`, `revoke_kind` (cancellation, explicit), `revoked_by`, `revoke_reason`, `source_appointment_id`. Derived by `hms_private.care_state`. Every lifecycle change appends to `care_assignment_events` (append-only).

## Access matrix (doctor who is the assignment's doctor; all verified by tests)

| State | Chart (`hms_v3_care`) | Documents list | MRN timeline / search | Draft read and edit | Scheduling (own appointment) |
|---|---|---|---|---|---|
| pending | deny | deny | none | deny | **allow** |
| active (unexpired) | allow | allow | allow | allow | allow |
| continuing (unexpired) | allow | allow | allow | allow | allow |
| expired (active or continuing) | deny | deny | none | **deny, including their own draft** | allow |
| revoked (explicit or cancellation) | deny | deny | none | deny | allow |

| Actor | Can | Cannot |
|---|---|---|
| Treating doctor | read while active/continuing; revoke their own relationship (even a pending one) | renew or extend their own access; read after expiry; grant pre-visit |
| Medical-records custodian (not the treating doctor) | list (with MRN); pre-visit grant; renew; correction authorisation; revoke | **read the chart** (verified: custodian denied `hms_v3_care`) |
| Administrator (`users.manage`) | list (no MRN, no patient fields); revoke | read the chart; renew; grant |
| Reception, billing, unrelated doctor, content manager | nothing here | all of it (denied and recorded) |

## Rules verified

* **Viewing never extends access** (expiry unchanged after repeated reads).
* **Delayed events:** a check-in that arrives after an explicit revocation does not reactivate it, and creates no new live relationship; a **new** booking after the revocation is a fresh pending relationship that activates normally.
* **Cancellation never revokes another valid relationship:** cancelling a second appointment leaves a valid continuing-care relationship; even the legacy direct `revoked_at` update (what old cancellation code does) cannot end a valid continuing relationship; cancelling a pending booking is classified `cancellation`, not explicit.
* A revocation is final (cannot be un-revoked, renewed or re-dated); phases only move forward (the single backward move, continuing to active, exists only for custodian-authorised correction access).
* Renewal bounds: continuing care at most 180 days per renewal; correction at most 7 days; reason (3 to 200 characters), scope and expiry mandatory; pre-visit 1 to 72 hours, pending relationships only.
* Policy windows change only through `hms_v5_care_policy_set` (settings permission + recent authenticator check + bounds + old/new recorded); a new check-in and a new finalisation immediately use the new values.
* **Every chart read path goes through one gate** (`has_care_assignment` / `v3_clinical_access`); a catalogue sweep fails the suite if a function that reads clinical tables bypasses it (the reception prescription register and handover are the two reviewed exceptions: they use the `prescriptions.archive` permission, not a doctor chart read).

## Existing-data conversion rules (tested on the 018 and 019 upgrade paths)

1. Every existing relationship becomes **pending** (no chart access): no historical access is granted automatically.
2. A relationship whose patient is **checked in or in consultation with that doctor at the moment of the upgrade** becomes **active** for the active window, so a consultation in progress is not cut off.
3. Previously cancelled (revoked) rows are classified `cancellation`.
4. Each existing row gets a `created` event; **no encounter is marked signed**, and no continuing-care window is started (that needs a finalisation, which does not yet exist).
5. Consequence to plan for: after upgrading a hospital that has finished visits, doctors cannot read those old charts until a new visit starts, the custodian approves a correction/renewal, or Phase 1C's finalisation exists. This is the safe default; a bulk "grant continuing care for recently completed visits" is deliberately **not** provided, because it would grant access nobody has approved.
