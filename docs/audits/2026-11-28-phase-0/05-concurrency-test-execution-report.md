# Phase 0 / Deliverable 5: Concurrency and data-integrity test execution report

Real HTTP requests through Kong/PostgREST into the production RPCs, many at once, then **database invariants** asserted by direct SQL. Local disposable stack, synthetic users. Full run: `pnpm test:db` = **91 passed, 0 failed, ~98 s** ([evidence/db/10-test-db-full-run.log](evidence/db/10-test-db-full-run.log)); the suite was also re-run several times while it was being developed (see "Test-development notes").

Unlike the static suite, these tests *would fail* if the guarantee broke: for example the 50-way booking race would show multiple successes if the unique index, lock or exclusion constraint were removed.

| Required scenario | Test | Result | What was asserted |
|---|---|---|---|
| 50 simultaneous bookings for one slot | 04-1 | **Passed** | exactly 1 success; the other 49 return `SLOT_UNAVAILABLE`; 1 live appointment and 1 invoice for the slot |
| Transaction rollback | 04-2, 05-2 | **Passed** | losers leave no patient, owner, contact or consent rows; `FEE_CHANGED` and `POLICY_CHANGED` leave no orphan patient |
| Repeated idempotency key | 04-3 | **Passed** | 12 parallel submissions with one `request_id`: 1 appointment, 1 invoice, identical answers |
| Online booking vs reception booking (x2 receptionists) | 04-4 | **Passed** | exactly 1 of 3 competing requests succeeds; 1 live appointment |
| Booking vs rescheduling | 04-5 | **Passed** | one winner; appointment's slot agrees with the reschedule outcome; old slot freed exactly when the reschedule won |
| Booking vs doctor leave (6 rounds) | 04-6 | **Passed** | never both. Both outcomes were seen across runs (`booked / LEAVE_HAS_BOOKINGS` and `SLOT_UNAVAILABLE / leave`); no live appointment overlaps a leave |
| Payment capture vs cancellation (6 rounds) | 04-9 | **Passed** | exactly 1 payment row per appointment; when the visit ends cancelled the captured payment is present in the refund queue. One run produced `cancelled/captured`, others `confirmed/captured`: the money is never lost from view |
| Duplicate payment capture | 04-7 | **Passed** | 12 parallel captures with one payment id and one event id: 1 payment, 1 `webhook_events` row, appointment confirmed, invoice settled, 1 capture audit row |
| Wrong amount / currency / malformed ids / unknown order | 04-8 | **Passed** | all refused; appointment stays `held`; no payment rows |
| Duplicate refund claims | 04-10 | **Passed** | 12 parallel `hms_refund_claim`: exactly 1 succeeds; 1 refund row, amount equals the payment |
| Refund forgery | 04-11 | **Passed** | a super-admin cannot call `hms_apply_refund`; a wrong amount from the service path returns `REFUND_MISMATCH` and leaves the payment `captured` |
| Concurrent clinical draft saves | 04-12 | **Passed** | 12 parallel saves: no failure, versions exactly 1..12, one encounter |
| Concurrent patient registration | 04-13 | **Passed** | 50 parallel: 50 distinct `PT-` numbers in the expected format |
| Concurrent check-in tokens | 04-14 | **Passed** | 8 parallel check-ins: 8 distinct tokens |
| Unauthorized access using guessed identifiers | 03 | **Passed** | non-owner reference lookups (40 sequential guesses) and invoice/quote IDOR attempts refused |
| Cancellation arithmetic and ledger | 05-6 | **Passed** | four policy cases incl. fee larger than paid and zero free window: deduction and refund exact in paise and sum to paid; tampered quote gets `QUOTE_CHANGED`; 5 parallel confirmations give exactly one cancellation and at most one refund; the `paid = deduction + refund` CHECK rejects a violating row |
| Overlap and double-live-slot constraints at the database level | 05-1 | **Passed** | direct SQL insert of an overlapping slot and of a second live appointment is refused by the exclusion constraint / unique index, independent of the RPCs |
| Server-priced fee, limits, name rule, reschedule | 05-2..5 | **Passed** | `FEE_CHANGED`; 4th active booking `BOOKING_LIMIT`; name mismatch refused; reschedule keeps reference and invoice |

## Defects reproduced by tests written for the same areas

See the defect register. In short, the concurrency core held; the defects live in what the database does **not** enforce (immutability, audit integrity), in lifecycle gaps (no hold sweeper), and in one payment-state quirk (second capture on a paid order, D-8).

## Test-development notes (honest record)

Four times a test failed because of the test, not the application, and was corrected: (1) a SQL alias `t` collided with the helper's row alias, which made the token-uniqueness test see one distinct value; (2) a string-vs-number comparison on the refund amount; (3) the leave-vs-booking race initially let the leave win every time because the booking helper fetched the policy version first (an extra HTTP round trip), so the helper was changed to pass a prefetched version and the race became genuine; (4) fixture cleanup patterns used the wrong phone format. None was a change to make an application result look better.

## Limits

One organisation, one branch, two doctors; races of 3-50 clients over loopback (not a load or soak test); no Razorpay API, SMS or e-mail was contacted (provider identifiers are strings validated by the SQL functions); timing-dependent branches (a hold expiring exactly during a capture) were exercised only via direct state manipulation in suite 07, not as races.
