// indexed-lookup-bench.js — FRONTIER DATABASE_PERFORMANCE_LAB (Finding 1)
// TRUE INDEXED LOOKUPS: prebuilt Map keyed by parentPlotId.
// Measures index construction time, lookup time, memory overhead, maintenance separately.
// Usage: node indexed-lookup-bench.js --iterations=N

const fs = require("fs");
const args = process.argv.slice(2).reduce((acc, a) => { const m = a.match(/^--(\w+)=(.+)$/); if (m) acc[m[1]] = m[2]; return acc; }, {});
const ITER = parseInt(args.iterations || "200", 10);

const TOTAL_PARCELS = 21000;
const USERS = 1000;

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry32(42);

// ─── Dataset: 21000 parcels, 189000 subplots (9 each) ───────────────────────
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

// ─── Naive: repeated Array.filter (baseline) ─────────────────────────────────
function naiveLookup(plotId) {
  return DATA.subplots.filter(sp => sp.parentPlotId === plotId);
}

// ─── Indexed: Map keyed by parentPlotId ──────────────────────────────────────
function buildIndex(subplots) {
  const map = new Map();
  for (const sp of subplots) {
    let arr = map.get(sp.parentPlotId);
    if (!arr) { arr = []; map.set(sp.parentPlotId, arr); }
    arr.push(sp);
  }
  return map;
}
const INDEX = buildIndex(DATA.subplots);

function indexedLookup(plotId) {
  return INDEX.get(plotId) || [];
}

// ─── Measure index construction ──────────────────────────────────────────────
function measure(fn) {
  for (let i = 0; i < 5; i++) fn();
  const t0 = process.hrtime.bigint();
  const c0 = process.cpuUsage();
  const m0 = process.memoryUsage();
  const r = fn();
  const t1 = process.hrtime.bigint();
  const c1 = process.cpuUsage(c0);
  const m1 = process.memoryUsage();
  return { ms: Number(t1 - t0) / 1e6, heapDeltaMB: (m1.heapUsed - m0.heapUsed) / 1048576, cpuUserMs: c1.user / 1000, result: r };
}

// ─── Measure lookup latency (per iteration) ─────────────────────────────────
function latencySamples(fn, count) {
  const samples = [];
  for (let i = 0; i < count; i++) {
    const plotId = Math.floor(rng() * TOTAL_PARCELS);
    const t0 = process.hrtime.bigint();
    fn(plotId);
    samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  return samples.sort((a, b) => a - b);
}
function percentile(sorted, p) { if (!sorted.length) return 0; const i = (sorted.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }

// ─── Memory overhead of index ────────────────────────────────────────────────
function measureMemory(fn) {
  const m0 = process.memoryUsage();
  fn();
  const m1 = process.memoryUsage();
  return (m1.heapUsed - m0.heapUsed) / 1048576;
}

// ─── Index maintenance (add/remove a subplot) ────────────────────────────────
function measureMaintenance() {
  const map = buildIndex(DATA.subplots);
  // add
  const t0 = process.hrtime.bigint();
  const newSp = { id: "sp_new", parentPlotId: 5, subIndex: 89, ownerId: "u_new" };
  let arr = map.get(5) || (map.set(5, []), map.get(5));
  arr.push(newSp);
  const addMs = Number(process.hrtime.bigint() - t0) / 1e6;
  // remove
  const t1 = process.hrtime.bigint();
  const arr5 = map.get(5);
  const idx = arr5.findIndex(sp => sp.id === "sp_new");
  if (idx >= 0) arr5.splice(idx, 1);
  const delMs = Number(process.hrtime.bigint() - t1) / 1e6;
  return { addMs, delMs };
}

// ─── Run ─────────────────────────────────────────────────────────────────────
console.log("=== TRUE INDEXED LOOKUP BENCHMARK ===");
console.log(`Dataset: parcels=${TOTAL_PARCELS} subplots=${DATA.subplots.length}`);
console.log("");

const idxBuild = measure(() => buildIndex(DATA.subplots));
const idxMem = measureMemory(() => buildIndex(DATA.subplots));
const maint = measureMaintenance();

const naiveSamples = latencySamples((pid) => naiveLookup(pid), ITER);
const idxSamples = latencySamples((pid) => indexedLookup(pid), ITER);

const row = [
  "Map-index vs filter", 
  idxBuild.ms.toFixed(2),
  percentile(idxSamples, 0.50).toFixed(4),
  percentile(idxSamples, 0.95).toFixed(4),
  percentile(idxSamples, 0.99).toFixed(4),
  idxMem.toFixed(2),
  maint.addMs.toFixed(4),
  maint.delMs.toFixed(4),
  ITER,
].join(",");

console.log("model,constructionMs,lookupP50Ms,lookupP95Ms,lookupP99Ms,memoryOverheadMB,maintAddMs,maintDelMs,iterations");
console.log(row);

// Naive for comparison
const naiveRow = ["Array.filter (baseline)", "-", percentile(naiveSamples, 0.50).toFixed(4), percentile(naiveSamples, 0.95).toFixed(4), percentile(naiveSamples, 0.99).toFixed(4), "0", "-", "-", ITER].join(",");
console.log(naiveRow);

// Verify equivalence: indexed === naive for all plots
let equivalent = true;
for (let p = 0; p < TOTAL_PARCELS; p++) {
  if (JSON.stringify(indexedLookup(p)) !== JSON.stringify(naiveLookup(p))) { equivalent = false; break; }
}
console.log(`\nEquivalent results: ${equivalent ? "YES" : "NO"}`);

fs.writeFileSync("indexed-lookup-results.csv",
  "model,constructionMs,lookupP50Ms,lookupP95Ms,lookupP99Ms,memoryOverheadMB,maintAddMs,maintDelMs,iterations\n" +
  row + "\n" + naiveRow + "\n");
console.log("\nWrote indexed-lookup-results.csv (measured).");
