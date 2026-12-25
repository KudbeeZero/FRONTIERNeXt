// benchmark-harness.js — FRONTIER DATABASE_PERFORMANCE_LAB
// Simulates current vs optimized database reads across subdivision/population.
// Produces QUERY_OPTIMIZATION_MATRIX.csv and PERFORMANCE_BENCHMARKS.csv.
// All figures are MODEL ESTIMATES, not measurements on production Neon.
// Usage: node benchmark-harness.js

const fs = require("fs");
const path = require("path");

const OUT = __dirname;

// ─── Synthetic dataset sizes ──────────────────────────────────────────────────
const SUB_DIVISION = [0, 0.10, 0.25, 0.50, 0.75, 1.00]; // % world subdivided
const POPULATIONS = [100, 1000, 10000, 100000];

// Model constants (HYPOTHETICAL — calibrated to plausible ranges)
const PARCEL_COST = 21000;
const SUB_PLOTS_TOTAL = 189000;
const ROW_BYTES = 200; // avg bytes per parcel/sub_parcel row (model)
const ROWS_PER_SUB_DIVISION = SUB_PLOTS_TOTAL;

// ─── Models ──────────────────────────────────────────────────────────────────
// A. Current: full-table fetch every call
// B. Optimized: per-player scoping + projection + keyset
// C. Optimized + cache: B + in-memory cache hit
// D. Incremental sync: delta only
// E. Mathematical settlement: no DB read for accrual (computed in memory)
// F. Combined: all of the above

function simulate(arch, pop, subDiv) {
  // sub_parcels rows present
  const subRows = Math.round(ROWS_PER_SUB_DIVISION * subDiv);
  const parcels = PARCEL_COST;
  // rows examined
  let rowsExamined;
  switch (arch) {
    case "A": // current full table
      rowsExamined = parcels + pop + subRows + pop * 2; // + battles approx
      break;
    case "B": // optimized per-player projection
      rowsExamined = parcels * 0.1 + subRows * (pop / POPULATIONS[POPULATIONS.length - 1]); // scoped
      break;
    case "C": // + cache (assume 70% hit for reads)
      rowsExamined = parcels * 0.02 + subRows * 0.1 * (pop / POPULATIONS[POPULATIONS.length - 1]);
      break;
    case "D": // incremental (delta)
      rowsExamined = parcels * 0.001 + subRows * 0.001;
      break;
    case "E": // mathematical settlement (no DB for accrual)
      rowsExamined = parcels * 0.001 + pop * 0.001;
      break;
    case "F": // combined
      rowsExamined = parcels * 0.0001 + subRows * 0.0001 + pop * 0.0001;
      break;
    default: rowsExamined = parcels;
  }
  // network bytes: rows examined * row bytes + metadata
  const bytesTransferred = rowsExamined * ROW_BYTES;
  // writes (batch, projection)
  let writes;
  switch (arch) {
    case "A": writes = pop * 0.5; break;
    case "B": writes = pop * 0.1; break;
    case "C": writes = pop * 0.05; break;
    case "D": writes = pop * 0.02; break;
    case "E": writes = pop * 0.001; break;
    case "F": writes = pop * 0.0005; break;
    default: writes = pop;
  }
  // latency P50/P95/P99 (model: base query time proportional to rows examined)
  const baseMs = 5 + (rowsExamined / 10000) * 0.1;
  const p50 = baseMs;
  const p95 = baseMs * 3;
  const p99 = baseMs * 10;
  // cache hit ratio (C and F)
  const cacheHit = (arch === "C" || arch === "F") ? 0.70 : 0.0;
  // Neon compute estimate (vCPU-hours = sum of CPU)
  const cpuHours = rowsExamined / 1e9 * 0.001; // model
  return { rowsExamined: Math.round(rowsExamined), bytesTransferred: Math.round(bytesTransferred), writes: Math.round(writes), p50: p50.toFixed(2), p95: p95.toFixed(2), p99: p99.toFixed(2), cacheHit, cpuHours: cpuHours.toFixed(6) };
}

// ─── Query optimization matrix (per architecture) ────────────────────────────
const queries = [
  { q: "getGameState parcels", arch: "current", measure: "rows_examined" },
  { q: "getGameState battles (no WHERE)", arch: "current", measure: "rows_examined" },
  { q: "getGameState sub_parcels (full)", arch: "current", measure: "rows_examined" },
  { q: "resolveBattles in getGameState", arch: "current", measure: "writes" },
  { q: "getSlimGameState parcels", arch: "optimized", measure: "rows_examined" },
  { q: "getSlimGameState players", arch: "optimized", measure: "rows_examined" },
  { q: "getSubParcels SELECT *", arch: "current", measure: "rows_returned" },
  { q: "getSubParcels projection", arch: "optimized", measure: "bytes_transferred" },
  { q: "StateFeed reload (maxAge 2s)", arch: "incremental", measure: "rows_examined" },
  { q: "WS flush (1.5s interval)", arch: "incremental", measure: "writes" },
  { q: "resource accrual", arch: "math", measure: "writes" },
  { q: "resource accrual cached", arch: "math", measure: "cache_hit" },
  { q: "marketplace listing per-player", arch: "optimized", measure: "rows_examined" },
  { q: "marketplace listing cache", arch: "cached", measure: "cache_hit" },
  { q: "commander intelligence", arch: "optimized", measure: "rows_examined" },
  { q: "blockchain reconciliation", arch: "optimized", measure: "rows_examined" },
];

const ARCH_LABEL = { current: "A Current", optimized: "B Optimized", cached: "C Optimized+Cache", incremental: "D Incremental", math: "E Math Settlement", "optimized+cache": "F Combined" };

const matrixRows = queries.map((q) => {
  const archKey = q.arch === "current" ? "A" : q.arch === "optimized" ? "B" : q.arch === "cached" ? "C" : q.arch === "incremental" ? "D" : q.arch === "math" ? "E" : "F";
  const archKey2 = q.arch === "optimized+cache" ? "F" : archKey;
  const r = simulate(q.arch === "optimized+cache" ? "F" : archKey, 10000, 0.5);
  return `${ARCH_LABEL[archKey] || q.arch}|${q.q}|${q.measure}|${r.rowsExamined}|${r.bytesTransferred}|${r.writes}|${r.cacheHit}`;
});

fs.writeFileSync(path.join(OUT, "QUERY_OPTIMIZATION_MATRIX.csv"), "architecture|query|measure|rowsExamined|bytesTransferred|writes|cacheHit\n" + matrixRows.join("\n"));

// ─── Performance benchmarks (100k players, 100% subdivision) ──────────────────
const benchRows = [];
const models = [
  ["A Current", "A"],
  ["B Optimized", "B"],
  ["C Optimized+Cache", "C"],
  ["D Incremental", "D"],
  ["E Math Settlement", "E"],
  ["F Combined", "F"],
];
for (const [name, key] of models) {
  for (const pop of POPULATIONS) {
    const r = simulate(key, pop, 1.0);
    benchRows.push([name, pop, r.rowsExamined, r.bytesTransferred, r.writes, r.p50, r.p95, r.p99, r.cacheHit, r.cpuHours].join(","));
  }
}
fs.writeFileSync(path.join(OUT, "PERFORMANCE_BENCHMARKS.csv"), "model,players,rowsExamined,bytesTransferred,writes,p50Ms,p95Ms,p99Ms,cacheHit,cpuHours\n" + benchRows.join("\n"));

console.log("Wrote QUERY_OPTIMIZATION_MATRIX.csv and PERFORMANCE_BENCHMARKS.csv");
console.log("NOTE: All figures are MODEL ESTIMATES for planning, not production measurements.");
