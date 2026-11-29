# Phase 1B / Deliverable 2: ADR: authorization and role policy (updates the Phase 1A chart-sharing ADR)

Status: **Accepted by the owner for local implementation.** The 90-day value is provisional until the clinical lead approves it; the custodian and administrators are not yet designated.

## Context

Phase 1A fixed *who may sign in as staff*. Phase 1B decides *what a signed-in person may reach*: which doctor may read which chart and for how long, which role may do what, and how those decisions are recorded.

## Decisions

| # | Decision | Where enforced |
|---|---|---|
| 1 | **Booking gives scheduling information only.** A confirmed booking creates a *pending* care relationship. | `has_care_assignment` (the single choke point for chart reads) |
| 2 | **Clinical access starts at verified check-in** (reception's status change) for `active_access_hours` (default 48), or by an explicit, justified, time-limited **pre-visit review** approved by the medical-records custodian (1 to 72 hours). | activation trigger; `hms_v5_care_previsit` |
| 3 | **Continuing care: 90 days after a finalised consultation** (`continuing_care_days`, provisional, configurable 1 to 365 only through `hms_v5_care_policy_set`: settings permission, recent authenticator check, bounded, old and new values recorded). Entered through the private transition `care_start_continuing`, which Phase 1C's finalisation will call. Nothing in 1B marks an encounter signed. | migration 024 |
| 4 | **Expired or revoked doctors cannot read, including their own unsigned drafts.** | same gate; tested on draft read and edit |
| 5 | **Viewing never extends access.** Renewal needs the custodian, a reason, a scope and an expiry; a doctor cannot renew their own access. | `hms_v5_care_renew` |
| 6 | **Revocation**: the treating doctor (own relationship), the medical-records custodian, or an administrator (who sees opaque ids and no MRN and gets no chart access). Effective on the next call; final (cannot be undone or renewed). | `hms_v5_care_revoke` |
| 7 | **Cancellation never revokes another valid relationship**; a delayed event never reactivates an explicitly revoked one. | guard trigger; `confirm_care`; activation trigger |
| 8 | **Historical correction after expiry**: narrow, custodian-approved, at most 7 days, reason required. The correction workflow itself is Phase 1C. | `hms_v5_care_renew` scope `correction` |
| 9 | **No break-glass.** Nothing in the design lets anyone bypass the relationship gate. | absence; catalogue sweep test |
| 10 | **Super-admin**: no clinical or patient-list access, no content authoring (D-1). Keeps users, roles, settings, refunds, audit, publishing. | role permissions |
| 11 | **Nurse**: provisioning disabled at the database boundary; the role key and existing accounts remain. | invite, approve, role functions |
| 12 | **Content**: author, medical reviewer, publisher are separate permissions *and* separate people. | `hms_content_transition` |
| 13 | **Medical-records custodian**: new narrow role `records_custodian`, assigned to nobody; only an existing doctor can hold it; a custodian cannot designate another. The owner designates the person. | `hms_v3_roles` |
| 14 | **Patient access log**: every chart read is recorded (`chart.read`, actor, time, patient id; never content). No patient-facing screen yet. | `v3_clinical_access` |
| 15 | **Existing data**: no historical relationship is granted anything; a visit in progress at upgrade time stays readable; no encounter is marked signed. | migration 024 conversion + tests |

## Consequences

* Behaviour change for doctors: a patient they booked but have not checked in is not readable until check-in or a custodian pre-visit grant; after the active window ends (48 hours) they must finalise (1C) or ask the custodian. The 48-hour value is *not* in the original ADR and is a clinical-lead decision (report 14).
* The custodian becomes an operational role. Until designated, pre-visit access, renewal and custodian revocation cannot happen (revocation by the treating doctor and by administrators still can).
* Doctors lose open-ended read access that the old model gave to every confirmed booking: that is the intent, and it is the largest user-visible change in Phase 1B.

## Alternatives rejected

Time-based access from the booking date (grants chart access to unconfirmed visits); letting a doctor extend their own window by reading (silent renewal); a global "doctors may read all patients" flag (what the ADR set out to avoid); a break-glass override (excluded by the owner).
