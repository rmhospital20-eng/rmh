# RM Hospital: open-source HMS comparative architecture audit

Date: 2026-11-28. Audited commit: `9d844a593d60a2cf1823d6f8f78cd51268e679cf` (branch `feature/next-work`, clean tree).
Status: **DRAFT FOR APPROVAL. Nothing in this folder has been implemented.** No application code, migration, configuration or existing document was modified.

## Reports

| # | File | Purpose |
|---|---|---|
| 1 | [01-existing-architecture-audit.md](01-existing-architecture-audit.md) | What RM Hospital actually is today, feature by feature, with status and evidence |
| 2 | [02-open-source-comparative-analysis.md](02-open-source-comparative-analysis.md) | What each of the 14 reference repositories does, reviewed SHAs, claims vs verified source |
| 3 | [03-feature-and-business-logic-gap-analysis.md](03-feature-and-business-logic-gap-analysis.md) | Comparison matrix: gap, impact, risk, solution, licence, complexity, priority, acceptance criteria |
| 4 | [04-database-and-data-integrity-audit.md](04-database-and-data-integrity-audit.md) | Schema, constraints, concurrency, identifiers, immutability, ledger |
| 5 | [05-security-and-privacy-audit.md](05-security-and-privacy-audit.md) | Auth, roles, RLS, payments, documents, audit trail, privacy |
| 6 | [06-production-readiness-assessment.md](06-production-readiness-assessment.md) | Go / no-go gates, test, deploy, monitoring, backup |
| 7 | [07-open-source-license-compliance-report.md](07-open-source-license-compliance-report.md) | Reference repo licences, dependency licences, reuse rules |
| 8 | [08-recommended-target-architecture.md](08-recommended-target-architecture.md) | Modular monolith target, module boundaries, future ABDM/FHIR/pharmacy/lab/IPD seams |
| 9 | [09-prioritized-implementation-roadmap.md](09-prioritized-implementation-roadmap.md) | Phased, approval-gated plan |
| 10 | [10-qa-and-acceptance-test-plan.md](10-qa-and-acceptance-test-plan.md) | Test cases and acceptance criteria, synthetic data only |

## Method and limits (read this first)

- **Read-only.** Source was read, not run. Two repo-defined static suites were executed locally: `pnpm test:security` (11/11 passed) and `pnpm test:contracts` (9/9 passed). `pnpm audit --prod` reported no known vulnerabilities. `pnpm licenses list --prod` was used for dependency licences. `pnpm build`, `typecheck`, `lint` and Playwright were **not** run; no database or provider was contacted.
- **Reference repositories** were cloned blobless and shallow (`--depth 1`) into a session scratchpad outside the project, read with `git show`/`git ls-tree`, and never executed. Reviewed SHAs are in report 2.
- **Evidence labels** used throughout:
  - `code` = confirmed by reading the file cited.
  - `static-test` = confirmed by a passing static test (proves text patterns, not runtime behaviour).
  - `needs validation` = plausible from code but requires a staging run.
  - `claim` = a README or document statement not verified in source.
- **Everything database-side is `code-only`.** No migration has been applied to a live Supabase project by this audit, and the project's own handover documents say the same of earlier work.
- **Reference depth is uneven by design.** I read the files that bear on the ten focus areas (booking concurrency, identifiers, clinical integrity, permissions, lifecycle, queue, finance, documents, audit). I did not review whole repositories. Where I only listed a tree, the report says so.
- **Not legal advice.** Statements about Indian health-data, record-retention and licence obligations are engineering flags for counsel to confirm.

## Headline conclusions

1. RM Hospital's booking, payment and authorization core is **stronger than most of the reference projects** on the points they can be compared on: slot uniqueness is enforced by the database (exclusion constraint + partial unique index + row locks), not by an application cache lock (CARE) or check-then-insert (Marley).
2. The largest real gaps are **clinical record finality** (encounters are never signed, signed prescriptions cannot be corrected, nothing is immutable at the database level), a **non-tamper-evident audit trail**, **walk-in/queue modelling**, **patient identity depth**, and **zero automated tests against a real database**.
3. The cheapest high-value moves are database-level (append-only migrations, triggers, constraints) and fit the current architecture. No new services or dependencies are needed.
4. **Do not reuse source from GPL/AGPL/unlicensed repositories** (OpenEMR, Marley, MedCore, ClinicDesk, zaidswe). Ideas are fine; code is not.

## Decisions requested (nothing proceeds without these)

See the end of [09-prioritized-implementation-roadmap.md](09-prioritized-implementation-roadmap.md) for the approval checklist. In short: approve or amend Phase 0 (tests and guards, no behaviour change) first; each later phase needs its own approval.
