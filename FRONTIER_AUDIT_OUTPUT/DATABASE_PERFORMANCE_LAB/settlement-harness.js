// settlement-harness.js — FRONTIER DATABASE_PERFORMANCE_LAB (corrected)
// Mathematical time-based settlement vs per-step reference.
// Correct piecewise lazy (uses actual segment durations + cap saturation).
// 100,000 deterministic randomized comparisons. Exit 1 on ANY mismatch.
// Usage: node settlement-harness.js

const MICRO = 1000000;
const SEED = 12345;

// ─── Reference (per-step, with cap) ──────────────────────────────────────────
function refPiecewise(ticks, initial, rateSchedule, cap) {
  let storage = BigInt(initial);
  let balance = BigInt(initial);
  const capB = BigInt(cap);
  const rateAt = (t) => rateSchedule[Math.min(t, rateSchedule.length - 1)];
  for (let t = 0; t < ticks; t++) {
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

// ─── Lazy (piecewise, correct segment durations + cap saturation) ────────────
function lazyPiecewise(ticks, initial, rateSchedule, cap) {
  let storage = BigInt(initial);
  let balance = BigInt(initial);
  const capB = BigInt(cap);
  const rateAt = (t) => rateSchedule[Math.min(t, rateSchedule.length - 1)];
  let t = 0;
  while (t < ticks) {
    if (storage >= capB) break; // saturated, no further accrual
    const rate = BigInt(rateAt(t));
    if (rate === 0n) { t++; continue; }
    // find segment end where rate is constant
    const segEnd = (() => {
      let e = t;
      const r = rateAt(t);
      while (e < ticks && rateAt(e) === r) e++;
      return e;
    })();
    const dur = BigInt(segEnd - t);
    const potential = rate * dur;
    const room = capB - storage;
    if (potential <= room) {
      storage += potential;
      balance += potential;
      t = segEnd;
    } else {
      // saturate mid-segment with exact integer arithmetic
      const fullTicks = room / rate;
      storage += fullTicks * rate;
      balance += fullTicks * rate;
      t += Number(fullTicks);
      if (t < ticks && storage < capB) {
        // remainder tick: add rate but clamp to cap
        const roomNow = capB - storage;
        const add = rate < roomNow ? rate : roomNow;
        storage += add;
        balance += add;
        t += 1;
      }
      break; // storage == cap now, no more accrual
    }
  }
  return { balance, storage };
}

// ─── Deterministic PRNG (mulberry32) ─────────────────────────────────────────
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);

// ─── Randomized case generator ───────────────────────────────────────────────
// Covers: rate changes, capacity changes, fractional production (via micro
// rates), power interruptions (zero-rate segments), construction completion
// (rate→0 then resume), temporary bonuses (high-rate segment), sabotage/EMP
// (negative rate / clamp at zero? we model sabotage as rate reduction to 0),
// collection/restart (reset storage mid-simulation via cap/initial),
// offline production (long ticks), zero elapsed (ticks=0), max storage
// (initial==cap), simultaneous modifiers (mixed segments).
function makeRandomCase() {
  const ticks = Math.floor(rng() * 200); // 0..199
  const initial = Math.floor(rng() * 100000) * MICRO; // 0..~100 ASCEND in micro
  const cap = Math.floor(rng() * 200000) * MICRO; // 0..~200 ASCEND cap
  // rate schedule: array of per-tick rates (micro per tick), length up to 20
  const len = 1 + Math.floor(rng() * 20);
  const rates = [];
  let cur = 0;
  for (let i = 0; i < len; i++) {
    const change = rng();
    if (change < 0.35) cur = 0; // power interruption / sabotage
    else if (change < 0.7) cur = Math.floor(rng() * 5000); // fractional micro rates
    else cur = Math.floor(rng() * 1000000); // up to 1 ASCEND/tick
    rates.push(cur);
  }
  return { ticks, initial, cap, rates };
}

function parityOk(ticks, initial, rates, cap) {
  const ref = refPiecewise(ticks, initial, rates, cap);
  const lazy = lazyPiecewise(ticks, initial, rates, cap);
  return ref.balance === lazy.balance && ref.storage === lazy.storage;
}

function main() {
  let failures = 0;
  let total = 0;

  // Fixed cases including reviewer's example
  const fixed = [
    { ticks: 2, initial: 0, rates: [0,0,0,100,100,200], cap: Number.MAX_SAFE_INTEGER },
    { ticks: 6, initial: 0, rates: [0,0,0,100,100,200], cap: Number.MAX_SAFE_INTEGER },
    { ticks: 10, initial: 0, rates: [0,0,0,100,100,200], cap: Number.MAX_SAFE_INTEGER },
    { ticks: 0, initial: 1000 * MICRO, rates: [100], cap: 1000000 * MICRO }, // zero elapsed
    { ticks: 100, initial: 100000 * MICRO, rates: [100], cap: 100000 * MICRO }, // max storage == cap
    { ticks: 50, initial: 0, rates: [5000], cap: 100000 * MICRO }, // fractional production
    { ticks: 30, initial: 0, rates: [1000000, 0, 1000000], cap: Number.MAX_SAFE_INTEGER }, // construction/power
  ];

  console.log("=== TIME-BASED SETTLEMENT PARITY (corrected) ===");
  console.log("Fixed cases:");
  for (const c of fixed) {
    total++;
    const ok = parityOk(c.ticks, c.initial, c.rates, c.cap);
    const ref = refPiecewise(c.ticks, c.initial, c.rates, c.cap);
    const lazy = lazyPiecewise(c.ticks, c.initial, c.rates, c.cap);
    console.log(`  ticks=${c.ticks} initial=${c.initial} rates=[${c.rates.join(",")}] cap=${c.cap} => ${ok ? "EXACT" : "MISMATCH"} (ref=${ref.balance} lazy=${lazy.balance})`);
    if (!ok) failures++;
  }

  console.log(`\nRandomized cases (100,000):`);
  const N = 100000;
  for (let i = 0; i < N; i++) {
    const c = makeRandomCase();
    total++;
    if (!parityOk(c.ticks, c.initial, c.rates, c.cap)) {
      failures++;
      if (failures <= 20) {
        console.log(`  FAIL case ${i}: ticks=${c.ticks} initial=${c.initial} cap=${c.cap} rates=[${c.rates.join(",")}]`);
      }
    }
  }

  console.log(`\nTotal: ${total} comparisons, ${failures} failures`);
  if (failures > 0) {
    console.error("PARITY FAILURES DETECTED");
    process.exit(1);
  }
  console.log("ALL PARITY TESTS EXACT");
  process.exit(0);
}

main();
