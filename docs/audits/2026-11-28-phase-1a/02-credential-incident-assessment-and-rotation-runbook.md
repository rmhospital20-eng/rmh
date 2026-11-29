# Phase 1A / Deliverable 2: Credential incident assessment (sanitised) and owner rotation runbook

**This file contains no credential values.** Only variable names, credential categories and environments are listed. Classification was done locally by prefix and structure; nothing was printed, copied or sent anywhere. No hosted service was contacted, no `supabase link`, `db push` or `db pull` was run, and the existing `supabase/.temp` link metadata and all `.env*` files were left exactly as they were.

## 1. Incident (E-3 from Phase 0)

During Phase 0 a pattern scan for secrets printed the contents of git-ignored env files into the coding session's output. Treat every privileged credential in those files as **potentially compromised** until the owner decides otherwise. There is no evidence of unauthorised use; there is also no way to prove there was none.

## 2. Sanitised inventory

| File (git-ignored) | Variable (name only) | Category | Present | Exposure risk |
|---|---|---|---|---|
| `apps/portal/.env.local` | `NEXT_PUBLIC_SUPABASE_URL` | public URL, **hosted** Supabase host | set | public by design |
| | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase **publishable** key (new format) | set | public by design (RLS and grants are the protection) |
| | `SUPABASE_SERVICE_ROLE_KEY` | Supabase **secret** key (new format), full database access, bypasses RLS | set | **PRIVILEGED. Rotate.** |
| | `HMS_CALLBACK_TURNSTILE_SECRET` | Cloudflare Turnstile **secret** | set | privileged (callback form CAPTCHA). Not matched by the scan patterns, so it was probably not printed; rotate only if you cannot confirm that |
| | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Turnstile site key | set | public by design |
| | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay | **empty** | none |
| | `CRON_SECRET`, `RESEND_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `HMS_PRIVATE_SCANNER_TOKEN` | provider secrets | **empty** | none |
| | `HMS_DEMO_MODE`, `HMS_RAZORPAY_MODE`, `HMS_ENABLE_REAL_PAYMENTS` | flags | `true`, `test`, `false` | none |
| `apps/website/.env.local` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | public | set | public by design |
| | (any server secret) | none present | n/a | **website holds no server secret** (rule in CLAUDE.md holds) |

Not present in either file: a database password, a legacy JWT-format `service_role` key, a Razorpay live key. `supabase/.temp` holds link metadata (project reference, versions), not credentials.

**Which environment is `rmhospital20`?** Unknown to the engineering side. The portal env points at one hosted project while running in demo mode. The owner must say whether it is development, staging or production before any hosted operation, and before choosing urgency below.

## 3. Containment already in place

* The test harness never reads these files: the portal-route suite blanks every variable name found in `apps/portal/.env*` that the test does not set explicitly and asserts that the Supabase URL is loopback; the Playwright isolated runner excludes all `.env*` files from its copy; `tests/db/guard.cjs` refuses any non-disposable target. All test credentials are synthetic and generated per run.
* Demo mode is on, so the portal's `/api/v*` routes return 503 for live operations in a normal dev session; nothing here connects to the hosted project.
* Candidate-commit scan (redacted counts only): no JWT-like, `sb_secret_`/`sb_publishable_`, `rzp_live_` or password-bearing connection string in `docs/`, `tests/`, `scripts/`, `supabase/config.toml`, `supabase/tests/`, `.github/`, `package.json`. The only connection strings in the Phase 0 evidence are the local default `postgres` password for `127.0.0.1:55322`. All evidence logs added in Phase 1A were scanned before copying (0 matches).

## 4. Owner-controlled rotation runbook

Do these yourself. **Do not paste any new key into ChatGPT or Claude Code.** Follow Supabase's current official guidance, "Rotate a leaked Supabase API key" (I could not verify the dashboard wording from here).

1. **Identify the project** (`rmhospital20`: development, staging or production). Write it down. If production already holds real data, treat this as urgent and do steps 2 to 6 now; if it is a development project with no real data, do them this week.
2. **Create a new secret key** for that project in the dashboard's API keys area. Keep the old one active for the moment.
3. **Update every consumer of the secret key**: the portal's server environment (Vercel project environment variables for the portal only, never the website), and your local `apps/portal/.env.local` if you keep a hosted key there. Better: remove the hosted key from local working folders and keep a local-only placeholder for development.
4. **Deploy or restart the portal** so it uses the new key, then check one server-mediated flow in staging (for example a document download or the maintenance endpoint).
5. **Revoke the old secret key** in the dashboard.
6. **Verify** from your own machine that the old key is now rejected (a read-only request with the old key should fail). Do not paste either key anywhere.
7. **Publishable key**: normally public by design; rotate only if you want a clean break, and then update the website and portal public settings and rebuild.
8. **Legacy JWT keys / JWT secret**: not seen in these files. If any environment still uses legacy `anon`/`service_role` keys, plan their migration separately: changing the JWT secret invalidates every issued session.
9. **Database password**: not exposed here, so no rotation is implied. Rotate it only if you ever pasted it somewhere.
10. **Turnstile secret**: rotate in Cloudflare if you cannot confirm it was not displayed, then update `HMS_CALLBACK_TURNSTILE_SECRET`.
11. **Evidence and logs**: if the earlier session transcript is stored or shared, treat it as containing the Supabase publishable and secret keys. Redact or delete it, or rely on the rotation.
12. **Prevention**: keep production credentials out of developer working folders; use per-environment variables in the hosting platform; run the gitleaks job (prepared in `.github/workflows/security.yml`) once the owner approves enabling CI.

Record in your own notes: date of rotation, who did it, which keys, which consumers were updated, and that the old key was verified dead.

## 5. Open points for the owner

* Which environment is `rmhospital20`?
* Rotate now, or accept the risk for a development project that holds no real data?
* Whether the earlier session transcript is retained or shared.
