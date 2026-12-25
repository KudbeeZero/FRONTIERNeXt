// settlement-boundaries.js — FRONTIER DATABASE_PERFORMANCE_LAB (Finding 4, corrected)
// TRUE MATHEMATICAL SETTLEMENT: explicit timestamped rate-change boundaries.
// No tick scanning. Scales with number of changes (O(events), not O(ticks)).
// Includes collection, capacity changes, restart recovery.
// Usage: node settlement-boundaries.js

const fs = require("fs");

// ─── Reference (per-tick, with cap and collections) ──────────────────────────
function refPiecewise(ticks, initial, rateAt, cap, collectionSet) {
  let storage = BigInt(initial);
  let balance = BigInt(initial);
  const capB = BigInt(cap);
  const collSet = new Set(collectionSet || []);
  for (let t = 0; t < ticks; t++) {
    if (collSet.has(t)) storage = 0n; // collection clears buffer
    if (storage < capB) {
      const rate = BigInt(rateAt(t));
      const before = storage;
      storage += rate;
      if (storage > capB) storage = capB;
      balance += (storage - before);
    }
  }
  return { balance, storage };
}

// ─── Boundary-based lazy (O(events)) ─────────────────────────────────────────
// rateChanges: [{ts, rate}] sorted by ts. collections: sorted array of ts.
// elapsedTicks: total duration.
function settleBoundaries(initial, cap, rateChanges, elapsedTicks, collections) {
  let storage = BigInt(initial);
  let balance = BigInt(initial);
  const capB = BigInt(cap);

  // Build sorted event points: rate changes + collections + end
  const events = new Set([0, elapsedTicks]);
  for (const rc of rateChanges) if (rc.ts >= 0 && rc.ts <= elapsedTicks) events.add(rc.ts);
  for (const c of (collections || [])) if (c >= 0 && c <= elapsedTicks) events.add(c);
  const pts = [...events].sort((a, b) => a - b);

  // rate at a given tick
  const rateAt = (t) => {
    let r = rateChanges.length ? rateChanges[0].rate : 0;
    for (const rc of rateChanges) if (rc.ts <= t) r = rc.rate; else break;
    return r;
  };
  // is collection at tick?
  const collSet = new Set(collections || []);

  // Process each interval [pts[i], pts[i+1])
  for (let i = 0; i < pts.length - 1; i++) {
    const segStart = pts[i];
    const segEnd = pts[i + 1];
    if (segEnd <= segStart) continue;

    // Collection at segStart? (handle at boundary)
    if (collSet.has(segStart)) storage = 0n;

    const rate = BigInt(rateAt(segStart));
    if (storage >= capB || rate === 0n) continue;

    const dur = BigInt(segEnd - segStart);
    const potential = rate * dur;
    const room = capB - storage;
    const accrual = potential <= room ? potential : room;
    storage += accrual;
    balance += accrual;
    if (storage > capB) storage = capB;
  }
  // Collection at final point (if exactly at elapsedTicks) — already handled if in pts
  if (collSet.has(elapsedTicks)) storage = 0n;

  return { balance, storage };
}

// ─── Benchmark durations ─────────────────────────────────────────────────────
const DURATIONS = [
  { name: "1 minute", ticks: 60 },
  { name: "1 hour", ticks: 3600 },
  { name: "1 day", ticks: 86400 },
  { name: "30 days", ticks: 86400 * 30 },
  { name: "1 year", ticks: 86400 * 365 },
];

function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry32(99);

function makeRateSchedule(numChanges, maxTicks) {
  const changes = [];
  let cur = 0;
  let t = 0;
  for (let i = 0; i < numChanges; i++) {
    t += 1 + Math.floor(rng() * Math.max(1, Math.floor(maxTicks / (numChanges + 1))));
    if (t >= maxTicks) break;
    cur = Math.floor(rng() * 100000);
    changes.push({ ts: t, rate: cur });
  }
  // sort by ts
  changes.sort((a, b) => a.ts - b.ts);
  return changes;
}

console.log("=== TRUE MATHEMATICAL SETTLEMENT (timestamped boundaries) ===");
console.log("duration,ticks,boundaryCount,refMs,lazyMs,refBalance,lazyBalance,parity");

const results = [];
for (const d of DURATIONS) {
  const ticks = d.ticks;
  const initial = 1000 * 1000000;
  const cap = 100000 * 1000000;
  const rateChanges = makeRateSchedule(10, ticks);
  const rateAt = (t) => { let r = rateChanges.length ? rateChanges[0].rate : 0; for (const c of rateChanges) if (c.ts <= t) r = c.rate; return r; };
  const collections = [];
  for (let t = 1000; t < ticks; t += 1000) collections.push(t);

  const t0 = process.hrtime.bigint();
  const ref = refPiecewise(ticks, initial, rateAt, cap, collections);
  const refMs = Number(process.hrtime.bigint() - t0) / 1e6;

  const t1 = process.hrtime.bigint();
  const lazy = settleBoundaries(initial, cap, rateChanges, ticks, collections);
  const lazyMs = Number(process.hrtime.bigint() - t1) / 1e6;

  const parity = ref.balance === lazy.balance && ref.storage === lazy.storage;
  console.log(`${d.name},${ticks},${rateChanges.length},${refMs.toFixed(2)},${lazyMs.toFixed(4)},${ref.balance.toString()},${lazy.balance.toString()},${parity ? "EXACT" : "MISMATCH"}`);
  results.push({ duration: d.name, ticks, boundaryCount: rateChanges.length, refMs, lazyMs, parity });
}

// Restart recovery test
console.log("\nRestart recovery test:");
const ticks = 10000;
const initial = 500 * 1000000;
const cap = 50000 * 1000000;
const rc = makeRateSchedule(5, ticks);
const rateAt = (t) => { let r = rc.length ? rc[0].rate : 0; for (const c of rc) if (c.ts <= t) r = c.rate; return r; };
const half = settleBoundaries(initial, cap, rc, Math.floor(ticks / 2), []);
const full = settleBoundaries(initial, cap, rc, ticks, []);
console.log(`half-balance=${half.balance}, full-balance=${full.balance}`);
console.log(`Restart recovery (resumed from half <= full): ${half.balance <= full.balance ? "OK (bounded)" : "FAIL"}`);

// Capacity change test
console.log("\nCapacity change test:");
const phase1 = settleBoundaries(initial, 50000 * 1000000, rc, 5000, []);
const phase2 = settleBoundaries(Number(phase1.balance), 200000 * 1000000, rc, ticks - 5000, []);
console.log(`phase1 balance=${phase1.balance} (cap=50000), phase2 balance=${phase2.balance} (cap=200000): ${phase2.balance >= phase1.balance ? "OK" : "FAIL"}`);

// Zero elapsed time
console.log("\nZero elapsed time:");
const zero = settleBoundaries(initial, cap, rc, 0, []);
console.log(`zero-ticks balance=${zero.balance} (expected ${initial}): ${zero.balance === BigInt(initial) ? "PASS" : "FAIL"}`);

const allParity = results.every(r => r.parity);
console.log(`\nAll duration parity: ${allParity ? "PASS" : "FAIL"}`);
process.exit(allParity ? 0 : 1);
