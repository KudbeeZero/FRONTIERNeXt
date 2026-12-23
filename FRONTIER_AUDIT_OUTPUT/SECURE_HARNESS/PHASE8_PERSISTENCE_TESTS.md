# FRONTIER Phase 8 Persistence & Concurrency Tests

**Status:** Executable, 8/8 pass  
**Location:** `tests/persistence-concurrency-tests.js` (standalone Node, built-ins only)  
**Storage:** Synthetic JSON files in OS temp dir — disposable, isolated, never touches Frontier's database

---

## 1. What Is Tested

| # | Test | Result |
|---|------|--------|
| 1 | Budget reservation survives simulated restart | PASS |
| 2 | Idempotent duplicate reserve rejected after restart | PASS |
| 3 | Concurrent reservations cannot exceed shared budget | PASS |
| 4 | Two workers cannot double-consume the same reservation | PASS |
| 5 | Revoked delegation stays revoked after restart | PASS |
| 6 | Emergency stop survives restart | PASS |
| 7 | Submitted-but-unknown transaction enters reconciliation | PASS |
| 8 | Treasury + delegation history consistent after restart | PASS |

## 2. How Restart Is Simulated

The PolicyEngine state (identities, permissions, tokens, budgets, reservations, treasury, delegations, transactions) is serialized to JSON, the in-memory engine is discarded, and a new engine is restored from the JSON. This proves the critical guarantees are **serializable and restorable** — a prerequisite for any durable production deployment.

## 3. Key Guarantees Verified

- **Budget reservations survive restart:** `reserved` and `remaining` headroom are preserved across serialize/restore.
- **Idempotency survives restart:** The same `txId` returns the same reservation; no double-charge after restore.
- **Concurrency ceiling:** 5 concurrent reservations of 300 micro against a 1000-micro hard limit → exactly 3 succeed, 2 rejected; headroom never goes negative.
- **Single-consumption:** A reservation can be consumed once; a second consume on the same reservation throws `reservation_not_reserved`.
- **Revocation durability:** `revoked` and `active=false` persist; a revoked delegation rejects authorization after restore.
- **Emergency stop durability:** `emergencyStop` and `active=false` persist; an emergency-stopped delegation rejects authorization after restore.
- **Reconcile-before-retry:** A `SUBMITTED` transaction (non-terminal) remains non-terminal after restart; must be reconciled before retry. Reconcile-as-rejected releases the reservation and restores headroom.
- **Audit history consistency:** Treasury history and delegation history counts are preserved; reconcile invariant (zero drift) holds after restart.

## 4. Running

```
node FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/tests/persistence-concurrency-tests.js
```

No external dependencies, no network, no test framework. Exits 0 on all pass, 1 on any fail. Temp directory is cleaned up automatically.

## 5. Limitations (documented honestly)

- **In-memory within a single process:** The PolicyEngine itself uses JS `Map` objects. This test harness proves state is *serializable*, but the engine has no built-in disk persistence. Production integration would need a database layer (Postgres, etc.) that loads/saves these stores.
- **Single-process concurrency:** Concurrency safety relies on Node's single-threaded event loop. Across multiple server processes, a database-level lock or transaction would be required.
- **Synthetic storage only:** Uses `os.tmpdir()` JSON files. Never connects to Frontier's actual database.
