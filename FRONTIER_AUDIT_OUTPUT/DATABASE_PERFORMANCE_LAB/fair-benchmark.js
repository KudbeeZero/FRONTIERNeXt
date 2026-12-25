// fair-benchmark.js — FRONTIER DATABASE_PERFORMANCE_LAB (Finding 2)
// FAIR BENCHMARKING: measures object retrieval, serialization, deserialization,
// and end-to-end execution separately. Cold starts, warm cache, cache invalidation.
// Equivalent workloads returning equivalent results.
// Usage: node fair-benchmark.js --iterations=N

const fs = require("fs");
const args = process.argv.slice(2).reduce((acc, a) => { const m = a.match(/^--(\w+)=(.+)$/); if (m) acc[m[1]] = m[2]; return acc; }, {});
const ITER = parseInt(args.iterations || "200", 10);

const TOTAL_PARCELS = 21000;
const USERS = 1000;

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry32(42);

function buildData() {
  const subplots = [];
  for (let p = 0; p < TOTAL_PARCELS; p++) {
    for (let s = 0; s < 9; s++) {
      subplots.push({ id: `sp${p}_${s}`, parentPlotId: p, subIndex: s, ownerId: s === 0 ? `u${p % USERS}` : (p % 7 === 0 ? `u${p % USERS}` : null) });
    }
  }
  return { subplots };
}
const DATA = buildData();

// Prebuilt index (true indexed lookup, Finding 1)
const INDEX = (() => {
  const m = new Map();
  for (const sp of DATA.subplots) { let a = m.get(sp.parentPlotId); if (!a) m.set(sp.parentPlotId, a = []); a.push(sp); }
  return m;
})();

const percentile = (arr, p) => { if (!arr.length) return 0; const i = (arr.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return lo === hi ? arr[lo] : arr[lo] + (arr[hi] - arr[lo]) * (i - lo); };

// ─── 1. Object retrieval (from index) ────────────────────────────────────────
function benchRetrieval() {
  const samples = [];
  for (let i = 0; i < ITER; i++) {
    const pid = Math.floor(rng() * TOTAL_PARCELS);
    const t0 = process.hrtime.bigint();
    const r = INDEX.get(pid) || [];
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
    void r;
  }
  return samples.sort((a, b) => a - b);
}

// ─── 2. Serialization (object -> string) ─────────────────────────────────────
function benchSerialize() {
  const samples = [];
  for (let i = 0; i < ITER; i++) {
    const pid = Math.floor(rng() * TOTAL_PARCELS);
    const obj = INDEX.get(pid) || [];
    const t0 = process.hrtime.bigint();
    const s = JSON.stringify(obj);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
    void s;
  }
  return samples.sort((a, b) => a - b);
}

// ─── 3. Deserialization (string -> object) ───────────────────────────────────
const SAMPLE_JSON = JSON.stringify(INDEX.get(0) || []);
function benchDeserialize() {
  const samples = [];
  for (let i = 0; i < ITER; i++) {
    const t0 = process.hrtime.bigint();
    const o = JSON.parse(SAMPLE_JSON);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
    void o;
  }
  return samples.sort((a, b) => a - b);
}

// ─── 4. End-to-end (retrieval + serialize + deserialize) ─────────────────────
function benchEndToEnd() {
  const samples = [];
  for (let i = 0; i < ITER; i++) {
    const pid = Math.floor(rng() * TOTAL_PARCELS);
    const t0 = process.hrtime.bigint();
    const obj = INDEX.get(pid) || [];
    const s = JSON.stringify(obj);
    const o = JSON.parse(s);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
    void o;
  }
  return samples.sort((a, b) => a - b);
}

// ─── Cold start / warm cache / invalidation ──────────────────────────────────
function benchCacheScenarios() {
  const results = {};
  // cold: build index fresh
  let t0 = process.hrtime.bigint();
  const coldIdx = (() => { const m = new Map(); for (const sp of DATA.subplots) { let a = m.get(sp.parentPlotId); if (!a) m.set(sp.parentPlotId, a = []); a.push(sp); } return m; })();
  results.coldIndexMs = Number(process.hrtime.bigint() - t0) / 1e6;
  // warm: repeated lookups
  const warmSamples = [];
  for (let i = 0; i < ITER; i++) { const pid = Math.floor(rng() * TOTAL_PARCELS); const t0 = process.hrtime.bigint(); coldIdx.get(pid); warmSamples.push(Number(process.hrtime.bigint() - t0) / 1e6); }
  results.warmLookupP50Ms = percentile(warmSamples.sort((a, b) => a - b), 0.50);
  // invalidation: clear and rebuild, measure
  t0 = process.hrtime.bigint();
  coldIdx.clear();
  for (const sp of DATA.subplots) { let a = coldIdx.get(sp.parentPlotId); if (!a) coldIdx.set(sp.parentPlotId, a = []); a.push(sp); }
  results.invalidateRebuildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  results.cacheEntryCount = coldIdx.size;
  return results;
}

// ─── Equivalence check ───────────────────────────────────────────────────────
let equivalent = true;
for (let p = 0; p < TOTAL_PARCELS; p++) {
  const a = JSON.stringify(INDEX.get(p) || []);
  // naive equivalent
  const b = JSON.stringify(DATA.subplots.filter(sp => sp.parentPlotId === p));
  if (a !== b) { equivalent = false; break; }
}

console.log("=== FAIR BENCHMARK (measured, equivalent workloads) ===");
console.log(`Dataset: parcels=${TOTAL_PARCELS} subplots=${DATA.subplots.length}, iterations=${ITER}`);
console.log("");console.log("stage,p50Ms,p95Ms,p99Ms");
const stages = [
  ["object_retrieval", benchRetrieval()],
  ["serialization", benchSerialize()],
  ["deserialization", benchDeserialize()],
  ["end_to_end", benchEndToEnd()],
];
const rows = stages.map(([name, s]) => `${name},${percentile(s, 0.50).toFixed(4)},${percentile(s, 0.95).toFixed(4)},${percentile(s, 0.99).toFixed(4)}`).join("\n");
console.log(rows);

const cache = benchCacheScenarios();
console.log("");console.log("cache_scenario,valueMs,entries");
console.log(`cold_index_build,${cache.coldIndexMs.toFixed(2)},-`);
console.log(`warm_lookup_p50,${cache.warmLookupP50Ms.toFixed(4)},${cache.cacheEntryCount}`);
console.log(`invalidate_rebuild,${cache.invalidateRebuildMs.toFixed(2)},${cache.cacheEntryCount}`);

console.log(`\nEquivalent results: ${equivalent ? "YES" : "NO"}`);

fs.writeFileSync("fair-benchmark-results.csv",
  "stage,p50Ms,p95Ms,p99Ms\n" + rows + "\n" +
  "cache_scenario,valueMs,entries\n" +
  `cold_index_build,${cache.coldIndexMs.toFixed(2)},-` + "\n" +
  `warm_lookup_p50,${cache.warmLookupP50Ms.toFixed(4)},${cache.cacheEntryCount}` + "\n" +
  `invalidate_rebuild,${cache.invalidateRebuildMs.toFixed(2)},${cache.cacheEntryCount}` + "\n");
console.log("\nWrote fair-benchmark-results.csv (measured).");
