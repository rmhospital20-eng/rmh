# Phase 0 / Deliverable 4: RPC and role authorization matrix

**Oracle independence.** Expected results are in `tests/db/spec/expected-access.cjs`, written from stated business policy (CLAUDE.md, `docs/API.md`, role descriptions, the approved least-privilege decisions) and **not** generated from `hms.role_permissions` or the migrations' `GRANT`s. Where the code disagreed with the spec, the disagreement was triaged (below) and the spec was changed only where the spec itself was an unsupported assumption, each change marked `SPEC REVISION 1` in the file. Real behaviour was measured through GoTrue (real JWTs, real AAL2 via TOTP) and PostgREST.

Principals: anon, patient A (owner), patient B, receptionist, billing, doctor A (assigned), doctor B (unrelated), nurse, content manager, super-admin, deactivated receptionist, other-branch receptionist, other-organisation receptionist, authenticated user with no membership; staff are AAL2 unless stated. The service role is covered by the grant tests and the service-only call tests.

## Layer 1: EXECUTE grants (76 functions, `anon` / `authenticated` / `service_role`)

| Class | Count | Functions |
|---|---|---|
| public (anon + authenticated) | 4 | `hms_catalog`, `hms_available_slots`, `hms_public_content`, `hms_v4_policy` |
| authenticated only | 55 | all staff, patient, doctor and admin RPCs (authorization then enforced inside the function) |
| service-only | 15 | `hms_claim_order`, `hms_attach_order`, `hms_lookup_order`, `hms_capture_payment`, `hms_apply_refund`, `hms_v3_link_invite`, `hms_v3_document_add`, `hms_v3_inquiry_submit`, `hms_v3_maintenance`, `hms_v3_claim_notifications`, `hms_v3_finish_notification`, `hms_v3_reconciliation_candidates`, `hms_v4_paper_add`, `hms_v4_claim_requested_refund`, `hms_v4_requested_refunds` |
| retired (nobody client-side) | 2 | `hms_book_self`, `hms_cancel_self` |

**Result: Passed.** Every function's actual grants equal its class. A super-admin session also cannot call a service-only function (`hms_apply_refund` returned a permission error).

## Layer 2: runtime probes (suite 03)

Legend: A = allowed (may still return a business error), D = refused. Only non-default cells are listed; every principal not listed in "Allowed" must be D.

| RPC | Allowed (spec) | Actual |
|---|---|---|
| hms_staff_context (null = no access) | rec, bill, docA, docB, nurse, cms, admin | matches |
| hms_staff_appointments | rec, bill, docA, docB, admin (nurse unspecified) | matches |
| **hms_staff_patients** | rec, docA, docB (nurse unspecified) | **admin also allowed: DEFECT (D-1)** |
| hms_staff_slots | rec | matches |
| hms_staff_generate / audit / team (x2) / refund_candidates / admin_config / notification_status | admin | matches |
| hms_content_list | cms, admin, docA, docB | matches |
| hms_v3_reports | bill, admin | matches |
| hms_v3_queue | rec, docA, docB, admin (nurse unspecified) | matches |
| hms_v3_leaves | docA, docB, admin (nurse unspecified, SPEC REVISION 1) | matches |
| hms_v3_inquiries | rec, admin | matches |
| hms_v4_rx_register | rec | matches |
| hms_v4_patient_timeline (null = no access) | docA only (SPEC REVISION 1: NULL means refused) | matches (docB gets NULL) |
| hms_v3_care, hms_clinical_draft, hms_v3_document_scope | docA only | matches |
| hms_v3_invoice | patient A, bill, admin | matches |
| hms_v4_cancel_quote | patient A | matches |
| hms_v3_move_slots | patient A, rec | matches |
| hms_my_bookings, hms_v3_patient_records | any signed-in user (own data only); anon refused | matches |
| hms_v3_preferences | patients only | matches |
| hms_v4_find_booking (null = no access) | patient A (owner) | matches |
| hms_v3_patient_edit | rec | matches |
| hms_content_save | cms (admin unspecified: SPEC REVISION 1, owner decision) | matches |
| hms_admin_settings, hms_v3_roles, hms_v4_policy_set | admin | matches |

Result: **39 of 40 matrix tests passed** in the first run; after triage (three documented spec revisions: nurse on leaves, NULL-as-refusal on the timeline, admin content authoring left to the owner) the suite passes 40/40, with one probe cell (`hms_staff_patients` x admin) moved to the defect suite (`07`, D-1) so that suite 03 stays a stable regression baseline and the failure stays visible and red where it belongs.

### Triage of the first run's four mismatches

| Mismatch | Verdict |
|---|---|
| admin lists patients | **Real divergence** from the approved policy (no implicit patient/clinical access for super-admin). Confirmed, kept failing in suite 07 |
| nurse can read doctor leaves | Spec assumption on my part (nurse policy is undefined); marked unspecified, flagged for the owner |
| doctor B on `hms_v4_patient_timeline` "allowed" | Classification error in the spec: the function returns NULL for "no care relationship" (verified: doctor B gets NULL); spec now treats NULL as refusal |
| admin can save content | Not covered by an authoritative policy; owner decision |

## Layer 3: sessions, scoping, revocation

| Test | Result |
|---|---|
| Every staff probe from an **AAL1** (password only) session of every staff role | **Passed**: all refused |
| Billing sees fees but no patient name/id; reception sees names but no fees; doctor B sees none of doctor A's appointments | **Passed** |
| Patient B cannot read A's bookings, records, invoice | **Passed** |
| Guessing: 40 sequential `BK-` references with A's name as identity by a non-owner | **Passed**: nothing resolved. (The references are visibly sequential: informational) |
| Membership set inactive mid-session: next call refused, no re-login | **Passed** |
| Role rows deleted mid-session: next call refused | **Passed** |
| Deactivated, other-branch, other-organisation, no-membership users | **Passed**: refused everywhere |
| Patient OTP via Supabase test OTP: session can list own bookings, gets no staff context | **Passed** |

## Layer 4: Next.js API routes (suite 06, built portal in live mode)

CSRF refusals (no/foreign Origin, 5 state-changing routes x 3 origins); 401 on seven GET and four POST protected routes without a session; 403 for a patient on ten staff GET routes and on `staff/register`; AAL1 reception refused, AAL2 served; patient B refused on A's invoice, quote and move-slots; reception and super-admin refused on the clinical view, assigned doctor served; fee tampering refused (409) and booking succeeds with the right fee; body-size and malformed-JSON limits; webhook signature rules (missing/wrong/byte-changed signature 401; valid signature on unknown order 503, not 200; irrelevant event 200); maintenance endpoint (no, short, wrong, query-string secret 401; correct secret runs); public callback closed by default and origin-checked; document upload fail-closed (bad bytes rejected, no scanner 503, reception refused, nothing stored); responses `no-store` and without SQL detail. **All 13 passed.**

Observation O-1 (Low): `/api/v2` returns HTTP **409** for validation errors such as bad file bytes (`INVALID_REQUEST`), where `/api/v1` and `/api/v3` return 400. Cosmetic API semantics; no security effect.

## Not covered

The nurse role (no policy), cross-branch behaviour beyond refusal (single branch in production), the doctor-sharing policy (not yet approved), `hms_staff_book`/`hms_collect_offline`/`hms_change_status` probes with per-role mutation matrices beyond the lifecycle exercised in suite 04/05, and every hosted-only control.
