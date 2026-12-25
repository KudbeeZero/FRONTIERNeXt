#!/usr/bin/env bash
# explain-analyze.sh — FRONTIER pg-adapter
# Runs EXPLAIN (ANALYZE, BUFFERS) against a disposable Postgres.
# Usage: DATABASE_URL=postgresql://... ./explain-analyze.sh [fixtures.sql]
# Requires: psql, a disposable/rehearsal DB (NOT persistent Neon).
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a disposable/rehearsal Postgres}"
node pg-safety-check.js "$DATABASE_URL" || exit 1
FIXTURES="${1:-fixtures.sql}"

echo "Applying fixtures: $FIXTURES"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$FIXTURES"

echo ""
echo "=== A. Full-world retrieval ==="
psql "$DATABASE_URL" -c "EXPLAIN (ANALYZE, BUFFERS) SELECT p.*, sp.* FROM parcels p LEFT JOIN sub_parcels sp ON sp.parent_plot_id = p.plot_id ORDER BY p.plot_id, sp.sub_index;"

echo ""
echo "=== B. Indexed territory lookup (plot 1) ==="
psql "$DATABASE_URL" -c "EXPLAIN (ANALYZE, BUFFERS) SELECT sp.id, sp.sub_index, sp.owner_id, sp.archetype FROM sub_parcels sp WHERE sp.parent_plot_id = 1 ORDER BY sp.sub_index;"

echo ""
echo "=== C. Cached geographic data (plots 1-100) ==="
psql "$DATABASE_URL" -c "EXPLAIN (ANALYZE, BUFFERS) SELECT p.plot_id, p.lat, p.lng, p.biome FROM parcels p WHERE p.plot_id BETWEEN 1 AND 100;"

echo ""
echo "=== D. Incremental synchronization (plot_id > 20900) ==="
psql "$DATABASE_URL" -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, plot_id, owner_id FROM parcels WHERE plot_id > 20900 ORDER BY plot_id;"

echo ""
echo "=== E. Lazy mathematical settlement (production id 1) ==="
psql "$DATABASE_URL" -c "EXPLAIN (ANALYZE, BUFFERS) SELECT id, storage, LEAST(storage + (100 * rate_per_tick), 100000) AS projected_storage FROM production WHERE id = 1;"

echo ""
echo "=== F. Combined optimized (plot 1) ==="
psql "$DATABASE_URL" -c "EXPLAIN (ANALYZE, BUFFERS) SELECT sp.sub_index, sp.owner_id, sp.archetype, LEAST(pr.storage + (100 * pr.rate_per_tick), 100000) AS projected_storage FROM sub_parcels sp JOIN production pr ON pr.id = sp.parent_plot_id WHERE sp.parent_plot_id = 1 ORDER BY sp.sub_index;"

echo ""
echo "=== Integrity verification (all must return 0 rows) ==="
psql "$DATABASE_URL" -c "SELECT parent_plot_id, sub_index, COUNT(*) FROM sub_parcels GROUP BY parent_plot_id, sub_index HAVING COUNT(*) > 1;"
psql "$DATABASE_URL" -c "SELECT parent_plot_id, COUNT(*) AS n FROM sub_parcels GROUP BY parent_plot_id HAVING COUNT(*) > 9;"
psql "$DATABASE_URL" -c "SELECT sp.id FROM sub_parcels sp LEFT JOIN parcels p ON p.plot_id = sp.parent_plot_id WHERE p.plot_id IS NULL;"

echo ""
echo "Done. Do NOT point DATABASE_URL at persistent Neon."
