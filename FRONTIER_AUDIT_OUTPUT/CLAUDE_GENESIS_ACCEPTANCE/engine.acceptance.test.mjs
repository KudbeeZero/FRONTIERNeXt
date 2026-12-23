// Independent acceptance tests for Codex's authoritative Commander DNA engine (unit A).
// Written by Claude as reviewer. Imports the engine unchanged; synthetic seeds only.
// Run: node --test FRONTIER_AUDIT_OUTPUT/CLAUDE_GENESIS_ACCEPTANCE/
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
// GENESIS_ENGINE: path to the engine under test (default: Codex prototype). Point it at the integrated shared/commanderGenesis.ts.
const engine = await import(process.env.GENESIS_ENGINE ? pathToFileURL(process.env.GENESIS_ENGINE).href : "../CODEX_GENESIS/genesis_math.ts");

const { ARCHETYPES, BASE_PROFILES, TRAIT_ORDER, GENESIS_BUDGET, TRAIT_MIN, TRAIT_MAX } = engine;
const seed = (label) => createHash("sha256").update(`claude-acceptance:${label}`).digest(); // 32 synthetic bytes
const sum = (dna) => dna.reduce((a, b) => a + b, 0);

test("exactly five canonical archetypes and ten traits in a fixed order", () => {
  assert.deepEqual([...ARCHETYPES], ["sentinel", "phantom", "reaper", "architect", "diplomat"]);
  assert.deepEqual([...TRAIT_ORDER], ["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"]);
  assert.equal(GENESIS_BUDGET, 500);
  assert.equal(TRAIT_MIN, 10);
  assert.equal(TRAIT_MAX, 90);
});

test("every archetype template totals exactly 500 and stays within 10-90", () => {
  for (const a of ARCHETYPES) {
    assert.equal(sum(BASE_PROFILES[a]), 500, a);
    for (const v of BASE_PROFILES[a]) assert.ok(v >= 10 && v <= 90, a);
  }
});

test("10,000 synthetic generations: 500 total, bounds, within 3 of the template, deterministic", () => {
  for (const a of ARCHETYPES) {
    for (let i = 0; i < 2000; i++) {
      const s = seed(`${a}:${i}`);
      const dna = engine.generateDna(s, a);
      assert.equal(sum(dna), 500);
      dna.forEach((v, t) => {
        assert.ok(v >= 10 && v <= 90);
        assert.ok(Math.abs(v - BASE_PROFILES[a][t]) <= 3, `${a} trait ${t}`);
      });
      assert.deepEqual([...engine.generateDna(s, a)], [...dna]); // same seed, same DNA
    }
  }
});

test("different seeds give varied Commanders within an archetype", () => {
  const distinct = new Set(Array.from({ length: 500 }, (_, i) => engine.generateDna(seed(`var:${i}`), "reaper").join(",")));
  assert.ok(distinct.size > 100, `only ${distinct.size} distinct profiles`);
});

test("Guardian is a legacy alias for Sentinel: identical DNA for the same seed, any casing or spacing", () => {
  for (let i = 0; i < 50; i++) {
    const s = seed(`guardian:${i}`);
    const sentinel = engine.generateDna(s, "sentinel").join(",");
    for (const alias of ["Guardian", "guardian", "  GUARDIAN "]) assert.equal(engine.generateDna(s, alias).join(","), sentinel);
  }
  assert.equal(engine.canonicalArchetype("Guardian"), "sentinel");
});

test("battle tiers are not archetypes and unknown doctrines are rejected", () => {
  for (const bad of ["conqueror", "", "sentinel2", "warlord"]) assert.throws(() => engine.generateDna(seed("x"), bad));
  assert.throws(() => engine.generateDna(seed("x"), 42));
});

test("only a 32-byte server seed is accepted", () => {
  assert.throws(() => engine.generateDna(new Uint8Array(31), "phantom"));
  assert.throws(() => engine.generateDna(new Uint8Array(33), "phantom"));
  assert.throws(() => engine.generateDna("00".repeat(32), "phantom"));
});

test("validation rejects wrong totals, lengths, fractions and out-of-range traits", () => {
  const good = [...BASE_PROFILES.sentinel];
  assert.doesNotThrow(() => engine.validateDna(good));
  assert.throws(() => engine.validateDna(good.slice(0, 9)));
  assert.throws(() => engine.validateDna([...good, 0]));
  assert.throws(() => engine.validateDna(good.map((v, i) => (i === 0 ? v + 1 : v))));
  assert.throws(() => engine.validateDna(good.map((v, i) => (i === 0 ? v + 0.5 : i === 1 ? v - 0.5 : v))));
  const low = [...good]; low[9] = 9; low[0] += 29; assert.throws(() => engine.validateDna(low));
  const high = [...good]; high[0] = 91; high[2] -= 41; assert.throws(() => engine.validateDna(high));
});

test("evolution is zero-sum and capped: 2 points per trait per month, 5 per prestige window", () => {
  const dna = [...BASE_PROFILES.architect];
  assert.equal(sum(engine.applyMonthlyEvolution(dna, { INT: 2, AGG: -2 })), 500);
  assert.throws(() => engine.applyMonthlyEvolution(dna, { INT: 3, AGG: -3 }));
  assert.throws(() => engine.applyMonthlyEvolution(dna, { INT: 2 }));
  assert.throws(() => engine.applyMonthlyEvolution(dna, { INT: 1, AGG: -1 }, { INT: 2 }));
  assert.throws(() => engine.applyMonthlyEvolution(dna, { INT: 1, AGG: -1 }, {}, { INT: 5 }));
});

test("modifier curve is zero at 50, symmetric, monotone, diminishing and bounded to +/-800 bp", () => {
  assert.equal(engine.modifierBasisPoints(50), 0);
  let last = -Infinity, lastStep = Infinity;
  for (let s = 10; s <= 90; s++) {
    const m = engine.modifierBasisPoints(s);
    assert.ok(m >= -800 && m <= 800);
    assert.equal(m + engine.modifierBasisPoints(100 - s), 0); // symmetric (avoids the 0 vs -0 distinction)
    assert.ok(m >= last); last = m;
  }
  for (let s = 60; s <= 90; s += 10) {
    const step = engine.modifierBasisPoints(s) - engine.modifierBasisPoints(s - 10);
    assert.ok(step < lastStep); lastStep = step;
  }
  assert.equal(engine.modifierBasisPoints(90), 800);
});
