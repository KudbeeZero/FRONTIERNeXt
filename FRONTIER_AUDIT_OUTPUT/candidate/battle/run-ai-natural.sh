#!/usr/bin/env bash
# Launch the natural-world AI runs in parallel. Usage: run-ai-natural.sh <tree app dir>   (outputs: results/ai-natural-*.txt)
set -u; TREE="$1"; HERE="$(cd "$(dirname "$0")" && pwd)"; RES="$HERE/../results"; export FRONTIER_TREE="$TREE"; cd "$TREE"
run() { local label="$1"; shift; env -u DATABASE_URL -u NEON_DATABASE_URL "$TREE/node_modules/.bin/tsx" --tsconfig "$TREE/tsconfig.json" "$HERE/ai-natural-sim.mts" "$@" --out "$RES/ai-natural-$label.txt" > "$RES/ai-natural-$label.log" 2>&1 & }
run patched-seed1 --engine patched --days 7 --seed 1 --humans 20 --wallMin 20
run patched-seed2 --engine patched --days 7 --seed 2 --humans 20 --wallMin 20
run patched-seed3 --engine patched --days 7 --seed 3 --humans 20 --wallMin 20
run base-seed1 --engine base --days 7 --seed 1 --humans 20 --wallMin 20
wait
echo ALL_DONE > "$RES/ai-natural.done"
