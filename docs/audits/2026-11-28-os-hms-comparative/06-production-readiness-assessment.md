# 6. Production readiness assessment

**Verdict: not ready for real patients, real payments or issued clinical documents.** This agrees with the project's own handover (`docs/CURRENT-HANDOVER.md`, `docs/OPD-EXPANSION-HANDOVER.md`). The design is sound enough that the remaining work is mostly *proving* and *closing named gaps*, not re-architecture.

Assumed scale: one organisation, one branch, one to three doctors, one to three staff, a few hundred bookings a day at most. Nothing here needs more than the current Vercel + Supabase footprint.

Rating: **Green** = adequate for a pilot; **Amber** = usable with a named fix; **Red** = blocks real use.

## 6.1 Scorecard

| Area | Rating | Evidence and reason |
|---|---|---|
| Booking correctness (design) | Green | DB-enforced slot uniqueness, ordered locks, idempotency (report 4.2). Unproven by test (see Testing) |
| Payment correctness (design) | Green/Amber | Provider-matched amounts, signed webhook, claim-before-order. Narrow webhook set, one low-severity state quirk (G13, G14). Sandbox end-to-end never run |
| Clinical record integrity | **Red** | Encounter never signed, no Rx amend/void, no immutability (G01-G03) |
| Audit | **Red** | Not tamper-evident; denials unlogged (G04) |
| Authorization (design) | Green/Amber | Strong SQL checks; first-login MFA window and no step-up (G15) |
| Privacy / legal | **Red** | No retention, DSR, breach process, consent persistence for callbacks (G18); counsel review pending (project calls it a release blocker) |
| Testing | **Red** | 20 static tests (11 security, 9 contracts) + demo-only Playwright; zero tests on a live database; no concurrency, RLS, role-matrix or payment-sandbox tests (G05) |
| CI/CD | Green/Amber | `ci-ok` gate, append-only migration guard, approval-gated promotion. No SAST, secret scan, dependency review (G21). `pnpm audit --prod`: none known |
| Observability | **Red** | No logging, metrics, tracing, alerting (G20) |
| Scheduled jobs | **Red** | Maintenance endpoint exists, not scheduled anywhere in the repo (G06) |
| Backup and recovery | **Red (unproven)** | No evidence of PITR/backup configuration or a restore drill; storage-object backup unaddressed (G27) |
| Operations runbooks | Amber | Release lanes are documented well (`docs/RELEASE-AND-SERVICES.md`); no incident, downtime, key-rotation or on-call runbook |
| Performance | Green | Small volume; list endpoints have `LIMIT`s (50-200); a few non-indexed lookups are negligible at this scale (report 4.2) |
| Accessibility | Amber | WCAG-oriented components, focus handling and skip link exist; **no formal audit** (`docs/ARCHITECTURE.md` says so) |
| Localization | Amber | Curated Hindi for common UI; dynamic content English; no hreflang (G26) |
| PWA | Green | Portal-only, network-only, no cached PHI (asserted by tests) |
| SEO / public site | Green | Canonicals, JSON-LD, env-gated indexing, sitemap. Real hospital content and verified doctor data still to be supplied |
| Dependency hygiene | Green | 7 third-party runtime deps; Next 16.4.6 / React 19.3.1 current in lockfile |
| Licence hygiene | Amber | Own repo unlicensed; one LGPL native binary and one CC-BY data package in the dependency tree (report 7) |

## 6.2 Gates (all must pass before the named stage)

### Gate A: staging with synthetic data
- [ ] Apply migrations 001-018 to a **new** Supabase project; run the four `verify_*.sql` scripts; save outputs.
- [ ] Complete `docs/QA-ACCEPTANCE-MATRIX.md` AUTH, BOOK, PAY, OPS cases with evidence.
- [ ] Razorpay **test mode** order → capture → webhook → refund, with auto-capture confirmed.
- [ ] Configure Supabase MFA, CAPTCHA, SMS provider and rate limits; screenshot settings.
- [ ] Scheduler running and visible in logs.

### Gate B: pilot with staff only (no public booking, no live money)
- [ ] G01, G02, G03, G04 delivered and tested on the real database (G05 suite green in CI).
- [ ] G06 scheduler, G20 alerts, G27 restore drill performed once.
- [ ] G15 MFA hardening, G16 least privilege.
- [ ] Chart-sharing policy decided (S-07).
- [ ] Walk-in path (G07) *or* an explicit decision that reception uses a defined slot workaround.

### Gate C: public launch with live payments
- [ ] Gate B complete and a two-week staff pilot with no unresolved Sev-1/2.
- [ ] Privacy notice, refund/cancellation policy and terms approved by counsel; retention table agreed (G18).
- [ ] Razorpay live keys introduced only via `HMS_RAZORPAY_MODE=live` + `HMS_ENABLE_REAL_PAYMENTS=true` after sign-off; first live transaction reconciled against dashboard.
- [ ] Invoice numbering and receipts (G11) accepted by the hospital's accountant.
- [ ] Downtime procedure printed at reception; staff trained.
- [ ] Penetration or independent security review of the patient and payment surface.

## 6.3 Deployment and monitoring requirements

| Item | Requirement |
|---|---|
| Environments | Staging and production Supabase projects already planned (`docs/RELEASE-AND-SERVICES.md`). Production plan must include backups/PITR; **check the current plan's features and cron limits before relying on them** |
| Scheduler | Call `/api/internal/maintenance` every 10 minutes with the bearer secret; alert if no success in 30 minutes |
| Alerts (symptom-based) | webhook non-2xx; maintenance failure; any payment `reconciliation_required`; notification `dead_letter`; scanner unreachable; error rate; auth failures spike |
| Logs | JSON, request id, route, status, duration, error code; no bodies, no names, no phones, no notes; retention agreed |
| Secrets | Rotation procedure for service-role key, Razorpay secrets, `CRON_SECRET`, scanner token; separate staging/prod values; website project holds none |
| Backups | daily + PITR for DB; separate plan for Storage objects; quarterly restore into scratch project; record RPO/RTO |
| Change control | Existing: PR → staging → manual promotion; add DB migration application as a checked step (already a promote input) |

## 6.4 Residual risks accepted only with explicit sign-off

1. Online-only identity is name + verified phone (G08) until the identity work lands.
2. Hindi coverage is partial.
3. Reception cannot reverse a wrong offline payment (G12) until reversal exists; mitigate by double-confirm in UI and daily manual cash count.
4. Clinician document upload is disabled until a scanner exists (S-08).
