# SUBPLOT OPTIMIZATION — FRONTIER DATABASE_PERFORMANCE_LAB

## World data architecture
1. Immutable geographic data distributed as versioned assets (geo v1.0, 21000 parcel lat/lng/biome). Clients cache statically.
2. Sparse subplot storage: only existing subplots stored; deterministic empty positions computed from (parent_plot_id, sub_index).
3. Center subplot (index 0) auto-associated with parent land (derived, not stored).
4. Eight surrounding subplots (indices 1-8) independently manageable.
5. Compact ownership summaries per parent parcel (aggregated owner list) for O(1) subdivision display.
6. Lazy loading of detailed territory data (improvements, battle id, archetype level) on demand.
7. Geographic region-based retrieval (region_id → parcel range).
8. Versioned delta synchronization (StateFeed already implements epoch/version + delta).
9. Per-player scoped queries (WHERE owner_id = ? or parent_plot_id = ?).
10. Controlled cache invalidation (markStale on write; generation bump).
11. Incremental world-state updates (delta not snapshot).
12. Browser-side persistent static caching (geo assets immutable → cache forever).

## Schema changes (proposed, not applied)
- `sub_parcels`: add `UNIQUE(parent_plot_id, sub_index)` to enforce exactly 9 subplots per parent (or 0 if sparse). Currently absent (finding F3).
- Add index on `active_battle_id` for partial active-battle queries (if justified).
- Ownership summary: separate `parcel_ownership_summary` table updated on transfer, or compute via GROUP BY on demand (avoid write amplification).
- `game_events` partition by month when volume justifies (defer until measured).

## Subplot access pattern
getSubParcels(parentPlotId) with projection (id, subIndex, ownerId, archetype) + parentPlotIdx index. 9 rows max. Efficient. Current SELECT * is wasteful but bounded (9 rows).

## Ownership concentration
Track max owners per parent; cap contested subplots. Do not discard existing records.

## Comparison with alternatives
- Current (full SELECT * + no unique): works but no integrity constraint, wasteful projection.
- Sparse + UNIQUE + projection + index: bounded reads, integrity. Recommended.

## Verification
No production writes. Verify via schema diff and EXPLAIN on disposable fixtures only.
