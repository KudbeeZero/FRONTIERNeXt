#!/usr/bin/env bash
# verify.sh — FRONTIER pg-adapter: integrity + counts verification.
# Usage: DATABASE_URL=postgresql://... ./verify.sh
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a disposable/rehearsal Postgres}"
node pg-safety-check.js "$DATABASE_URL" || exit 1
FIXTURES="${1:-fixtures.sql}"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$FIXTURES" >/dev/null

echo "=== Counts (expect parcels=21000 subplots=189000 buildings=189000 production=21000) ==="
psql "$DATABASE_URL" -c "SELECT (SELECT COUNT(*) FROM parcels) parcels, (SELECT COUNT(*) FROM sub_parcels) subplots, (SELECT COUNT(*) FROM buildings) buildings, (SELECT COUNT(*) FROM production) production;"

echo ""
echo "=== Integrity: duplicate (parent_plot_id, sub_index) — expect 0 rows ==="
psql "$DATABASE_URL" -c "SELECT parent_plot_id, sub_index, COUNT(*) FROM sub_parcels GROUP BY parent_plot_id, sub_index HAVING COUNT(*) > 1;"

echo "=== Integrity: any parent with >9 subplots — expect 0 rows ==="
psql "$DATABASE_URL" -c "SELECT parent_plot_id, COUNT(*) FROM sub_parcels GROUP BY parent_plot_id HAVING COUNT(*) > 9;"

echo "=== Integrity: orphan subplots — expect 0 rows ==="
psql "$DATABASE_URL" -c "SELECT sp.id FROM sub_parcels sp LEFT JOIN parcels p ON p.plot_id = sp.parent_plot_id WHERE p.plot_id IS NULL;"

echo "=== Integrity: plot 1 should have exactly 9 subplots — expect 9 ==="
psql "$DATABASE_URL" -c "SELECT COUNT(*) FROM sub_parcels WHERE parent_plot_id = 1;"

echo ""
echo "All integrity checks complete."
