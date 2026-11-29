# Phase 1B / Deliverable 4: Administrator lockout protection and recovery design

Migration 020; tests in suite 10 ("administrator availability").

## Definition

An **administrator** is an active, onboarded member holding `users.manage` anywhere in the organisation (today: `super_admin`). Two are needed for the two-person onboarding rule: an inviter and an independent approver.

## Rules enforced in SQL

All serialised by one per-organisation advisory lock, so concurrent removals cannot both succeed.

| Action | Routine | Emergency (`p_emergency=true`, reason required, recorded as `staff.emergency_suspended`) |
|---|---|---|
| Deactivate an administrator | refused (`LAST_ADMIN_PROTECTED`) if fewer than two would remain | allowed if at least one would remain |
| Re-onboard (factor reset) an administrator | same | same |
| Grant or strip the administrator role through the generic role function | **not possible**: `hms_v3_roles` cannot grant or remove `super_admin` | not possible |
| Act on yourself | refused | refused |
| Remove the last administrator through the API | refused | refused |

Concurrency test: three administrators, two simultaneous removals that are each legal on their own. Exactly one succeeds, the other gets `LAST_ADMIN_PROTECTED`, and at least two administrators remain.

The generic role function also refuses accounts whose onboarding is not active, new nurse assignments, custodian assignment to a non-doctor, and the author-plus-reviewer role combination (report 5).

## Recovery procedures (owner-controlled; no permanent bypass)

1. **One remaining administrator.** The owner runs `supabase/setup/02_attest_staff.sql` for a second, in-person-verified person. No API path creates an administrator.
2. **An administrator loses their authenticator.** The other administrator uses *Reset authenticator*; verify, confirm and approve repeat. Approval needs a different administrator than the inviter, so the person being reset can never approve themselves.
3. **Suspected compromise of an administrator.** The other administrator uses the emergency option (one administrator remains). If the compromised account is the *last* administrator, the owner runs `supabase/setup/03_incident_suspend.sql` (`hms_private.incident_suspend_staff`: no grant to any API role, typed confirmation `INCIDENT_CONFIRMED_BY_OWNER`, reason recorded). It only removes access: membership inactive, onboarding `suspended`, sessions deleted, security event `staff.incident_suspended`.
4. **Restoring** access after an incident is deliberate and separate: re-activate the membership as the owner and attest in person (attestation refuses an inactive membership, so reactivation is an explicit decision), or re-onboard through the portal.
5. **Zero administrators** (after step 3 on the last one): the same as step 1.

## Deliberately not provided

No break-glass role, no onboarding bypass flag, no setting that waives the two-person rule, no administrator who can approve their own invitation, no API that can suspend the last administrator.

## Residual

Two administrators controlled by one person defeat the two-person rule, so the owner must designate two independent people (report 14). A compromised administrator together with a colluding second administrator can do anything administrators can do; the audit chain and external checkpoints are detection, not prevention.
