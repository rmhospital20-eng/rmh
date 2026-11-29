# 9. Prioritized implementation roadmap

**Nothing here is started.** Each phase needs its own approval. Estimates use the complexity scale in report 3 (S ≈ 1.5 dev-days, M ≈ 5, L ≈ 15, all-in with tests), are rough (±40%), and assume one developer working through the project's own skills and verification gate (`pnpm format:check`, `lint`, `typecheck`, `build`, `test:contracts`, `test:security`, `test`).

Sum of all gaps ≈ 120 dev-days (about 5-6 calendar months for one person, less with two). Phases 0-1 (≈ 6 weeks) are what stand between the current code and a defensible staff-only pilot.

## 9.1 Sequencing logic

1. **Measure before changing.** A real-database test harness comes first, so every later change is proven and the unvalidated suspicions (G14, S-04, `service_role` grants) are settled with evidence rather than guesses.
2. **Integrity before features.** Clinical finality, immutability, audit and MFA hardening protect data that will otherwise be created in an unprotected form (retrofitting immutability onto live clinical data is much harder).
3. **Operations next.** Walk-ins and queue, identity depth.
4. **Money and privacy** polish, then launch hardening.
5. **Expansion modules last.**

## 9.2 Phases

### Phase 0: Prove and guard (≈ 1.5 weeks; no behaviour change)
| Item | Gap | Size |
|---|---|---|
| Local Supabase/Postgres in CI; role matrix test generated from `role_permissions` and `GRANT`s | G05 | M |
| Concurrency tests: parallel same-slot booking, capture vs cancel, double refund claim, reschedule races | G05 | (in M) |
| Dependabot, CodeQL, gitleaks, licence allow-list, `THIRD_PARTY_NOTICES` | G21, G28 | S |
| Scheduler wiring and run-health check (config + docs) | G06 | S |
| Confirm Supabase backup/PITR and storage-backup approach; do one staging restore | G27 | S |
| Settle open questions: `service_role` table privileges, MFA settings, secure password change | S-04, S-10 | (ops) |
**Exit:** CI runs real-DB tests green; `verify_*.sql` outputs saved; list of confirmed vs refuted suspicions published.

### Phase 1: Clinical integrity, audit, auth hardening (≈ 4 weeks)
| Item | Gap | Size |
|---|---|---|
| Decide doctor chart-sharing policy (owner decision) | S-07 | n/a |
| Encounter finalise + amendment | G01 | M |
| Prescription void/replace with reason | G02 | M |
| Append-only triggers, revoke UPDATE/DELETE | G03 | S |
| Audit writer, context, denial log, hash chain, reader with names | G04 | M |
| Staff MFA enrolment at invite, recent-AAL2 for money/role actions, deactivate + sign out | G15 | M |
| Remove `super_admin` demographics unless justified | G16 | S |
**Exit:** report-4 findings CLN-1..3 closed and tested; `verify_audit_chain()` passes; attacker-with-password scenario fails; Gate B items for integrity met.

### Phase 2: OPD operations (≈ 5 weeks)
| Item | Gap | Size |
|---|---|---|
| Walk-in registration, queue entries, call/skip/requeue, priority, reception + doctor queue screens | G07 | L |
| Patient identity: DOB/sex required, relationships, duplicate warning, contact normalisation | G08 | L |
| Luhn MRN, identifier table | G09 | S |
| Same-day rule | G10 | S |
| Central appointment transition table | G25 | S |
| Hold sweeper and slot horizon top-up | G06 | (in S) |
**Exit:** two receptionists + doctor run a simulated OPD day on staging with synthetic patients; no duplicate tokens; Gate B complete.

### Phase 3: Money, privacy, documents, headers (≈ 5 weeks)
| Item | Gap | Size |
|---|---|---|
| FY invoice numbers, receipts, credit notes | G11 | M |
| Offline reversal, cash sessions, settlement import | G12 | L |
| Webhook coverage; fix second-capture quirk | G13, G14 | S+S |
| Privacy lifecycle: consent versions, purge, DSR export, retention table | G18 | M |
| Document release/retract/archive; scanner runbook | G19 | M |
| Nonce CSP, HSTS | G17 | S |
| Logger + alerts | G20 | S |
**Exit:** accountant sign-off on a month-end reconciliation drill; counsel-approved privacy documents; Gate C money and privacy items met.

### Phase 4: Launch hardening (≈ 3 weeks plus pilot)
Patient claim of staff-created records (G22), draft version conflicts (G23), allergy banner and optional coded diagnosis (G24), reviewed Hindi (G26), accessibility audit, independent security review, two-week staff pilot, Gate C.

### Phase 5: Future modules (not scheduled)
ABDM/FHIR outbound adapter, pharmacy, laboratory, IPD, insurance: each begins with its own spec and licence/regulatory check (report 8.5).

## 9.3 Working method per slice

Follow `CLAUDE.md`: `spec-driven-development` → `planning-and-task-breakdown` → `incremental-implementation` with `test-driven-development`; DB changes via `supabase` and `supabase-postgres-best-practices`; `hms-role-security-review` before each merge touching auth, payments, clinical data or documents; release lanes per `docs/RELEASE-AND-SERVICES.md` (migrations first on staging, never edited after merge, website never receives server secrets). One branch and one PR per slice; no push, deploy or destructive git without explicit approval.

## 9.4 Risks to the plan

| Risk | Mitigation |
|---|---|
| Real-DB harness reveals bugs in migrations 001-018 | Fix forward with new migrations only; the append-only rule means history is never rewritten |
| Chart-sharing decision stalls G01 | Ship finalisation with *own-visits-only* visibility first; widen later by policy flag |
| Walk-in design changes `appointments` invariants | Prove with tests first; keep slot-based bookings untouched; introduce `queue_entries` additively |
| Over-scope into ERP | Phase 5 requires a separate approval; the target architecture forbids it |
| Single developer / reviewer | Use CI gates and the `ci-ok` check; keep slices small |

## 9.5 Approval checklist (please answer before any implementation)

1. Approve **Phase 0** as written? (no behaviour change, config + tests + CI only)
2. Approve the principle that **all reference-derived work is clean-room** and no GPL/AGPL/MPL/unlicensed code is copied (report 7)?
3. Doctor chart sharing: should any doctor with an assignment see colleagues' signed notes, only the treating doctor, or only with an explicit per-patient share? (blocks G01 scope)
4. Is **walk-in support** required for the first pilot? (blocks G07 timing)
5. Is the hospital GST-registered, and what invoice number format does the accountant require? (blocks G11)
6. Is a private malware scanner available, or should clinician document upload stay disabled at launch? (S-08)
7. Preferred scheduler: Vercel Cron on a plan that supports 10-minute intervals, or GitHub Actions `schedule`? (G06)
8. Repository licence intention: proprietary or open? (G28)
9. Which Phase 1-4 items should be reordered or dropped?
