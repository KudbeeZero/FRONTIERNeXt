# MIGRATION INTEGRATION PLAN — FRONTIER DATABASE_PERFORMANCE_LAB

## Backward-compatible plan for Neon PostgreSQL
Reuse existing production-readiness research. No duplicate Claude migration runner assignment.

1. Migration ordering:
   a. Add indexes (sub_parcels_parent_plot_idx, sub_parcels_owner_idx) if absent — measured first.
   b. Add UNIQUE(parent_plot_id, sub_index) only after dedupe check; if duplicates exist, clean first.
   c. Add ownership summary table if adopted; backfill from existing ownership.
   d. Partition game_events by month only after volume measurement justifies.

2. Schema fingerprints: capture before/after pg_dump --schema-only hashes.

3. Backfill: idempotent, batched, resumable; preserve existing ownership (never discard).

4. Shadow comparison: run new queries on shadow replica; compare row counts/results; measure EXPLAIN before/after.

5. Feature flags: enable optimized queries per-route; rollback by flag off.

6. Rollback: drop added indexes/tables (non-destructive); keep original schema path.

7. Recovery: transaction rollback on failure; StateFeed markStale on any write; pool retry.

8. Cost monitoring: Neon compute hours vs model; alert on anomaly.

## Constraints
- No Neon writes in this lab. Plan only.
- No application source changes in this lab.

## Reproduction
From clean directory: set DATABASE_URL to disposable fixture; run migration dry-run; shadow-compare.
