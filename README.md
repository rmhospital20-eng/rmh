# Hospital Management System (OPD-first)

RAJNISH MEMORIAL HOSPITAL (RM Hospital): a Next.js / TypeScript monorepo with a public website and separate HMS portal. Supabase PostgreSQL/Auth/Storage; Razorpay adapters; portal-only PWA. **Local development only until clinical, legal, infrastructure and production approval.**

Latest work: [Phase 3B implementation, local preview and remaining gaps](docs/PHASE-3B.md), [asset sources](docs/PHASE-3B-ASSETS.md). Migrations **001–039** are retained in order. Policies require independent approval/publication; no generated policy is legally approved. For safe synthetic operational development use the isolated Phase 3B commands in that handover. The historical setup/checklists below describe earlier phases.

## Mobile design review (no installation required)

Open `review/HMS_Mobile_Review.html` in a JavaScript-enabled browser and use the View selector. Screenshots in `review/screenshots/` show mobile/desktop renders. The HTML is an offline demo, not a working medical system or installable PWA. See `docs/CURRENT-HANDOVER.md` for details and limitations.

## Run locally

Use Node.js 22 and pnpm 10.11.0. From this folder:

```sh
npm install -g pnpm@10.11.0
pnpm install
pnpm dev
```

Website: `http://localhost:3000`. Portal: `http://localhost:3001/login`. There is no demo mode: the apps always use the configured Supabase project, and without configuration they show nothing and open no workspace. Operational local development uses a local database only; hosted development URLs are refused. The public website stays a normal site. The PWA is limited to portal sign-in (`/login`) and staff workspaces (`/doctor`, `/staff`, `/admin`); patient booking, records and recovery remain normal web pages. See `apps/portal/lib/pwa.ts` and `apps/portal/public/sw.js`. PWA installation requires localhost or HTTPS and a supported browser.

## Database

All SQL is included under `supabase/`. Fresh project: apply migrations 001-018 in filename order. A database already at migration 016: only 017-018; at migration 010: only 011-018 (if originals unchanged). Run `supabase/tests/verify_baseline.sql`, `verify_live.sql`, `verify_clinical_notifications.sql`, and `verify_cancellation_history.sql`. Configure initial data with `supabase/setup/01_provision_hospital.sql`. Keep private schema grants restricted. Do not apply optional seed to real hospital. Read `supabase/README.md`.

## Structure

```
apps/website/         Public site, CMS published content, callback form
apps/portal/          Auth, staff/doctor/admin/patient UI, booking, APIs, PWA
packages/ui/          Shared visual components and styles
packages/core/        Domain boundaries (some reserved placeholders)
packages/types/       Shared contracts and demo data
packages/validation/  Shared validation
packages/config/      Shared config notes (placeholder; TS defaults in tsconfig.base.json)
packages/database/    Database access layer notes (placeholder; SQL lives in supabase/)
supabase/migrations/  18 ordered migrations (original 001-016 retained)
supabase/setup/       Initial provisioning template
supabase/tests/       SQL verification scripts
review/               Offline HTML and screenshots
scripts/              Optional QA preview harness
tests/                Security/static and Playwright tests
docs/                 Integration, architecture, API and QA notes
```

## Verification

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm test:contracts
pnpm test:security
pnpm exec playwright install chromium
pnpm test
```

Releases, deployment lanes (website vs portal vs database), environments and service boundaries: `docs/RELEASE-AND-SERVICES.md`. Read `docs/CURRENT-HANDOVER.md` first for the latest additions (bilingual EN/Hindi UI, patient history, booking cancellation and refunds), its limitations and the staging checklist. `docs/OPD-EXPANSION-HANDOVER.md` still covers the earlier baseline: environment setup, API groups and earlier implemented/deferred items. Earlier integration documents are historical. Never connect real clinical records or live payments until verification is complete.
