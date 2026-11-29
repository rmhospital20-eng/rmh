# Phase 0 / Deliverable 11: Revised roadmap and priority addendum

**This is an addendum.** The reports in `docs/audits/2026-11-28-os-hms-comparative/` stay unchanged as historical evidence. Where this document and report 9 disagree, this document applies once approved. Nothing here authorises implementation of Phase 1 or later.

## 1. Decisions recorded from the review (owner)

| Topic | Decision |
|---|---|
| Architecture | Retain Next.js/React/TypeScript, pnpm/Turborepo, separate website and portal, Supabase Postgres/Auth/Storage, database-level logic and authorisation, Razorpay, branding, PWA, EN/HI. No microservices, Redis, brokers, duplicate stores, frameworks or rewrite. No adoption of CARE, OpenMRS, Bahmni, Medplum, OpenEMR |
| Doctor chart sharing | Controlled shared longitudinal record: an actively authorised treating doctor can search by MRN and review previous **signed** consultations, diagnoses, allergies, prescriptions and released documents. Unsigned drafts stay private to the author. Requires a valid care relationship; **no lifetime access after one visit** (define assignment expiry, continuing-care access, revocation); no cross-branch/organisation exposure; audited reads; doctors cannot edit another doctor's signed records; no implicit clinical access for reception, billing or super-admin; **no break-glass** without a separately approved policy. Detailed access matrix must be approved before Phase 1 (draft in report 13) |
| Walk-ins | **Mandatory for the first operational pilot.** One unified OPD queue for online and walk-in patients: atomic token, check-in, waiting, called, in consultation, completed, skipped, requeued, no-show, staff-authorised clinical priority, doctor-specific queues, audited transitions. **No fake appointment slots.** Existing online booking concurrency protections preserved |
| References and finance | Keep `PT-`/`BK-` short references; internal UUIDs unchanged. Prepare configurable financial-year numbering for invoice (`INV-2627-000125`), receipt (`RCP-...`), credit note (`CN-...`). **GST status unconfirmed: do not assume registration or hardcode tax rates; accountant approval before finalising formats** |
| Document uploads | Clinician uploads stay **disabled** until a secure private malware scanner exists and is tested. No public scanning services. Prepare scanner interface, operating requirements and integration plan. Keep fail-closed validation |
| Scheduler | Staging: GitHub Actions (prepared, inactive). Production: Vercel Cron if plan eligibility, limits, cost and reliability are confirmed. 10-minute target, separate credentials, authenticated, idempotent, overlap protection, failure recovery, last-success tracking, alert at 30 minutes without success, no duplicate schedulers. **No production activation in Phase 0** (design in `SCHEDULER-DESIGN.md`) |
| Licensing | Private proprietary RM Hospital software (ownership to be confirmed). All reference-derived work independently implemented from requirements; no GPL/AGPL/MPL/unlicensed code, SQL, tests, designs, assets or text. Permissive code only after approval, security review and licence check. Notices and inventory generated (report 9) |

## 2. Revised phase structure (replaces report 9 sequencing)

| Phase | Name | Content | Exit condition |
|---|---|---|---|
| **0** | Verification foundation | Real-database tests, concurrency, authorization matrix, scanning/CI preparation, baseline, licences. **Done locally** (this folder). Remaining: hosted-staging read-only verification and backup verification (**Blocked** pending access) | Reviewed evidence; defect register accepted |
| **1** | Security and clinical integrity | Staff MFA onboarding with independent identity verification, session/access revocation, chart-sharing policy, encounter finalisation, prescription **void and supersede (distinct)** with originals retained, audit security, **allergy visibility**, **clinical version-conflict protection**, immutability, least privilege (D-1), fix stale `verify_live.sql` (V-1) | Defects D-1..D-5, D-11 closed with tests; allergy and version conflict in place **before any prescription is issued to a real patient** |
| **2** | OPD operational readiness | Patient registration, **identity verification and duplicate detection**, **walk-ins and unified queue**, scheduling, **hold-expiry sweeper, maintenance scheduler, monitoring and alerting**, monitoring of last success | D-6, D-7, D-9, D-10 closed; simulated OPD day on staging with synthetic data |
| **3** | Payments, privacy, documents | Razorpay reconciliation and webhook coverage, **offline reversal**, refunds, financial-year invoice/receipt/credit-note numbering, consent and **privacy notice and retention before any real personal data is collected**, private document security with scanner, operational reporting | D-8, D-12 closed; accountant sign-off on a reconciliation drill; counsel-approved notices |
| **4** | Production readiness | Accessibility, English/Hindi review, mobile PWA, independent security review, backup **restoration**, staff training, simulated pilot | Gate B/C checklist |
| **5** | Controlled production launch | Enable approved modules **individually** after clinical, security, privacy and financial gates | per-module sign-off |
| **6** | Future expansion | Pharmacy, laboratory, inventory, IPD, insurance, ABDM/ABHA, FHIR | separate specs |

## 3. Priority changes driven by Phase 0 evidence

| Item | Report 9 | Now | Why |
|---|---|---|---|
| G15 staff MFA onboarding (D-11) | Phase 1, P0 | Phase 1, **first**; includes independently authorised identity verification (first-factor enrolment alone does not fix it) | Reproduced end to end |
| G03 immutability, G04 audit (D-2, D-5) | Phase 1 | Phase 1, unchanged, with extra design constraints (section 4) | Reproduced |
| G01 finalisation + chart sharing | Phase 1 (policy question open) | Phase 1, **blocked on the approved access matrix** | Fixing G01 changes who can read what |
| G23 version conflict, G24 allergy surfacing | Phase 2, P2 | **Phase 1, P0** (required before real prescriptions) | Owner correction 4 |
| G08 identity/duplicates | Phase 2, P1 | **gate before any real patient use** | Owner correction 1; D-6, D-7 |
| G07 walk-in/queue | Phase 2, P1 | **mandatory for the first pilot** | Owner decision |
| G18 privacy notice/consent/retention | Phase 3 | **gate before any real personal data is collected** (a minimal notice-and-consent slice moves ahead of the pilot; the full lifecycle stays Phase 3) | Owner correction 3 |
| G12 reversal and reconciliation | Phase 3, P1 | **gate before any real money** | Owner correction 5 |
| G06 sweeper/scheduler/monitoring | Phase 0/2 | **gate before operational use**; Phase 2 | Owner correction 6; D-9 |
| Independent grant/runtime verification | implicit | **repeat on each release gate and on hosted staging** | Owner correction 7; local proof is not hosted proof |
| V-1 stale `verify_live.sql`, E-1..E-6 | not in report | Phase 1 (V-1), owner actions (E-x) | new in Phase 0 |
| G05 real-database tests | Phase 0 | **done**; keep as regression gate; wire into `ci-ok` after stable runs | |
| G16 super-admin demographics | Phase 1, P1 | Phase 1, P1 (reproduced D-1; policy already stated) | |
| G14 second capture quirk | P2 | Phase 3 with webhook work | reproduced D-8 |

## 4. Design constraints carried into later phases (requirements, not implementation)

**Prescriptions.** *Void* and *supersede* are different: void = the prescription must not be used (reason, actor, time; remains visible); supersede = replaced by a newer version that references it. In both, the **original issued document stays retained and retrievable unaltered**. Patient views show the current valid version and, where relevant, a notice that an earlier version was withdrawn.

**Audit architecture.** Must handle: denials from **direct RPC calls** (not only API routes) with request context; events when the **business transaction rolls back** (the denial/failure record must survive it); **concurrent writers** to a hash chain (serialisation or per-stream chains with a defined merge, tested under load); **independent checkpoints** (periodic chain-head export to a separate location so truncation or rewrite is detectable); **retention** classes with legal review. State plainly what it does *not* protect: a privileged database administrator or compromised owner role can alter or delete rows and rebuild a chain; the design gives detection after the fact, not prevention against such actors, unless the checkpoints are held outside their control. No marketing claim beyond that.

**Staff MFA enrolment.** A first factor must be established through a channel the attacker holding only the password cannot use: an administrator-initiated invitation bound to a verified identity, factor enrolment inside that session, and role attachment only afterwards, plus independently authorised identity verification (for example in person or by a second verified channel) and an audited recovery process. Do not treat "the user enrolled TOTP" as proof of identity.

**Chart sharing.** Policy-driven assignment with an expiry date, continuing-care renewals, explicit revocation, per-branch scope, signed-only visibility of other authors' notes, and read auditing (matrix in report 13).

## 5. Release gates (updated)

- **Before any staff pilot on staging with synthetic data:** Phase 1 closed; hosted staging verified read-only against the local test expectations; scheduler + monitoring (Phase 2) running.
- **Before any real personal data:** identity and duplicate controls; privacy notice, consent, retention; counsel review; backup/restore proven.
- **Before issuing prescriptions to real patients:** allergy visibility, version-conflict protection, void/supersede with retention, finalisation.
- **Before real money:** reversal, reconciliation, webhook coverage, numbering accepted by the accountant, live-key isolation verified.
- **Before public launch:** Phase 4 complete; per-module approval.
