// empirical-benchmark.js — FRONTIER DATABASE_PERFORMANCE_LAB
// EMPIRICAL benchmark: measures actual execution (time, memory, throughput,
// payload bytes, CPU). Not model-derived percentiles.
// Generates synthetic datasets: 21000 parcels, 189000 subplots, buildings,
// ownership, production records.
// Usage: node empirical-benchmark.js [--iterations=N]

const fs = require("fs");

const args = process.argv.slice(2).reduce((acc, a) => {
  const m = a.match(/^--(\w+)=(.+)$/);
  if (m) acc[m[1]] = m[2];
  return acc;
}, {});
const ITER = parseInt(args.iterations || "50", 10);

const TOTAL_PARCELS = 21000;
const TOTAL_SUBPLOTS = 189000;
const USERS = 1000;

// ─── Dataset generation ──────────────────────────────────────────────────────
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry32(42);

function generateDatasets() {
  const parcels = [];
  for (let i = 0; i < TOTAL_PARCELS; i++) {
    parcels.push({
      id: `p${i}`, plotId: i, lat: (i % 100) / 100, lng: (i % 100) / 100,
      biome: ["forest", "plains", "mountain", "desert", "water", "tundra", "volcanic", "swamp"][i % 8],
      ownerId: i % 10 === 0 ? `u${i % USERS}` : null,
    });
  }
  const subplots = [];
  for (let i = 0; i < TOTAL_PARCELS; i++) {
    // All parcels have 9 subplot positions => 189000 total (full subdivision)
    for (let s = 0; s < 9; s++) {
      subplots.push({
        id: `sp${i}_${s}`, parentPlotId: i, subIndex: s,
        ownerId: s === 0 ? `u${i % USERS}` : (i % 7 === 0 ? `u${i % USERS}` : null),
        improvements: s === 0 ? [{ type: "center", level: 1 }] : [],
        production: { iron: 10, fuel: 5, crystal: 2 },
      });
    }
  }
  const buildings = subplots.map(sp => ({ id: sp.id, type: sp.improvements[0]?.type ?? "none", level: 1, completedAt: 0 }));
  const production = parcels.map(p => ({ id: p.id, rate: 10, lastCollected: 0, storage: 100 }));
  return { parcels, subplots, buildings, production };
}

const DATASETS = generateDatasets();

// ─── Model implementations (A–F) ─────────────────────────────────────────────
// All operate on the in-memory dataset to measure algorithmic/query cost.
// "DB" here models the query logic (projection, scoping, caching, incremental).
// Measured: elapsed ms, heap delta, throughput (ops/sec), serialized payload bytes, CPU (approx via CPU time).

function measure(fn, iterations) {
  // warmup
  for (let i = 0; i < 5; i++) fn();
  const t0 = process.hrtime.bigint();
  const c0 = process.cpuUsage();
  const m0 = process.memoryUsage();
  let result;
  for (let i = 0; i < iterations; i++) result = fn();
  const t1 = process.hrtime.bigint();
  const c1 = process.cpuUsage(c0);
  const m1 = process.memoryUsage();
  const elapsedMs = Number(t1 - t0) / 1e6;
  const payloadBytes = Buffer.byteLength(JSON.stringify(result), "utf8");
  return {
    elapsedMs, throughput: iterations / (elapsedMs / 1000),
    payloadBytes, heapDeltaMB: (m1.heapUsed - m0.heapUsed) / 1048576,
    cpuUserMs: c1.user / 1000, cpuSystemMs: c1.system / 1000,
  };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

// A. Full-world retrieval (every call returns all parcels+subplots)
function fullWorld() {
  return { parcels: DATASETS.parcels, subplots: DATASETS.subplots };
}

// B. Indexed territory lookup (per-plot, 9 subplots)
function indexedLookup(plotId) {
  return DATASETS.subplots.filter(sp => sp.parentPlotId === plotId);
}

// C. Cached geographic data (geo assets cached; parcel metadata minimal)
const geoCache = new Map();
function cachedGeo(plotId) {
  if (!geoCache.has(plotId)) {
    geoCache.set(plotId, DATASETS.parcels.filter(p => p.plotId === plotId));
  }
  return geoCache.get(plotId);
}

// D. Incremental sync (only changed — here we simulate by returning a delta subset)
function incrementalSync(lastVersion) {
  // model: return records after lastVersion (small delta)
  return DATASETS.parcels.filter(p => Number(p.id.slice(1)) > lastVersion).slice(0, 100);
}

// E. Lazy mathematical settlement (compute accrual, no DB fetch)
function lazySettlement(playerId, ticks, rate) {
  const p = DATASETS.production.find(x => x.id === playerId) || DATASETS.production[0];
  const room = 100000 - p.storage;
  const accrual = Math.min(ticks * rate, room);
  return { balance: p.storage + accrual, storage: p.storage + accrual };
}

// F. Combined optimized: scoped projection + cache + lazy settlement
function combinedOptimized(playerId, plotId) {
  const meta = cachedGeo(plotId);
  const subs = DATASETS.subplots.filter(sp => sp.parentPlotId === plotId);
  return { meta: meta.length, subs: subs.length, settled: lazySettlement(playerId, 100, 10) };
}

// ─── Run benchmark ───────────────────────────────────────────────────────────
const models = [
  ["A Full-world retrieval", fullWorld],
  ["B Indexed territory lookup", () => indexedLookup(5)],
  ["C Cached geographic data", () => cachedGeo(5)],
  ["D Incremental synchronization", () => incrementalSync(0)],
  ["E Lazy mathematical settlement", () => lazySettlement("p0", 1000, 10)],
  ["F Combined optimized", () => combinedOptimized("p0", 5)],
];

console.log("=== EMPIRICAL BENCHMARK (measured execution) ===");
console.log(`Iterations per model: ${ITER}`);
console.log(`Datasets: parcels=${DATASETS.parcels.length} subplots=${DATASETS.subplots.length} buildings=${DATASETS.buildings.length}`);
console.log("");
console.log("model,iterations,elapsedMs,throughputOpsPerSec,payloadBytes,heapDeltaMB,cpuUserMs,cpuSystemMs,p50Ms,p95Ms,p99Ms");

const benchRows = [];
const allSamples = {};

for (const [name, fn] of models) {
  // sample latency per iteration for percentiles
  const samples = [];
  for (let i = 0; i < ITER; i++) {
    const t0 = process.hrtime.bigint();
    fn();
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  const m = measure(fn, ITER);
  samples.sort((a, b) => a - b);
  const p50 = percentile(samples, 0.50);
  const p95 = percentile(samples, 0.95);
  const p99 = percentile(samples, 0.99);
  const row = [name, ITER, m.elapsedMs.toFixed(2), m.throughput.toFixed(0), m.payloadBytes, m.heapDeltaMB.toFixed(2), m.cpuUserMs.toFixed(2), m.cpuSystemMs.toFixed(2), p50.toFixed(3), p95.toFixed(3), p99.toFixed(3)];
  benchRows.push(row.join(","));
  console.log(row.join(","));
}

fs.writeFileSync("empirical-benchmark-results.csv", "model,iterations,elapsedMs,throughputOpsPerSec,payloadBytes,heapDeltaMB,cpuUserMs,cpuSystemMs,p50Ms,p95Ms,p99Ms\n" + benchRows.join("\n"));
console.log("\nWrote empirical-benchmark-results.csv (measured, not modeled).");
