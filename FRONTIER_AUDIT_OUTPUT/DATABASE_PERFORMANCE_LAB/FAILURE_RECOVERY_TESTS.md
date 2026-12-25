# FAILURE RECOVERY TESTS — FRONTIER DATABASE_PERFORMANCE_LAB

## Test matrix (disposable fixtures only; not executed against Neon)
For each: procedure, expected result, pass criteria.

1. Simultaneous purchases on same subplot → one succeeds, one fails (needs UNIQUE or lock). Pass: no double ownership.
2. Duplicate request (same idempotency key) → second rejected/no double effect. Pass: single credit.
3. Stale cache → after write, markStale; next read fresh. Pass: no stale financial balance served.
4. Restart recovery → transaction rolled back on mid-transaction crash. Pass: no partial balance.
5. Lost connection → withDbRetry retries; on final failure, error surfaced. Pass: no duplicate credit.
6. Failed transaction → autocommit rollback. Pass: balances unchanged.
7. Delayed events → reconciliation by ts; no reorder. Pass: totals match.
8. Overlapping battles → locking; no double resolution. Pass: single outcome.
9. Ownership transfer → atomic debit seller + credit buyer. Pass: conservation holds.
10. Concurrent collection → reserve-then-fulfil; no double spend. Pass: single credit.

## Financial conservation
V3 ledger-engine: independent circulating + journal replay. Any divergence = nonzero exit. Fault injection suite in V3 demonstrates detection (unauthorized credit, negative balance, corrupted balance, duplicate idempotency, burn exceed).

## Execution note
These are procedures for disposable local fixtures; no hosted/database writes. Run after MIGRATION_INTEGRATION_PLAN setup.
