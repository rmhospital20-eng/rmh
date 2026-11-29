# Phase 2: OPD, patient identity, walk-ins, queue, scheduling

Status: built and checked locally (database, HTTP routes, type check, lint). Not committed, not deployed, hosted systems untouched. Browser testing of the new screens and the full regression run are deferred to the combined testing phase.

## What exists now

| Area                | Where                                                                                              |
| ------------------- | -------------------------------------------------------------------------------------------------- |
| Database            | migrations `202611240026` (identity, drafts, notices, hold sweep) and `202611240027` (queue, walk-ins, scheduling) |
| Portal routes       | `apps/portal/lib/server/opd.ts`, used by `/api/v2`; `/api/v1/bookings/create` now takes date of birth and sex |
| Screens             | `apps/portal/features/live/opd.tsx` (OPD queue, reception desk, reviews, scheduling); prescription draft autosave in the care workspace; correction notices in patient records; date of birth and sex in online booking |
| Database tests      | `tests/db/16-opd-operations.test.cjs` (13 checks) and one HTTP check in `06-api-routes.test.cjs`  |

## Rules that are enforced in the database

- **Patients.** Name, birth date (exact, estimated age, or unknown) and sex are the only required fields. A phone, e-mail or smartphone is never required. A child needs a guardian name and phone. A verified phone proves nothing about identity.
- **Duplicates.** Registration compares normalised names, birth dates and phones. A match is returned as data; staff either choose the existing patient or register a different person with a written reason, which creates a review record. A shared phone alone only warns (families share phones). Nothing is merged automatically; merging needs its own approved policy.
- **Walk-ins.** A walk-in is a normal appointment (source `walk_in`) anchored to an internal, non-bookable slot, so every existing query keeps working and online booking concurrency is unchanged. It obeys working hours, breaks, holidays, leave, the doctor's daily limit and the walk-in limit, and cannot duplicate an active visit with the same doctor on the same day.
- **Queue.** States are separate from appointment and payment status. Tokens are `OPD-001` style, unique per branch, doctor and local day, allocated atomically; history is append-only. Ordering is a branch setting (appointment time, arrival time, or the earlier of the two). Only the assigned doctor can set a clinical priority, with a reason.
- **Completion.** A doctor can no longer complete a visit through the status API. Finalising the consultation note completes the visit in the same transaction.
- **Cancelling.** A visit with money taken is never cancelled from the queue; it goes through billing and refunds. Moving a walk-in to another doctor is allowed only while unpaid.
- **Follow-ups.** Inside the follow-up window (branch setting) the consultation fee is zero.
- **Schedule changes.** Holidays and breaks that would hit booked visits are refused and the booked visits are listed for an authorised person to resolve. Existing bookings are never changed silently.

## Expired holds (D-9)

`hms_v3_maintenance` first releases expired unpaid holds, then generates slots. Payment orders are left alone on purpose so a payment captured late still reconciles through the existing reconciliation path. The sweep is idempotent and never touches confirmed, captured or completed visits.

The scheduler is **prepared, not active**. `.github/workflows/maintenance-staging.yml.disabled` already calls the authenticated maintenance route; activation steps are in that file's header. Nothing in this phase turns it on.

## Not built in this phase

- Optional waiting-room display screen: built in Phase 3 (see PHASE-3-FINANCE.md).
- Irreversible patient merging.
- Real SMS, WhatsApp or e-mail delivery (templates exist; providers stay off).
- Browser (Playwright) coverage of the new screens, load tests, upgrade-path rerun and the security review of the new functions: deferred to the combined testing phase.
