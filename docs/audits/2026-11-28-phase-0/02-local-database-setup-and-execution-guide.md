# Phase 0 / Deliverable 2: Local database setup and execution guide

Goal: a **disposable, loopback-only** copy of the real Supabase stack (Postgres + GoTrue + PostgREST + Storage + Kong) with all 18 migrations applied, plus the test suites in `tests/db/`. A plain Postgres with mocked auth is not used and would not be equivalent.

## What was added

| Path | Purpose |
|---|---|
| `supabase/config.toml` | Local-only stack config (project id `hms-phase0-local`, ports 55321-55329, services not needed are off, seed off, TOTP on, fake SMS provider, 12-character minimum password, two test OTP numbers). A comment at the top says never to reuse it for a hosted project |
| `tests/db/lib.cjs` | Stack discovery, **loopback-only guard**, psql wrapper, TOTP (RFC 6238) generator, AAL1/AAL2 sign-in, RPC helper |
| `tests/db/setup.cjs` | Builds synthetic fixtures (2 organisations, 3 branches, 12 staff, 64 patient accounts, 2 doctors, 178 slots, TOTP enrolled) |
| `tests/db/spec/expected-access.cjs` | **Independent** expected-access specification (not derived from `role_permissions`) |
| `tests/db/scenario.cjs` | Shared scenario builders (booking, scenario patients, argument builders) |
| `tests/db/01..07-*.test.cjs` | The suites (below) |
| `tests/db/schema-fingerprint.cjs` | Deterministic schema fingerprint for reproducibility checks |
| `package.json` scripts | `test:db:setup`, `test:db`, `test:db:defects` |

## Prerequisites

Docker (running), Supabase CLI >= 2.98 (tested 2.98.2), `psql` client, Node 22, pnpm 10.11. First start pulls several GB of images. No paid service, account or login is needed.

## Start the stack

```bash
supabase start            # from the repository root; applies supabase/migrations/*
supabase status -o env    # shows local keys (never copy them anywhere)
```

### Windows machine whose `supabase/` folder is linked to a hosted project (this machine)

`supabase/.temp/` (git-ignored) records a link to a **hosted** project and pins service image tags to that project's versions. On this machine that pinned a PostgREST tag that does not exist in the registry, so `supabase start` failed (`evidence/db/01a-...`). Do **not** edit or delete `.temp` (it is the user's link state). Instead run the stack from a clean work directory that contains the same config and a junction to the repository's migrations:

```powershell
$w = "<scratch>\hms-local\supabase"; New-Item -ItemType Directory $w
Copy-Item supabase\config.toml $w\
New-Item -ItemType Junction -Path "$w\migrations" -Target "<repo>\supabase\migrations"
$env:SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN = "local-fake-not-a-secret"
supabase start --workdir "<scratch>\hms-local"
$env:HMS_SUPABASE_WORKDIR = "<scratch>\hms-local"    # so the tests can find the stack
```

Only local commands are used (`start`, `stop`, `status`, `db reset --local`). **Never run `supabase link`, `db push`, `db pull` or `db diff --linked` from this checkout.**

Other safeguards: the stack uses ports 55xxx so it does not collide with other local Supabase projects (another project's stack was already running on 54321-54327 and was left untouched); the test library refuses any API or DB host that is not loopback; `setup.cjs` truncates `hms` tables, so it is only ever run through that guard.

Known local quirks: after `supabase db reset`, Kong can keep the old auth container IP: `docker restart supabase_kong_hms-phase0-local` fixes it. Local stack ports bind on all interfaces ("All services bind to 0.0.0.0", the CLI's own notice) with default passwords: keep the machine behind a firewall or stop the stack when not testing.

## Run

```bash
pnpm --filter @hms/portal build   # required once for the API-route suite (CI builds it too)
pnpm test:db                      # setup + suites 01-06, expected to pass (91 tests)
pnpm test:db:defects              # suite 07: known-defect reproductions, expected to FAIL (13 tests)
node tests/db/schema-fingerprint.cjs   # reproducibility fingerprint
supabase db reset --local         # full rebuild from migrations (disposable stack only)
supabase stop --no-backup         # remove containers and data
```

Suites run in order in one process (`--test-concurrency=1`) because they share one database: `05-integrity` expects audit rows produced by earlier suites.

## Suites

| Suite | Proves | Tests |
|---|---|---|
| `01-catalog` | migrations applied in order; schema/table/sequence/function privileges; RLS; `SECURITY DEFINER` hygiene; grant classes vs independent spec; `PUBLIC` EXECUTE leaks; service_role reach; private bucket | 11 |
| `02-direct-access` | PostgREST and Storage cannot reach `hms` data for anon, patient, staff, or service_role; only 4 public RPCs exposed | 5 |
| `03-authz-matrix` | 33 RPC probes x 14 principals vs independent spec; AAL1 refusal; data scoping; patient isolation; guessed references; membership/role revocation; OTP sign-in | 40 |
| `04-concurrency` | races (below) with database-invariant assertions | 14 |
| `05-integrity` | constraints, fee/policy checks, limits, reschedule, cancellation arithmetic, audit presence | 8 |
| `06-api-routes` | built portal in live mode over HTTP: CSRF, 401/403, IDOR, webhook, maintenance, inquiry, uploads | 13 |
| `07-defect-repro` | desired behaviour for confirmed gaps (fail by design) | 13 |

## Safety properties

Synthetic data only (`@qa.example.test`, 9190000xxxxx numbers); random per-run passwords written to `tests/db/.state/` (git-ignored, prettier-ignored); no Razorpay, SMS, e-mail or scanner call is ever made (provider ids are strings the SQL functions accept, and the API-route suite starts the portal with fake keys and all providers off); the spawned portal has every variable *name* from `apps/portal/.env*` blanked unless the test sets it, so nothing from a developer's file reaches it.

## CI parity

`.github/workflows/db-tests.yml` runs the same commands on `ubuntu-latest` with `supabase/setup-cli` pinned. It does not use `.temp`, so image tags are the CLI defaults (local Postgres here was 17.6.1.106, whereas the hosted link recorded 17.12.0.002: a fidelity gap to close when verifying hosted staging).
