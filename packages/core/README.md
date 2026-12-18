# @hms/core

Framework-free domain logic shared by the apps and tested without a database or Next.js. Only code that exists lives here; new modules are added when logic is extracted from a portal route or `apps/portal/lib/server`.

| Export | Contents | Safe in the browser |
|---|---|---|
| `@hms/core/payments/crypto` | Razorpay signature check, body digest, key/mode rule (`allowedPaymentKey`, `productionDeployment`) | No (uses `node:crypto`) |
| `@hms/core/payments/refund-presentation` | Refund timing wording | Yes |
| `@hms/core/notifications/outcome` | Provider response to delivery state | Yes |

Rules: no `process.env`, no Supabase, no secrets. Database-enforced rules stay in SQL RPCs (`supabase/migrations`). The API route handlers in `apps/portal/app/api` stay thin adapters over this package and `apps/portal/lib/server`. See `docs/API.md`.
