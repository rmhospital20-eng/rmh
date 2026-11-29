# 4. Database and data integrity audit

Scope: `supabase/migrations/202611240001`-`018`, `supabase/setup`, `supabase/tests`. Evidence label for everything here: **code-only** (read, not executed). Line references are `<migration number>:<line>`.

## 4.1 What is done well

| Property | Evidence |
|---|---|
| Deny-by-default exposure: schemas `hms`/`hms_private` revoked from client roles; RLS on every table by catalog loop; table/sequence default privileges revoked | `001:4-7`, `004:49-58` |
| Composite foreign keys carry `organization_id` so a child cannot reference another organisation's parent | `001:36-38,46-47,54-55`, `002:20-21`, `003:7,13,31-32` |
| Money in integer paise with CHECKs; currency pinned to INR | `002:17`, `003:3-5,16-18,26-27` |
| One invoice per appointment, one gateway order per invoice, one refund per payment | `006:11,13`, `010:3` |
| Provider ids unique (`provider_order_id`, `provider_payment_id`, `provider_refund_id`, webhook `(provider,event_id)`) | `003:17,27,35,44` |
| Cancellation ledger arithmetic enforced by CHECK `paid = deduction + refund` and `(refund>0) = (refund_id IS NOT NULL)` | `018:15` |
| Policy snapshot on the appointment at creation | `018:5-11` |
| Short references from sequences with `NO CYCLE`, uniqueness `(org, reference)`, MRN unique `(org, mrn)` | `017:3-4,12-32`, `002:19`, `001:78` |
| Every `SECURITY DEFINER` function sets `search_path=''`; privileged functions revoked from `PUBLIC/anon/authenticated` then granted deliberately | all migrations; spot-checked `007:72-73`, `010:78-80`, `014:71-73`, `018:177-183` |
| Private storage bucket with MIME and size limits | `005:3-5` |

## 4.2 Booking concurrency: walk-through

Online booking path `hms_v4_book_self → hms_book_self → hms_private.create_appointment`:

1. `pg_advisory_xact_lock(hash(user))`: serialises one user's requests (`018:37`, `006:100`).
2. Idempotency: existing row with `(booking_user_id, request_id)` is returned, never duplicated; unique partial index `booking_request_unique` (`006:10`).
3. `SELECT … FROM appointment_slots … FOR UPDATE` (`006:66`; also `018:41` before the policy check, same order).
4. Doctor `FOR SHARE`, schedule/leave/booking-enabled checks, fee from `doctors.fee_paise` and `p_expected_fee` comparison (`FEE_CHANGED`, `006:74-75`).
5. Lazy expiry of stale holds on that slot, then existence check (`006:77-78`).
6. Insert appointment: backstopped by the partial unique index `one_live_appointment_per_slot` (`002:24-25`) and the GiST exclusion on overlapping slots per doctor (`002:9`).

Lock order across functions is slot → appointment → invoice → order/payments in capture (`007:41-45`), cancel (`008:107-109`, `018:87-91`), refund (`010:63-67`, `018:152-153`), reschedule (two slots by id, then appointment/invoice, `012:25-26`). The leave function locks slots by id then the doctor row (`012:55-56`), while booking locks slot then doctor `FOR SHARE`: the same relative order, so no inversion found on reading. **Needs validation by a concurrent test (G05).**

Residual points:

- **Held rows are expired lazily.** `hms_v3_maintenance` only generates slots (`013:43-49`); nothing sweeps expired holds. Correctness is preserved (availability queries test `hold_expires_at>now()`, e.g. `006:48`; refund candidates include `expired`, `010:23`, which will only appear after something expires the row) but counts and reports can show stale `held` rows. G06.
- **Reports** group by `a.status` (`012:67`): stale `held` rows are neither completed nor cancelled.
- **`hms_my_bookings`** filters `booking_user_id` and `source`, but the only index on that column is partial on `request_id IS NOT NULL` (`006:10`); a plain lookup may not use it. Negligible at OPD volume; add a plain index when convenient.

## 4.3 Payment and refund ledger

Strengths: gateway order created from a **claim** (`order_claim`, `006:12`, `007:3-19`), amount and currency compared with the provider both at creation (`razorpay.ts:62`) and at settlement (`razorpay.ts:88-90`), capture serialises with booking, event ids persisted, `reconciliation_required` as an explicit state, refund claim idempotent via unique `(org, payment_id)` and receipt `RF-<uuid>`.

Findings:

| ID | Finding | Severity | Evidence |
|---|---|---|---|
| DB-F1 | A second capture on an already-paid order overwrites the order status with `reconciliation_required`, changing the patient/staff view of a correctly paid visit | Low, **needs validation** | `007:61-65`; reported as G14 |
| DB-F2 | Invoice numbers are `INV-` + 32 hex characters; no per-year sequence, no receipt, no credit note | Medium | `006:83` (G11) |
| DB-F3 | No constraint ties `invoices.total_paise` to the sum of items, or payments to the invoice total; enforced only inside RPCs (acknowledged in `003:48` comment) | Low | add a deferred constraint trigger |
| DB-F4 | `payments.status` has `pending` but nothing writes it; `partially_refunded` only via cancellation ledger. Unused states hide intent | Info | `003:28` |
| DB-F5 | Only one refund per payment (`010:3`), so a second partial adjustment is impossible without a schema change | Info | by design |
| DB-F6 | Offline payments cannot be reversed; no cash session | Medium | `008:71-84` (G12) |
| DB-F7 | Webhook payload stored as a digest only. This is privacy-positive but means disputes rely on provider-side records | Info | `003:42`, `007:48` |

## 4.4 Identifiers

- Patient: `PT-` + zero-padded sequence (≥ 6 digits); booking: `BK-` + 7 base-36 characters; internal keys are UUIDs; legacy `MRN-<uuid>` and `APT-<uuid>` forms are rewritten by `BEFORE INSERT` triggers (`017:12-32`).
- **Enumerable and unchecked:** both are consecutive from global sequences (not per organisation, harmless with one organisation), without a check digit. Lookup by reference is protected by ownership (`v4_owner`, `018:48-50`), so enumeration yields no data, but a transcription error cannot be detected (G09).
- **Identity attributes are thin:** online-created patients have name only; staff-created have optional phone and DOB; no gender at creation; `patient_contacts` allows duplicates and has no index or normalisation (`001:80-85`). One patient per verified phone per organisation (`006:5,104-109`). No guardian/dependent model, no duplicate detection, no merge (G08).
- `patient_owners` is one-to-one both ways (`PRIMARY KEY(org,user_id)`, `UNIQUE(org,patient_id)`, `006:5`), which is safe against cross-linking but blocks families.

## 4.5 Clinical record integrity

| ID | Finding | Severity | Evidence |
|---|---|---|---|
| CLN-1 | Encounter and note sign-off columns exist but are never written; the history view's "signed" conditions can never be true | High | `002:38,50`; `017:115-117` (G01) |
| CLN-2 | No immutability triggers anywhere; append-only is by RPC convention only | High | trigger inventory in report 3 G03 |
| CLN-3 | Signed prescription cannot be voided or corrected; a second Rx is blocked | High | `011:71`; `002:60` (G02) |
| CLN-4 | Notes are versioned by `max(version)+1` without a concurrency check; two tabs produce two versions silently | Medium | `008:134` (G23) |
| CLN-5 | Diagnosis and medicine are free text; coding columns unused | Medium | `011:53,77` (G24) |
| CLN-6 | Vitals validation is generic (`0 < v ≤ 500`, SpO₂ ≤ 100, temperature ≤ 50): pulse 400 or height 2 cm pass | Low | `011:46-48` |
| CLN-7 | Diagnoses and vitals can still be added after a prescription has been issued while the visit is `in_consultation`, so the record can diverge from what was prescribed | Low | `011:38-39,63-64` |

Good practice already present: prescription snapshots of doctor name, registration number, patient name and MRN at issue time (`011:73-74`), so later edits to profiles do not rewrite issued documents; registration number is required (`011:67`); attestation flag required (`011:64`).

## 4.6 Data-model effect on permission boundaries

- **Care assignment is created on confirmation** (`006:51-56`) and **revoked only when a booking is cancelled** with no other active booking (`008:115`, `010:16`, `018:105`). It is **never revoked after a visit completes**, so a doctor keeps assigned-care access to a patient indefinitely after one visit.
- The MRN history view returns every `completed` appointment of that patient at the branch for any doctor with an active assignment (`017:120`), then hides notes/vitals/diagnoses behind the signed conditions that today never hold (`017:115-117`). **Fixing G01 will make colleagues' signed notes visible to every doctor who ever treated the patient.** For a one-to-three doctor hospital this may be intended; it must be a conscious decision (explicit "shared chart" policy or time-limited assignment) before G01 ships. The project's own handover lists cross-doctor longitudinal charts as deferred pending consent/access rules.
- `super_admin` can read demographics (`009:3`).
- `hms_v3_documents` for staff lists every clean document for the patient in the branch, not only those they uploaded (`014:58`); consistent with care assignment but worth knowing.

## 4.7 Audit data

`audit_logs` (`003:66-72`): `id`, org, branch, actor, `action`, `resource_type`, `resource_id`, `request_id`, `result`, `occurred_at`. Observed: no writer sets `request_id` or `result` other than `'success'`; patient self-reads are written with `branch_id NULL` (`011:87`), which the admin audit query (`branch_id = p_branch`, `008:96`) and the RLS policy (`004:67`) never return; no actor display name; no IP/user agent; no append-only enforcement; no hash chain; no retention. See G04, G03.

## 4.8 Other items

- `patient_documents.appointment_id` references `appointments(id)` without the composite organisation key (`014:37`): cannot cross organisations in practice (single org) but breaks the pattern used elsewhere.
- Referential actions: `profiles` uses `ON DELETE RESTRICT`; no `ON DELETE CASCADE` anywhere. Erasure of a patient is therefore a deliberate workflow, not a side effect (good for clinical data; requires a designed DSR process, G18).
- `hospital_settings` holds booking and online-payment switches per branch; `hms_admin_settings` upserts them with audit (`009:44-49`).
- Time handling uses `timestamptz` and the branch timezone for local-date logic (`006:46`, `008:17`); the 24-hour reminder and free-cancel window use `now()` arithmetic, which is correct across DST-free `Asia/Kolkata`.
- `seed.sql` creates only a disabled fictional organisation; `setup/01_provision_hospital.sql` refuses to run while placeholders remain (`01_provision_hospital.sql:17`) and sets booking/payments off.

## 4.9 Recommended migrations (all append-only, backward compatible)

| Proposed file | Content | Gap |
|---|---|---|
| `…0019_clinical_finalization.sql` | finalize function, amend/void columns, immutability triggers | G01-G03 |
| `…0020_audit_chain.sql` | audit context helper, hash chain, denial logging view, retention class | G04 |
| `…0021_maintenance_sweeps.sql` | hold sweeper, slot horizon top-up | G06 |
| `…0022_queue_and_walkin.sql` | `queue_entries`, nullable slot for walk-ins, queue RPCs | G07 |
| `…0023_patient_identity.sql` | DOB/sex requirement, relationships, duplicate warning, contact normalisation | G08 |
| `…0024_invoice_sequences_receipts.sql` | FY sequences, receipts, credit notes, reversals, cash sessions | G11-G12 |
| `…0025_privacy_lifecycle.sql` | inquiry consent version, retention purge, DSR export function | G18 |
| `…0026_document_lifecycle.sql` | release/retract/archive RPCs | G19 |

Each must pass `scripts/check-migrations-append-only.sh`, ship with a matching `verify_*.sql` assertion, and be applied to staging first (`docs/RELEASE-AND-SERVICES.md`).
