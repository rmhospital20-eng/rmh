# Maintenance scheduler design (prepared, not activated)

Context: `GET /api/internal/maintenance` (bearer `CRON_SECRET` >= 32 characters, constant-time compare, requires `HMS_DEMO_MODE=false`) runs three independent steps: slot/notification maintenance, payment reconciliation (off unless `HMS_RECONCILIATION_ENABLED`), policy refunds (off unless `HMS_AUTO_POLICY_REFUNDS`). Today **nothing calls it** (no `crons` in either `vercel.json`, no workflow). Phase 0 added no scheduler and no endpoint change.

## Requirements and how each is met

| Requirement | Staging (GitHub Actions) | Production (Vercel Cron) |
|---|---|---|
| ~10-minute cadence | `cron: '*/10 * * * *'` (best effort; GitHub may delay or skip) | `*/10 * * * *` in `vercel.json` **only on a plan that allows it**: per Vercel docs read this session, **Hobby allows once per day and hour-level precision; Pro and Enterprise allow once per minute**. A Hobby project cannot meet 10 minutes |
| Separate credentials per environment | GitHub Environment `staging`, secrets `STAGING_PORTAL_URL`, `STAGING_CRON_SECRET` | `CRON_SECRET` Vercel env var of the production project (Vercel sends it as `Authorization: Bearer ...`, matching the existing handler) |
| Authenticated | bearer header | bearer header |
| Idempotent | the three steps are written to be re-runnable (leases, unique keys); verify in Phase 2 with a double-run test | Vercel states cron delivery is best-effort and duplicates can occur, so idempotency is required, not optional |
| No overlapping runs | workflow `concurrency: hms-staging-maintenance`, `cancel-in-progress: false` | add an application-level lock (below) because Vercel does not serialise invocations |
| Failure recovery | non-200 fails the run; next tick retries; curl `--retry 2` | Vercel does not retry a failed invocation; the next tick is the retry |
| Last-success tracking | GitHub run history only (weak) | **Phase 2 work:** a `maintenance_runs` table (started, finished, outcome counts, duration) written by the endpoint, plus an advisory lock `pg_try_advisory_lock` to prevent overlap |
| Alert if no success in 30 minutes | not available in Actions alone | **Phase 2 work:** external monitor reading the last-success timestamp (or a heartbeat check-in URL); monitoring tool choice and cost need approval |
| No duplicate active schedulers | GitHub variable `HMS_STAGING_SCHEDULER_ENABLED` gate; rule: when Vercel Cron is enabled for an environment the Actions workflow stays off | one source per environment, recorded in the infrastructure checklist |
| Not activated in production in Phase 0 | file is `maintenance-staging.yml.disabled` | nothing added to `vercel.json` |

## Production notes

- Vercel Cron calls the **production deployment** only and always uses UTC. Preview deployments never run crons.
- The existing handler authenticates with `Authorization: Bearer <CRON_SECRET>`, which is how Vercel documents CRON_SECRET, so no handler change is needed to adopt Vercel Cron.
- Vercel marks Cron Jobs as a legacy feature that will migrate to "Schedules"; re-read the docs at activation time.
- Whether the Hobby plan may be used for a commercial hospital system was **not found** in the fair-use page that was read; check Vercel's Terms/pricing before choosing a plan.
- `maxDuration` of the route is 60 s; each step should stay well under it. The hold sweeper (defect D-9) belongs inside this endpoint.

## Activation checklist (owner, after approval)

1. Choose host per environment; confirm plan and cost in writing.
2. Staging: rename the workflow, create the `staging` environment and two secrets, set the enabling variable.
3. Verify two consecutive scheduled runs in staging; run a manual double-trigger to prove idempotency.
4. Only then add the production cron with a Pro-or-higher plan, and record that Actions is not scheduled against production.
