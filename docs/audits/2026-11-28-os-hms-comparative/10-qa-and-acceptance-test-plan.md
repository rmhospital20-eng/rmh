# 10. QA and acceptance test plan

Extends `docs/QA-ACCEPTANCE-MATRIX.md` (kept as the base; IDs below with the same prefixes continue it). **Synthetic data only. Staging only. Razorpay test mode only. Never against production, never with real patient data, never with live keys.**

## 10.1 Test layers

| Layer | Tooling (proposed) | Runs | Covers |
|---|---|---|---|
| L1 Static | existing `node:test` suites, `format:check`, `lint`, `typecheck` | every PR | patterns, types |
| L2 SQL assertions | `supabase/tests/verify_*.sql` extended; pgTAP via Supabase CLI `supabase test db` | every PR touching `supabase/` | grants, RLS flags, constraints, immutability, audit chain |
| L3 DB integration + concurrency | Node `node:test` with several `pg` connections against local Supabase/Postgres | every PR touching `supabase/` or API | role matrix, races, RPC behaviour with synthetic JWT claims |
| L4 API contract | Node tests against route handlers with a test Supabase | nightly + PR | status codes, error mapping, CSRF, payload limits |
| L5 E2E live-mode | Playwright against **staging** with `HMS_DEMO_MODE=false` | pre-promotion | booking, payment (test mode), staff flows, EN/HI, viewports |
| L6 Manual exploratory | `hms-staging-qa` skill, real devices | per release | PWA install, a11y, print, low network |

## 10.2 Synthetic data

- Organisation `qa-hospital`, branch `MAIN`, three doctors (D1 with Rx registration number, D2, D3 without registration), roles: receptionist R1, R2, billing B1, super_admin A1, content_manager C1, nurse N1.
- Patients P1-P6 with DOB, including a child with guardian (after G08) and a duplicate-candidate pair (same phone + DOB, slightly different name).
- Patient phone logins use Supabase test phone numbers/OTP, not real numbers.
- Razorpay: test keys, test cards/UPI; webhook to a staging URL.
- All names clearly fictional ("QA Patient 01"); no real Aadhaar/ABHA/phone/email.
- Reset script drops and recreates the staging project data between runs.

## 10.3 Test cases

Legend: **Gap** = report 3 id; **Pri** = P0/P1/P2; layer in brackets.

### A. Authentication and authorization (continues AUTH-xx)
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| AUTH-09 [L3] | Generated matrix: for every `public.hms_*` function and each principal (anon, patient, each role, AAL1 vs AAL2, deactivated) call with valid args | Result equals allow-list generated from `role_permissions` + grants; any difference fails CI | G05 | P0 |
| AUTH-10 [L3] | Direct call of every service-only RPC as `authenticated` and `anon` | permission denied | G05 | P0 |
| AUTH-11 [L5] | Staff password-only login on an account with roles but no verified TOTP | cannot reach any `staff/*` RPC | G15 | P0 |
| AUTH-12 [L5] | Invite flow: factor must be verified before roles attach | roles appear only after verification | G15 | P0 |
| AUTH-13 [L5] | Refund approval and role change after > N minutes since last TOTP | re-prompt for TOTP | G15 | P0 |
| AUTH-14 [L3] | Deactivate membership mid-session | next RPC fails; admin sign-out-everywhere invalidates tokens | G15 | P0 |
| AUTH-15 [L3] | `super_admin` calls patient list/search | denied (or aggregate-only) | G16 | P1 |
| AUTH-16 [L3] | Doctor D2 reads patient with only D1 assignment via timeline, care, documents, Rx | matches approved chart-sharing policy exactly | S-07 | P0 |
| AUTH-17 [L4] | Missing/foreign `Origin` on every POST except webhook | 403 `FORBIDDEN`/`CSRF` | - | P0 |
| AUTH-18 [L4] | `GET /auth/confirm` link prefetched twice | second use fails safely; user can request a new link (or POST confirm) | S-12 | P2 |

### B. Booking, scheduling, queue (continues BOOK-xx)
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| BOOK-11 [L3] | 50 parallel `hms_v4_book_self` for one slot, different users | exactly one succeeds; 49 `SLOT_UNAVAILABLE`; one invoice | G05 | P0 |
| BOOK-12 [L3] | Same user, same `request_id`, 10 parallel | one appointment, identical result for all | G05 | P0 |
| BOOK-13 [L3] | Parallel online booking vs reception booking vs reschedule onto the same slot | one winner; no deadlock error escapes | G05 | P0 |
| BOOK-14 [L3] | Hold expires, no other traffic, scheduler runs | status `expired` within 15 minutes; slot bookable | G06 | P0 |
| BOOK-15 [L3] | Calendar horizon with scheduler on for 3 days | slots exist ≥ 14 days ahead | G06 | P0 |
| BOOK-16 [L5] | Walk-in registered by R1 and R2 simultaneously | distinct tokens, one ordered list | G07 | P1 |
| BOOK-17 [L5] | Queue: call next, skip, requeue, urgent with comment | statuses and audit rows correct; D1 cannot call D2's patients | G07 | P1 |
| BOOK-18 [L5] | Same-day second booking with same doctor | rejected, reception override audited | G10 | P2 |
| BOOK-19 [L3] | Transition table: every (from,to) pair | allowed set equals table; others rejected | G25 | P2 |
| BOOK-20 [L5] | Reception booking for linked patient, then patient claims record | claim limited, wrong DOB blocked | G22 | P2 |
| BOOK-21 [L3] | Leave added over booked slot | `LEAVE_HAS_BOOKINGS`; after manual move, leave accepted, slots hidden | - | P1 |
| BOOK-22 [L3] | Timezone: slots at 23:30 and 00:30 IST, date filter | correct local date for listing and reports | - | P1 |

### C. Patients and identifiers
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| PAT-01 [L3] | 100 parallel patient registrations | 100 distinct MRNs, none skipped silently except sequence gaps | - | P1 |
| PAT-02 [L3] | MRN with wrong check digit | `valid_mrn()` false; lookup refuses | G09 | P2 |
| PAT-03 [L5] | Register same phone + DOB twice | warning; second needs override reason; audited | G08 | P1 |
| PAT-04 [L5] | Parent books for child | separate patient, relationship stored, child's data not visible under parent's own history | G08 | P1 |
| PAT-05 [L3] | Reference lookup by non-owner with correct MRN/name | generic not-found; rate-limited | - | P0 |

### D. Clinical integrity
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| CLN-01 [L3] | Finalise encounter; then add note/vital/dx | rejected `SIGNED_RECORD` | G01 | P0 |
| CLN-02 [L3] | Finalise twice / concurrently | one result, idempotent | G01 | P0 |
| CLN-03 [L3] | Amend after finalise | new note version with reason; original unchanged and visible in history | G01 | P0 |
| CLN-04 [L2] | `UPDATE`/`DELETE` as owner and `service_role` on notes, Rx, items, diagnoses, vitals, status history, audit, payments, refunds | all fail | G03 | P0 |
| CLN-05 [L3] | Void Rx without reason | rejected; with reason: patient hides it, history shows chain | G02 | P0 |
| CLN-06 [L3] | Replace voided Rx | version N+1 issued, N is `superseded` or `void` | G02 | P0 |
| CLN-07 [L3] | Doctor without registration number issues Rx | `REGISTRATION_REQUIRED` | - | P0 |
| CLN-08 [L3] | Two tabs save note from same base version | second gets `VERSION_CONFLICT`, nothing lost | G23 | P2 |
| CLN-09 [L5] | Prescribing screen shows allergies | banner always visible | G24 | P2 |
| CLN-10 [L3] | Reception reads clinical text or edits Rx | denied; handover/archive only | - | P0 |

### E. Payments and finance (continues PAY-xx)
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| PAY-13 [L3] | Parallel capture (verify + webhook + recover) same payment | one payment row, one confirmation, one notification job | G05 | P0 |
| PAY-14 [L3] | Capture and cancel simultaneously | outcomes consistent: either confirmed (cancel then needs refund path) or cancelled (capture → reconciliation); never a confirmed+cancelled mix | G05 | P0 |
| PAY-15 [L3] | Two different payments on one order | first stays `paid`; second flagged; patient still sees paid | G14 | P2 |
| PAY-16 [L4] | Webhook: bad signature, replay, unknown event, `refund.processed` twice | bad rejected; replay idempotent; unknown stored; refund applied once | G13 | P1 |
| PAY-17 [L3] | Refund claim twice, provider timeout, check by receipt | one refund; no blind resend | - | P0 |
| PAY-18 [L5] | Cancellation quote boundaries (free window edge, fee = paid, fee > paid, unpaid) | integer paise exact, matches ledger CHECK | - | P0 |
| PAY-19 [L3] | Invoice numbers across 200 parallel issues and FY boundary | gap-free per FY under normal operation, unique always | G11 | P1 |
| PAY-20 [L5] | Reverse a mistaken cash entry; close cash session | original kept; reversal approved; variance reported | G12 | P1 |
| PAY-21 [L5] | Month-end reconciliation: DB vs Razorpay settlement report | all matched or listed as exceptions | G12 | P1 |
| PAY-22 [L4] | Key mode mismatch (test key in live mode and reverse) | `CONFIGURATION_REQUIRED`, no provider call | - | P0 |

### F. Documents
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| DOC-01 [L4] | Wrong magic bytes, oversize, scanner down, scanner `clean:false` | rejected, nothing stored | - | P0 |
| DOC-02 [L5] | Upload, release, patient downloads, retract | after retract: list empty, download `FORBIDDEN` | G19 | P1 |
| DOC-03 [L4] | Signed URL after 60 s; direct bucket URL anonymously | expired / denied | - | P0 |
| DOC-04 [L3] | Doctor D2 requests D1-only patient's document | denied unless policy allows | S-07 | P0 |

### G. Audit and privacy
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| AUD-01 [L3] | Forbidden RPC call | one `denied` row with request id, role, branch | G04 | P0 |
| AUD-02 [L2] | Tamper with an audit row, run chain verification | break reported at the tampered row | G04 | P0 |
| AUD-03 [L5] | Admin audit view | actor names visible; patient self-reads present | G04 | P1 |
| PRV-01 [L4] | Callback submission without consent / with consent | stored notice version only when consented | G18 | P1 |
| PRV-02 [L3] | Purge job on inquiries older than policy | only expired rows removed | G18 | P1 |
| PRV-03 [L3] | DSR export for P1 | contains only P1 data; flags statutory-retention items | G18 | P1 |
| PRV-04 [L5] | Logs and error tracker review after a full flow | no names, phones, notes, tokens | G20 | P1 |

### H. Operations and resilience (continues SEC-xx/OPS-xx)
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| OPS-04 [L5] | Scheduler stops for 1 hour | alert fires within 30 minutes | G06/G20 | P0 |
| OPS-05 [L5] | Webhook endpoint returns 500 | alert; provider retries succeed after fix; no double processing | G20 | P1 |
| OPS-06 [L6] | Restore latest staging backup into a scratch project | `verify_*.sql` pass; a stored document downloads | G27 | P0 |
| OPS-07 [L5] | Headers on all portal routes | CSP with nonces, no violations; Razorpay opens; HSTS present | G17 | P1 |
| OPS-08 [L6] | Simulated outage: paper-OPD fallback drill, then re-entry | procedure works; no duplicate tokens on return | - | P1 |
| OPS-09 [CI] | Planted fake secret; disallowed licence package | CI fails | G21 | P1 |

### I. Localization, accessibility, PWA, SEO (continues WEB-xx)
| ID | Scenario | Expected | Gap | Pri |
|---|---|---|---|---|
| I18N-01 [L5] | EN/HI toggle across booking, manage-booking, cancellation, queue screens at 320/390/768/1440 | no overflow; reviewed strings; clinical text untranslated | G26 | P2 |
| I18N-02 [L6] | Native-speaker review of every patient-facing Hindi string | signed-off list | G26 | P2 |
| A11Y-01 [L6] | Keyboard-only and screen-reader pass of booking, payment dialog, cancellation | all actions reachable; focus trapped and restored in dialogs | - | P1 |
| PWA-01 [L6] | Install on Android Chrome and iOS Safari; offline | generic offline page; no cached PHI | - | P1 |
| SEO-01 [L5] | Live website with real content | `robots` allows only when `HMS_ALLOW_INDEXING`; sitemap lists only published items; JSON-LD validates with real data | - | P1 |

## 10.4 Acceptance by stage

- **Gate A:** L1, L2 green; AUTH-09/10/17, BOOK-11..13, PAY-13/14/17/22, DOC-01/03 green on staging; legacy matrix cases (`QA-ACCEPTANCE-MATRIX.md`) recorded with evidence.
- **Gate B:** Gate A + CLN-01..07/10, AUD-01/02, AUTH-11..16, BOOK-14/15, OPS-04/06; Phase 2 cases if walk-in is in pilot scope.
- **Gate C:** Gate B + PAY-16..21, DOC-02, PRV-01..04, OPS-05/07/08/09, A11Y-01, PWA-01, SEO-01, two-week staff pilot, independent security review.

## 10.5 Evidence and reporting

Each run stores: commit SHA, staging migration list, CI run id, and per-case result with log or screenshot (redacted, synthetic). Failures are classified Sev-1 (data exposure, money wrong, clinical data lost), Sev-2 (workflow blocked), Sev-3 (cosmetic). Sev-1/2 block promotion. The `hms-staging-qa` skill produces the exploratory report in the same structure; it remains report-only.
