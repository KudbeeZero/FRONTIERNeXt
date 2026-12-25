-- queries.sql — FRONTIER pg-adapter: models A–F against seeded fixtures.
-- Run each with: EXPLAIN (ANALYZE, BUFFERS) <query>;
-- Do NOT run against persistent Neon. Use disposable rehearsal DB.

-- A. Full-world retrieval
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.*, sp.*
FROM parcels p
LEFT JOIN sub_parcels sp ON sp.parent_plot_id = p.plot_id
ORDER BY p.plot_id, sp.sub_index;

-- B. Indexed territory lookup (per-plot, 9 subplots)
EXPLAIN (ANALYZE, BUFFERS)
SELECT sp.id, sp.sub_index, sp.owner_id, sp.archetype
FROM sub_parcels sp
WHERE sp.parent_plot_id = 1
ORDER BY sp.sub_index;

-- C. Cached geographic data (minimal projection; geo assets cached client-side)
EXPLAIN (ANALYZE, BUFFERS)
SELECT p.plot_id, p.lat, p.lng, p.biome
FROM parcels p
WHERE p.plot_id BETWEEN 1 AND 100;

-- D. Incremental synchronization (only recent/after version)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, plot_id, owner_id
FROM parcels
WHERE plot_id > 20900
ORDER BY plot_id;

-- E. Lazy mathematical settlement (no DB fetch for accrual; pure compute)
-- Demonstrated in JS (settlement-harness). SQL shows the accrual query.
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, storage, LEAST(storage + (100 * rate_per_tick), 100000) AS projected_storage
FROM production
WHERE id = 1;

-- F. Combined optimized (scoped projection + index + lazy settlement)
EXPLAIN (ANALYZE, BUFFERS)
SELECT sp.sub_index, sp.owner_id, sp.archetype,
       LEAST(pr.storage + (100 * pr.rate_per_tick), 100000) AS projected_storage
FROM sub_parcels sp
JOIN production pr ON pr.id = sp.parent_plot_id
WHERE sp.parent_plot_id = 1
ORDER BY sp.sub_index;

-- Integrity verification (must pass)
-- 1. Subplot uniqueness: expect 0 duplicate (parent_plot_id, sub_index) pairs
SELECT parent_plot_id, sub_index, COUNT(*)
FROM sub_parcels
GROUP BY parent_plot_id, sub_index
HAVING COUNT(*) > 1;

-- 2. Every parcel has <= 9 subplots
SELECT parent_plot_id, COUNT(*) AS n
FROM sub_parcels
GROUP BY parent_plot_id
HAVING COUNT(*) > 9;

-- 3. Orphan subplots (no parent)
SELECT sp.id
FROM sub_parcels sp
LEFT JOIN parcels p ON p.plot_id = sp.parent_plot_id
WHERE p.plot_id IS NULL;

-- 4. Ownership conservation: sum of subplot owners <= parcel count (sanity)
SELECT COUNT(*) FROM sub_parcels WHERE owner_id IS NOT NULL;
