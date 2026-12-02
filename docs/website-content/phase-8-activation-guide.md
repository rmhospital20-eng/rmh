# Phase 8 setup and activation guide

2 December 2026. Local development instructions; no hosted migration, real payment/message or production activation is authorized by this guide. Use the existing [release checklist](../RELEASE-AND-SERVICES.md) and [integration inventory](phase-8-integration-inventory.md).

## Reproduce the isolated acceptance environment

Prerequisites: repository dependencies, Node with TypeScript stripping, installed Supabase CLI, Docker Desktop engine and Playwright Chromium. This acceptance used CLI 2.98.2, Docker 29.7.2 and actual Supabase PostgreSQL 17/Auth/Storage containers. Do not upgrade unrelated tools or stop unrelated containers to reproduce it.

From the repository root:

```powershell
node scripts/website-phase8-environment.cjs
node scripts/website-phase8-stack.cjs --start
node --experimental-strip-types scripts/test-website-phase8.cjs
node scripts/website-phase8-stack.cjs --stop
```

The stack helper creates a unique owned temporary work directory/project and loopback API/database ports **58321/58322**, copies migrations without linked hosted metadata, disables seeds and writes only non-secret ownership metadata under `review/website-phase8/`. It verifies the exact container and port before SQL/CLI operations. It refuses an existing active ownership state and never resets a database. Stop preserves this stack's volumes and audit/financial history. After stopping, start creates a new isolated project rather than reusing patient fixtures as hospital data.

Use a fresh guarded stack for each full acceptance run. Reusing the same predefined local phone accounts across fixture organizations retains their existing global booking limits; do not relax those limits or erase financial/audit history to make a repeat test pass.

`--start` applies the migration files available at stack creation. On an already-running **owned** local stack, use `node scripts/website-phase8-stack.cjs --migrate` for missing append-only migrations; it checks ownership and refuses to overwrite a differently hashed migration file. It invokes `supabase migration up --local --workdir <owned-directory>`. Do not use `db reset`, a hosted link, `db push`, or a copied application database URL. This follows the CLI's [local migration workflow](https://supabase.com/docs/guides/local-development/database-migrations); local [Auth configuration](https://supabase.com/docs/guides/local-development/cli/config) belongs to the temporary stack only.

The runner uses actual SDK sign-ins/TOTP, actual Supabase tables and private Storage, and actual Next applications on **3617/3618**. It builds and starts both applications in production mode in ignored `.next-phase3b-build` directories to avoid development reload races. Configured application/provider values are blanked before supplying only the owned local backend and disabled external-provider settings. Official SSR session serialization transfers the actual authenticated sessions into HttpOnly test-browser cookies; no authorization bypass is installed. Synthetic fixed phone OTP is confined to temporary local GoTrue configuration; no SMS is sent. Browser requests to external hosts are blocked. In-process payment HTTP responses are explicitly offline fixtures. Passwords, factor secrets and server keys stay in memory. Screenshots have a test-only evidence label; no such banner was added to the product.

Do not copy those credentials, synthetic policies, the synthetic doctor/fee, test phone configuration or offline payment IDs into any real application. The fixture fee is **₹470** solely to distinguish it from the unresolved hospital ₹500/₹600 fee. Stack stop retains synthetic operational history, not a populated hospital setup.

## Apply to another authorized development backend

1. Obtain explicit target authorization and identify project, organization, branch and migration history without displaying secrets. Take the normal backup/recovery precautions for that target. Mere presence of `.env.local` credentials is not authorization.
2. Confirm 001–039 are accepted, then apply **040 and 041** in order for revision/publication and the private media registry/bucket. Apply **042, 043, 044, 045** in order. Use the approved environment migration process; never rewrite accepted 001–041 or reset existing data. Check function grants, bucket privacy and migration history after application.
3. Provision distinct authorized content manager, doctor reviewer and super-admin publisher using existing staff onboarding, branch assignment, password/TOTP and attestation controls. Publisher is not a CMS author. Verify `/admin/content` for publisher and existing role-specific `/staff/content` and `/doctor/content` workspaces. Do not grant extra permissions to make a screenshot pass.
4. Repeat synthetic draft → independent review → publish → edit new draft → preserve old publication → unpublish/archive. Upload a neutral synthetic raster, test private preview/foreign denial/metadata stripping, release with independent rights/privacy review, publish eligible use, revoke and verify public denial. Archive the synthetic content through supported actions. Actual hospital source media requires its own rights/privacy approval.
5. Review orphan recovery: registry failure attempts to remove only the new unregistered Storage object. If that compensating deletion fails, an authorized Storage administrator must compare object paths to the registry and investigate; no unrestricted public deletion or automated broad cleanup is introduced.

The application's configured remote backend was not migrated in Phase 8. Restarting Next reloads code/configuration; it does **not** apply SQL, approve content, resolve doctor identity or enable payment/notification providers. Use a changed server environment only after the corresponding target is authorized and prepared. Keep the owner's existing `3610` showcase separate from this acceptance stack.

## Resolve the principal doctor's operational identity

Use existing doctor management and an authorized administrator; do not create a second Dr. Ambedkar Ranjan record or merge accounts by display name.

1. Identify the actual organization and branch, matched existing doctor UUID/account and active workforce membership. Confirm doctor branch assignment and existing onboarding/MFA requirements. Record the mapping evidence under **RM-PR-034**.
2. Principal doctor/credential reviewer supplies identity, degree and current medical registration/council evidence. Use existing verification and public-profile approval controls; the reported MBBS, MD, PGDGM/NMC statement and press clips are insufficient alone.
3. Owner/billing resolves **₹600 chat versus ₹500 board**, confirms any applicable ₹1,000 emergency fee and actual payment methods. Reception/doctor approves schedule, Saturday closure, full hospital hours, breaks/holidays, follow-up/walk-in rules and emergency limitations. Change operational values only through authorized existing settings, not this test fixture.
4. Select the eligible **existing doctor** in the principal-doctor CMS pointer using its current `/doctors/<slug>` destination, independent review/publication and eligible catalog. Booking resolves the catalog's real UUID; development-only principal profiles remain ineligible. Confirm doctor publication, branch eligibility, booking enablement and live slots through existing APIs.

## Configure applications without exposing secrets

Start from each application's `.env.local.example`; Phase 8 did not overwrite configured `.env.local` files.

| Application | Required for live integration | Optional / feature-specific |
|---|---|---|
| Website | Exact website/portal origins, public Supabase URL/publishable key, actual organization/branch, eligible published settings/CMS. `HMS_PUBLIC_SHOWCASE=false`; public launch must satisfy existing settings and gates. | Public Turnstile site key and `HMS_CALLBACK_ENABLED=true` only for accepted callback operation. Keep indexing off until separate SEO/release approval. No service-role or provider secrets. |
| Portal | Exact origins, public Supabase URL/publishable key, **server-only** service-role key, organization/branch, `HMS_DEMO_MODE=false`, approved notice version/URL and existing operational setup. | Server-only payment, messaging, scanner, callback and scheduler secrets below. All send/reconciliation/real-payment flags remain off until their explicit activation steps pass. |

Public Supabase publishable keys/Turnstile site keys are intentionally browser-visible; provider secrets, service role, webhook, scanner and cron credentials are not. Use the environment's secret manager; do not put secrets in screenshots, docs, commits, URLs, shell arguments or logs.

## Provider Test acceptance and activation

| Provider / feature | Configuration and controlled acceptance before activation |
|---|---|
| Razorpay | Billing owner supplies authorized **Test** key ID/secret, independent webhook secret and dashboard access. Set Test mode; keep `HMS_ENABLE_REAL_PAYMENTS=false`. Connect the exact portal HTTPS `/api/v1/payments/webhook` URL to the required captured/failed payment and refund events. Validate raw-body signatures, duplicate events, out-of-order states, amount/currency mismatch, interrupted browser return, one-order idempotency and dashboard/ledger reconciliation with synthetic bookings. Current Phase 8 payment tests are offline, not provider Test acceptance. Production needs separate live credentials, explicit live flag, database launch/payment settings and billing/release sign-off. |
| Refund policy/timing | Approve/publish actual refund policy through existing independent policy workflow; configure authorized finance settings. In **Billing → Settings → Patient refund timing**, refresh, review saved working-day range, confirm it matches the **current published policy**, provide an approval reference and explicitly approve. Recent MFA and CAS protect this action. Changing the range invalidates approval; changing the published policy makes the old reference ineligible. There is no inferred 3–5/5–7-day default. Withdrawal removes the estimate. This does not approve deductions, guarantee bank credit or alter refund amounts. |
| Refund reconciliation | With authorized Razorpay Test transactions only, test pending → processed/failed, partial and full refund caps, independent approval, unknown dispatch, repeated requests/events and one credit note. Provider processed is not proof of bank credit. Scheduler and billing owner must handle unresolved cases; do not blind-retry unknown dispatch. The [Razorpay refund lifecycle](https://razorpay.com/docs/payments/refunds) and [webhook validation guidance](https://razorpay.com/docs/webhooks/validate-test) inform provider acceptance. |
| Supabase SMS/OTP | Identity owner configures the real Auth SMS provider, permitted recipients, CAPTCHA, resend/rate limits, timeout and recovery settings. Test actual consented controlled recipient, wrong/expired/replayed OTP, resend throttling and provider outage. Local predefined OTP proves neither delivery nor those production provider controls. Never enable test OTP configuration on a deployed environment. |
| SMS notifications | Messaging owner configures Twilio SID/token/from plus legal sender/template requirements and approved EN/HI text. Use authorized provider test capability/controlled recipients; verify opt-in/verified number, duplicates, retry/dead-letter and failures before explicit `HMS_NOTIFY_SMS`. Auth SMS and transactional Twilio sends are separate. |
| Email | Messaging owner supplies Resend key and verified approved sender/domain; test approved per-language templates with controlled addresses and opt-in, deduplication, failures and provider status. Explicit `HMS_NOTIFY_EMAIL` required. Accepted ID is not inbox delivery; delivery/bounce acceptance remains pending. |
| Meta WhatsApp | Contact link only needs approved owner-controlled E.164 number. Automated sends separately need token, numeric phone ID, explicit supported Graph version, approved no-parameter event templates, locale mapping and `HMS_NOTIFY_WHATSAPP`. `HMS_WA_TEMPLATE_MAP` accepts an event's legacy single template name or `{ "en": "approved_en", "hi": "approved_hi" }`; optional `HMS_WA_LANGUAGE_MAP` such as `{ "en": "en_US", "hi": "hi" }` selects matching approved locales. Never route Hindi to an English locale. Verify template/account permission and controlled-recipient acceptance. Generic contact text contains no diagnosis, document, patient or payment identifiers. |
| Callback / CAPTCHA | Website public site key and portal `HMS_CALLBACK_TURNSTILE_SECRET` belong to the same approved Turnstile setup and actual allowed hosts. Enable callback flags in both apps only for authorized acceptance. Test consent, hostname/origin, expired/replayed/invalid proof, honeypot/rate controls, duplicates, outage and reception workflow. No enabled-provider acceptance was performed here. Auth CAPTCHA is a separate Supabase configuration. |
| Clinical scanner / documents | Backend/privacy owner configures the approved private scanner URL/token and retention/data handling. Test actual clean, infected, timeout and release lifecycle. Phase 8 synthetic documents are explicitly marked clean fixtures, not a scanning acceptance claim. Retain existing review/release/care-scope rules and private buckets. No patient response is cached by the existing service worker. |
| Scheduler | Platform owner supplies a strong server-only `CRON_SECRET` and authenticated GET scheduler for `/api/internal/maintenance` using `Authorization: Bearer <secret>`. Review route scope and separate maintenance/reconciliation results. Reconciliation requires its explicit flag and configured payment provider; channel claims require explicit channel flags. Test deployed execution, hold release, leases, retry limits and operator alerts without real recipients. |
| Maps | Owner/reception verifies the exact address spelling, hospital entrance and Google query destination; save approved public settings used by footer and Contact. Check EN/HI frame/link, mobile and CSP in the actual browser/network. No fabricated coordinates, Place ID or location verification. |
| Hosting | Deployment owner verifies separate app origins, secure cookies, scope, secret isolation, CORS/origin/CSP, approved content, background scheduler and unavailable states in an authorized environment. Existing source/launch/indexing gates remain; Phase 8 made no deployment. |

Before any real activation, reconcile this evidence with the existing release checklist and obtain the appropriate owner/provider approvals. Provider account credentials were not used in this run; their absence from tests does not mean configured secret values were inspected or found invalid. Stop here for owner review; Phase 9 is separate.
