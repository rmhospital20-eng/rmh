# Phase 1B / Deliverable 7: Audit event architecture and coverage matrix (slice 1B.4, defect D-5)

Migration `202611240023_audit_integrity_and_denials.sql`. Tests: `tests/db/13-audit-integrity.test.cjs` (24); the original D-5a and D-5b reproductions (both pass).

## Two streams

| Stream | Table | Content | Chain stream key |
|---|---|---|---|
| Clinical / operational audit | `hms.audit_logs` | who did what to which resource, outcome | `audit:<organisation>` |
| Security | `hms.security_events` | authentication, onboarding, permission, denial events | `security:<organisation>` and `security:global` (events with no organisation) |

Neither holds passwords, tokens, OTPs, MFA secrets, request bodies, clinical text or unnecessary personal data. `security_events.detail` is size-limited and rejects forbidden key names by constraint.

## Request context

Every new row is stamped by a BEFORE INSERT trigger: `request_id` (correlation), `request_source`, `session_id`, `txid`, `occurred_at`, and `actor_user_id` (from `auth.uid()` where the writer sets it).

| Field | Source | Trust |
|---|---|---|
| `session_id` | the verified JWT's `session_id` | **trusted** (database-derived) |
| `txid` | `txid_current()` | **trusted**; ties every row of one call together |
| actor, organisation, branch, resource | the function, validated against the database | **trusted** |
| `request_id` | the `x-request-id` header **if it is a UUID** (`request_source='header'`), else generated (`'generated'`) | **untrusted label** chosen by the caller; never an authorisation input; collisions only blur correlation |

The portal sends one request id per request on every database call it makes. The label is kept in a transaction-local setting only to give all rows of one call the same id; nothing assumes a setting survives between PostgREST calls, and every call recomputes it from its own headers.

## Denials and failures: what is and is not recorded

A raised exception aborts the transaction, so a row inserted in the same call is rolled back with it. Measured on the local stack: a function that **returns normally** after setting PostgREST's `response.status` to 403 commits its row **and** the client still receives `FORBIDDEN` / `42501` (the probe, then `13-audit-integrity` "a forbidden direct RPC is recorded as denied, survives, and the caller still gets FORBIDDEN").

| Case | Mechanism | Recorded in the database? | Evidence |
|---|---|---|---|
| Portal route denial (any of `/api/v1`, `/v2`, `/v3`) | portal calls `hms_v5_record_denial` with the verified user and the route; the database derives the organisation, throttles, stores route + code only | **yes** (`security_events`, `access.denied`) | recorder test; route code |
| Direct RPC denial in functions written with `hms_private.deny_response` (audit list/verify/checkpoint/reader, care list/revoke/renew/previsit/policy) | commit-and-403 | **yes** (`audit_logs`, `result='denied'`, throttled 30 per actor per minute) | tests; D-5a reproduction |
| Direct RPC denial in every **other** existing function (about 50 that `RAISE EXCEPTION 'FORBIDDEN'`) | raising aborts the transaction | **no.** Visible only in PostgREST/Postgres platform logs (hosted: Log Explorer, limited retention; not queried from here) | stated limitation |
| Request rejected by a **grant** before any function runs (`permission denied`) | PostgreSQL | **no**; platform logs only | n/a |
| Authentication failure at GoTrue | Auth service | not copied; Auth keeps its own audit table/logs (`auth.audit_log_entries` locally) | not verified hosted |
| A business transaction that fails and rolls back (slot taken, payment mismatch) | raise | no (it is not a security event; the error reaches the caller) | n/a |

**Do not read this as complete denial coverage.** It is complete for what the portal serves and for the functions listed; it is deliberately incomplete for direct RPC calls to older functions, and the exact fix (rewrite those functions in the commit-and-403 style, or ship Postgres/PostgREST logs to a sink) is listed as residual R-9 in report 13. Rewriting about 50 functions was not done in this phase because each is a clinical or financial function whose error contract the portal and tests depend on; that is a deliberate scope decision, not an oversight.

A fail-safe in the portal's `rpc()` helper treats a 200 response whose body is `{code:'42501', message:'FORBIDDEN'}` as an error, so if a platform ever ignored `response.status` a denial could not be mistaken for data (hosted behaviour **Unverified**, B-1).

## Reading

`hms_v5_audit_list` (organisation- and branch-scoped, `audit.read`, paged, actor display names; **includes organisation-level rows that have no branch**, such as a patient's own reads; each read of the audit is itself audited). `hms_staff_audit` is unchanged in output but now records its own denials.

## Chart-read recording (log only)

`chart.read` (actor, time, patient id, branch) is written on every doctor chart read through the care gate. No patient-facing screen (deferred by the owner).

## Retention, legal holds, checkpoint continuity (design only; nothing purges)

* Categories: security events (long), clinical audit (as long as the clinical record), financial audit (statutory period), operational/denial noise (shorter, but only after the policy exists).
* **No purge or delete of any audit, clinical or financial row is implemented or authorised** (deletion is refused by triggers; TRUNCATE is refused). Any future retention operation must (a) be a new migration with owner approval, (b) respect a legal-hold flag, (c) **advance the chain's genesis** rather than delete in the middle: export a final checkpoint for the purged prefix, keep that checkpoint externally, and start the retained suffix with a new genesis that commits to it.
* Real retention periods are a hospital/legal decision (report 14).
