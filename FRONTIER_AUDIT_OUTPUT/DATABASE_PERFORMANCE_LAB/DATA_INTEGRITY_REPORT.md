# DATA INTEGRITY REPORT — FRONTIER DATABASE_PERFORMANCE_LAB

## Integrity principles
- Financial balances and ownership changes transactionally authoritative in PostgreSQL.
- No cached financial balance can authorize spending alone.
- Zero duplicate economic rewards; zero lost committed ownership changes; exact conservation.

## Failure/integrity tests (to execute on disposable fixtures; none run here)
- Simultaneous purchases: row-level locks / unique constraints (needs UNIQUE(parent_plot_id, sub_index)).
- Duplicate requests: idempotency keys (mint_idempotency table exists).
- Stale caches: StateFeed generation bump on write; never serves stale financials.
- Restart recovery: journal/replay (V3 ledger-engine) or DB transaction rollback.
- Lost connections: pool retry (db.ts withDbRetry) + transaction rollback.
- Failed transactions: autocommit per op; partial writes must rollback.
- Delayed events: event ordering by ts; reconciliation.
- Overlapping battles: battle resolution locking (needs verification).
- Ownership transfers: atomic transfer (seller debit + buyer credit in one tx).
- Concurrent collection: reserve-then-fulfil (no double spend).

## Findings
| ID | Finding | Severity |
|----|---------|----------|
| I1 | No UNIQUE(parent_plot_id, sub_index) — duplicate subplots possible | Medium |
| I2 | resolveBattles in getGameState read path (write side-effect) | High |
| I3 | getSubParcels SELECT * (projection waste, not integrity) | Low |

## Verification
Financial conservation: V3 ledger-engine (independent circulating + journal replay). Database integrity: no Neon writes; verify via migration schema fingerprint and shadow comparison in MIGRATION_INTEGRATION_PLAN.md.
