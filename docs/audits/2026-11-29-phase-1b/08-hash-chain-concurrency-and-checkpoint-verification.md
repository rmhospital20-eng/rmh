# Phase 1B / Deliverable 8: Hash-chain concurrency and checkpoint verification

## Design

* **One chain per organisation per stream** (`audit:<org>`, `security:<org>`, plus `security:global`), so contention is per hospital.
* **Canonical serialisation, hash version 1:** `row_hash = SHA-256( prev_hash || UTF-8( canonical ) )`, where `canonical` is the `jsonb` text of the fields listed in `hms_private.audit_canonical` / `security_canonical` (stream, seq, id, organisation, branch, actor, action/type, resource, result, request id, session id, txid, UTC microsecond timestamp). `jsonb` orders its keys deterministically. `hash_version` is stored per row so a later version can coexist.
* **Genesis:** the chain head starts at `SHA-256('hms-chain:v1:genesis:' || stream || ':' || preRows || ':' || preMaxId || ':' || preDigest)`. For a stream that already had rows at migration time, `preDigest` is the SHA-256 of their canonical serialisation: **old rows are not rewritten**, and later tampering with them changes the digest and is reported (`PRE_CHAIN_ROWS_CHANGED`). Proven on the upgrade path (the old rows have no chain values and still verify).
* **Sealing at commit.** Rows are inserted without a sequence number. A **deferred constraint trigger** runs at COMMIT: it locks every chain head of the organisation in **one ordered statement**, assigns `seq = last_seq + 1`, computes the hash, writes the chain columns of that one row, and advances the head. Consequences:
  * the head lock is the **last** lock any transaction takes, so it cannot deadlock with the booking/payment row locks (an earlier insert-time design was rejected for exactly this reason);
  * a rolled-back transaction never reached the trigger: **no gap**;
  * several rows in one transaction are sealed in insertion order;
  * the lock is held only for the commit step, so the contention window is short.
* **Immutability of chained rows:** the only permitted UPDATE is the first seal (chain columns only, previously unsealed); DELETE and TRUNCATE are refused; chain heads advance by exactly one and are never deleted. A writer cannot choose chain values: the BEFORE INSERT trigger discards them.

## Verification

`hms_private.verify_stream(kind, org)` walks the stream in `seq` order and reports the first fault: `SEQUENCE_GAP_OR_REORDER`, `BROKEN_LINK`, `ROW_CHANGED`, `UNSEALED_ROWS` (ignoring the current transaction's own rows), `HEAD_MISMATCH_ROWS_REMOVED_OR_ADDED`, `PRE_CHAIN_ROWS_CHANGED`. `hms_v5_audit_verify` exposes it to `audit.read` holders, together with **external checkpoint comparison**.

A **checkpoint** is `(stream, seq, hash)` from `hms_v5_audit_checkpoint`. Verification against a checkpoint reports `TRUNCATED_OR_MISSING` (the head is behind it), `REWRITTEN` (the row at that seq has a different hash) or `GENESIS_CHANGED`.

## Evidence (suite 13, all with the table owner and triggers disabled, inside always-rolled-back transactions)

| Attack | Detected by | Result |
|---|---|---|
| edit a row | chain walk | `ROW_CHANGED` at its seq |
| delete a row in the middle | chain walk | `SEQUENCE_GAP_OR_REORDER` |
| reorder two rows | chain walk | detected |
| delete the newest rows | chain walk (head points past the rows) | `HEAD_MISMATCH_...` |
| add a row that did not go through the chain | chain walk | detected |
| same checks on the security stream | chain walk | `ROW_CHANGED` |
| 50 parallel audited calls | concurrency | 50 rows, one unbroken chain, no deadlock; mixed audit-stream and security-stream writers also clean |
| **rewrite history and recompute the whole chain and the head** | chain walk **passes** (shown on purpose) | exposed only by the **external checkpoint** (`REWRITTEN`) |
| **truncate and rewrite the head** | chain walk passes | exposed only by the external checkpoint (`TRUNCATED_OR_MISSING`) |

## Limits, plainly

* An in-database chain is **tamper-evident against ordinary operations and against an owner who does not recompute it**. Against a privileged database administrator who disables triggers and recomputes everything, **the only defence is a checkpoint held somewhere that administrator cannot write**.
* **A local file is not a trust anchor.** The tests keep checkpoints in memory only. The production destination (an append-only bucket with object lock, a second cloud account, a third party, or printed and signed) is an owner/infrastructure decision, listed as blocker B-6 in report 14. Until one exists, do not describe the audit log as tamper-proof.
* Checkpoints must be taken regularly (the operational rule: after each shift or daily, plus before and after any maintenance or restore) for truncation of recent history to be detectable.
* Chain verification is a full scan: it is intended for an on-demand or scheduled check, not per request, and is rate-sensitive (residual R-13: add a per-user limit before wide use).
* Sealing adds a short serialised step at commit per organisation. 50 parallel calls passed locally; a production load test is recommended before relying on it at scale (R-14).
