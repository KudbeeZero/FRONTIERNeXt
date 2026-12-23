/**
 * Wave 1 regression tests (Claude, failing-first). Each test states the CORRECT behaviour and runs against:
 *   IMPL=current   — today's game: REAL code imported from FRONTIER_SRC where it is pure (battle resolver,
 *                    client battle planner); for logic inside database transactions, a TRANSCRIPTION of
 *                    main c1dae3d with file:line (marked "transcribed").
 *   IMPL=candidate — candidate/modifiers.ts with PROPOSED_RULES.
 * Run:  FRONTIER_SRC=<path to artifacts/frontier-al> IMPL=current|candidate tsx --test wave1.regression.test.ts
 * Expected: current FAILS the defect tests; candidate PASSES all. Parity tests must pass for both.
 */
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as M from "./modifiers.ts";

const SRC = process.env.FRONTIER_SRC;
if (!SRC) throw new Error("set FRONTIER_SRC to an artifacts/frontier-al source tree");
const IMPL = process.env.IMPL === "current" ? "current" : "candidate";
const real = async (rel: string) => import(pathToFileURL(path.join(SRC, rel)).href);
const resolve = await real("server/engine/battle/resolve.ts");
const planner = await real("client/src/lib/battlePlanner.ts");
const MIN = 60_000, T0 = 1_800_000_000_000;

// ── Implementation adapters ───────────────────────────────────────────────────────────
interface Impl {
  /** Multiplier after `times` sabotages while active, then expiry (and any cleanup). */
  sabotageThenExpire(ym: number, times: number): number;
  /** Mining multiplier applied while sabotaged `times`. */
  sabotageActiveFactor(times: number): number;
  /** Defence level after `times` EMPs while active, then expiry. */
  empThenExpire(def: number, times: number): number;
  /** Data Centre yield contribution at a level reached by upgrading 1→level. */
  dataCentre(level: number): number;
  /** Forecast win chance (0..1) shown to the player. */
  forecastWin(atk: M.AttackFacts, plot: M.PlotFacts): number;
  /** Forecast defender power shown to the player. */
  forecastDefence(atk: M.AttackFacts, plot: M.PlotFacts): number;
  /** Siege splash: ids hit among `parcels` (ordered as the DB returns them). */
  siegeSplash(target: { lat: number; lng: number }, parcels: { id: string; lat: number; lng: number; ownerId: string }[], attackerId: string): string[];
}

const sphereDistance = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const current: Impl = {
  // transcribed: db.ts:1782 (apply) and util/debuffCleanup.ts:51-55 (restore on expiry, one restore per row)
  sabotageThenExpire: (ym, times) => { let v = ym; for (let i = 0; i < times; i++) v = Math.max(0.1, v * 0.5); return Math.min(v * 2, 2.0); },
  sabotageActiveFactor: (times) => Math.pow(0.5, times),
  // transcribed: db.ts:1759 (apply) and util/debuffCleanup.ts:40-44 (restore)
  empThenExpire: (def, times) => { let v = def; for (let i = 0; i < times; i++) v = Math.max(1, v - 2); return Math.min(v + 2, 10); },
  // transcribed: db.ts:1376 applies 0.05×level at every level-up
  dataCentre: (level) => { let s = 0; for (let l = 1; l <= level; l++) s += 0.05 * l; return s; },
  // REAL client code: client/src/lib/battlePlanner.ts:265-287
  forecastWin: (atk, plot) => planner.projectWinChance({ troops: atk.troops, extraIron: atk.iron, extraFuel: atk.fuel, extraCrystal: atk.crystal, commanderAttackBonus: atk.commanderAttackBonus, targetDefenseLevel: storedDefence(plot), targetBiome: plot.biome }) / 100,
  forecastDefence: (atk, plot) => planner.computePlannedPowers({ troops: atk.troops, extraIron: atk.iron, extraFuel: atk.fuel, extraCrystal: atk.crystal, commanderAttackBonus: atk.commanderAttackBonus, targetDefenseLevel: storedDefence(plot), targetBiome: plot.biome }).defenderPower,
  // transcribed: db.ts:1764-1777 (first 500 enemy-owned rows, no location filter, then distance < 0.04)
  siegeSplash: (t, parcels, attackerId) => parcels.filter((p) => p.ownerId !== attackerId).slice(0, 500).filter((p) => sphereDistance(t.lat, t.lng, p.lat, p.lng) < 0.04).slice(0, 3).map((p) => p.id),
};

const R = M.PROPOSED_RULES;
const plotWith = (extra: Partial<M.PlotFacts> = {}): M.PlotFacts => ({ biome: "mountain", richness: 72, yieldUpgrades: 0, baseDefenceLevel: 1, improvements: [], effects: [], ...extra });
const candidate: Impl = {
  sabotageThenExpire: (ym, times) => {
    // Migrate the legacy plot through the evidence-based repair, then sabotage it `times` and let every timer expire.
    const { facts } = M.deriveFactsFromLegacy({ yieldMultiplier: ym, defenseLevel: 1, storageCapacity: 800, improvements: [] }, T0);
    let effects: M.TimedEffect[] = [];
    for (let i = 0; i < times; i++) effects = M.applyEffect(effects, { kind: "sabotage", startsAt: T0 + i * MIN, expiresAt: T0 + i * MIN + 30 * MIN }, T0 + i * MIN, R.sabotage.stacking);
    const plot = plotWith({ ...facts, effects });
    const after = T0 + 2 * 60 * MIN;
    assert.equal(M.miningYield(plot, {}, after, R).iron.steps.some((s) => s.id === "sabotage"), false);
    return M.investmentMultiplier(plot, R).total;
  },
  sabotageActiveFactor: (times) => {
    let effects: M.TimedEffect[] = [];
    for (let i = 0; i < times; i++) effects = M.applyEffect(effects, { kind: "sabotage", startsAt: T0, expiresAt: T0 + 30 * MIN }, T0, R.sabotage.stacking);
    const on = M.miningYield(plotWith({ effects, richness: 100, biome: "plains" }), {}, T0 + MIN, R).iron.steps.find((s) => s.id === "sabotage");
    return on ? on.value : 1;
  },
  empThenExpire: (def, times) => {
    let effects: M.TimedEffect[] = [];
    for (let i = 0; i < times; i++) effects = M.applyEffect(effects, { kind: "emp", startsAt: T0 + i * MIN, expiresAt: T0 + i * MIN + 10 * MIN }, T0 + i * MIN, R.emp.stacking);
    return M.defenceLevel(plotWith({ baseDefenceLevel: def, effects }), T0 + 60 * MIN, R).total;
  },
  dataCentre: (level) => M.dataCentreContribution(level, R.dataCentre),
  forecastWin: (atk, plot) => { const p = M.battlePowers(atk, { plot }, T0, M.CURRENT_RULES); return M.winProbability(p.attack.total, p.defence.total); },
  forecastDefence: (atk, plot) => M.battlePowers(atk, { plot }, T0, M.CURRENT_RULES).defence.total,
  siegeSplash: (t, parcels, attackerId) => parcels.filter((p) => p.ownerId !== attackerId)
    .map((p) => ({ p, d: sphereDistance(t.lat, t.lng, p.lat, p.lng) })).filter((x) => x.d < 0.04)
    .sort((a, b) => a.d - b.d || (a.p.id < b.p.id ? -1 : 1)).slice(0, 3).map((x) => x.p.id),
};
const impl = IMPL === "current" ? current : candidate;

/** What the database stores today for a plot: base + structure levels (db.ts:1372-1374). */
function storedDefence(plot: M.PlotFacts) { return plot.baseDefenceLevel + plot.improvements.reduce((s, i) => s + (M.STRUCTURE_DEFENCE_LEVELS[i.type] ?? 0) * i.level, 0); }
/** The REAL server's defender power for the same plot (resolve.ts:55-60). */
function serverDefence(plot: M.PlotFacts) {
  return resolve.resolveBattle({ troopsCommitted: 1, resourcesBurned: { iron: 0, fuel: 0 }, commanderBonus: 0, moraleDebuffActive: false, biome: plot.biome, defenseLevel: storedDefence(plot), improvements: plot.improvements, orbitalHazardActive: false, randomSeed: 1 }).defenderPower;
}
/** The REAL server's win rate, measured over 4,000 seeds through resolveBattleFromPowers. */
function serverWinRate(attack: number, defence: number) {
  let w = 0; for (let s = 1; s <= 4000; s++) if (resolve.resolveBattleFromPowers(attack, defence, s).winner === "attacker") w++; return w / 4000;
}

const targets: [string, M.PlotFacts][] = [
  ["plains d3", plotWith({ biome: "plains", baseDefenceLevel: 3 })],
  ["volcanic d2 + turret L2", plotWith({ biome: "volcanic", baseDefenceLevel: 2, improvements: [{ type: "turret", level: 2 }] })],
  ["swamp d4 + shield L1", plotWith({ biome: "swamp", baseDefenceLevel: 4, improvements: [{ type: "shield_gen", level: 1 }] })],
  ["mountain d2 + fortress + turret L3", plotWith({ biome: "mountain", baseDefenceLevel: 2, improvements: [{ type: "fortress", level: 1 }, { type: "turret", level: 3 }] })],
];
const forces: [string, number][] = [["weak", 0.6], ["near-equal (−5%)", 0.95], ["near-equal (+5%)", 1.05], ["equal +10%", 1.1], ["overwhelming", 1.6]];

// ── Parity: the candidate engine reproduces the REAL server under CURRENT_RULES (must pass for both) ─────────
test("parity: candidate CURRENT_RULES defender power equals the real server resolver", () => {
  for (const [, plot] of targets) assert.equal(M.battlePowers({ troops: 1, iron: 0, fuel: 0, crystal: 0, commanderAttackBonus: 0, moraleDebuffActive: false }, { plot }, T0, M.CURRENT_RULES).defence.total, serverDefence(plot));
});
test("parity: exact win probability matches the real server over 4,000 seeds (±2.5 points)", () => {
  for (const [a, d] of [[100, 60], [100, 95], [100, 100], [100, 105], [100, 112]]) assert.ok(Math.abs(M.winProbability(a, d) - serverWinRate(a, d)) < 0.025, `${a} vs ${d}`);
});

// ── Defects ──────────────────────────────────────────────────────────────────────────────
test("battle forecast: defender power shown equals the server's", () => {
  for (const [name, plot] of targets) {
    const atk = { troops: 10, iron: 0, fuel: 0, crystal: 0, commanderAttackBonus: 0, moraleDebuffActive: false };
    assert.ok(Math.abs(impl.forecastDefence(atk, plot) - serverDefence(plot)) < 1e-9, `${name}: forecast ${impl.forecastDefence(atk, plot)} vs server ${serverDefence(plot)}`);
  }
});
test("battle forecast: win chance within 5 points of the server for weak, equal and overwhelming forces", () => {
  for (const [tname, plot] of targets) for (const [fname, ratio] of forces) {
    const d = serverDefence(plot), troops = Math.max(1, Math.round((d * ratio) / 10));
    const atk = { troops, iron: 0, fuel: 0, crystal: 0, commanderAttackBonus: 0, moraleDebuffActive: false };
    const server = serverWinRate(troops * 10, d), shown = impl.forecastWin(atk, plot);
    assert.ok(Math.abs(shown - server) <= 0.05, `${tname}, ${fname}: shown ${(shown * 100).toFixed(0)}% vs server ${(server * 100).toFixed(0)}%`);
  }
});
test("sabotage: upgrades survive expiry (multipliers 1.0 to 3.0)", () => {
  for (const ym of [1.0, 1.4, 2.0, 2.4, 3.0]) assert.ok(Math.abs(impl.sabotageThenExpire(ym, 1) - ym) < 1e-9, `×${ym} → ${impl.sabotageThenExpire(ym, 1)}`);
});
test("sabotage: repeated sabotage cannot permanently compound", () => {
  for (const times of [2, 3]) assert.ok(Math.abs(impl.sabotageThenExpire(1.0, times) - 1.0) < 1e-9, `${times}× → ${impl.sabotageThenExpire(1.0, times)}`);
});
test("sabotage: reapplication refreshes (one ×0.5 while active, never ×0.25)", () => {
  assert.equal(impl.sabotageActiveFactor(2), 0.5);
});
test("EMP: defence levels 1-10 return exactly to their base after expiry", () => {
  for (let d = 1; d <= 10; d++) assert.equal(impl.empThenExpire(d, 1), d, `defence ${d}`);
});
test("EMP: repeated and overlapping EMP leave the base unchanged after expiry", () => {
  for (const [d, n] of [[5, 2], [3, 3], [10, 4]]) assert.equal(impl.empThenExpire(d, n), d, `defence ${d}, ${n} EMPs`);
});
test("Data Centre: level 3 contributes exactly the advertised +15%", () => {
  assert.ok(Math.abs(impl.dataCentre(3) - 0.15) < 1e-9, `L3 = +${(impl.dataCentre(3) * 100).toFixed(0)}%`);
  assert.ok(Math.abs(impl.dataCentre(1) - 0.05) < 1e-9);
});
test("siege splash: hits the nearest enemy plots even when they are not in the first 500 rows", () => {
  const far = Array.from({ length: 600 }, (_, i) => ({ id: `far${i}`, lat: 60 + (i % 10), lng: 100 + i / 10, ownerId: "rival" }));
  const near = [{ id: "near1", lat: 10.01, lng: 20.01, ownerId: "rival" }, { id: "near2", lat: 10.02, lng: 19.99, ownerId: "rival" }];
  assert.deepEqual(impl.siegeSplash({ lat: 10, lng: 20 }, [...far, ...near], "me").sort(), ["near1", "near2"]);
});

// ── Candidate-only properties ─────────────────────────────────────────────────────────────
if (IMPL === "candidate") {
  test("timers survive a restart: facts round-trip through JSON give identical results", () => {
    const plot = plotWith({ yieldUpgrades: 3, improvements: [{ type: "data_centre", level: 2 }], effects: [{ kind: "sabotage", startsAt: T0, expiresAt: T0 + 30 * MIN }] });
    const restarted = JSON.parse(JSON.stringify(plot));
    for (const t of [T0 + MIN, T0 + 29 * MIN, T0 + 31 * MIN]) assert.deepEqual(M.miningYield(restarted, {}, t, R), M.miningYield(plot, {}, t, R));
  });
  test("expired effects do not reduce production", () => {
    const plot = plotWith({ effects: [{ kind: "sabotage", startsAt: T0, expiresAt: T0 + 30 * MIN }] });
    assert.deepEqual(M.miningYield(plot, {}, T0 + 30 * MIN, R).iron.total, M.miningYield(plotWith(), {}, T0, R).iron.total);
  });
  test("preview equals actual: the breakdown total is the amount mined", () => {
    const y = M.miningYield(plotWith({ yieldUpgrades: 2 }), { satelliteExpiresAt: [T0 + 10 * MIN] }, T0, R);
    assert.equal(y.iron.total, y.iron.steps[y.iron.steps.length - 1].after);
  });
  test("caps: five yield upgrades maximum, investment ≤ ×2.5, combined ≤ ×4", () => {
    assert.equal(M.investmentMultiplier(plotWith({ yieldUpgrades: 9 }), R).total, 2.0);
    assert.equal(M.investmentMultiplier(plotWith({ yieldUpgrades: 5, improvements: [{ type: "data_centre", level: 3 }] }), R).total, 2.15);
    const max = M.miningYield(plotWith({ biome: "plains", richness: 100, grandfatheredInvestment: 6 }), { satelliteExpiresAt: [T0 + MIN] }, T0, R).iron;
    assert.equal(max.total, 80); // 20 × 4
  });
  test("existing investment above the cap is preserved, not destroyed", () => {
    assert.equal(M.investmentMultiplier(plotWith({ yieldUpgrades: 5, grandfatheredInvestment: 3.0 }), R).total, 3.0);
  });
  test("turrets, shields and fortresses contribute exactly once", () => {
    const plot = plotWith({ biome: "plains", baseDefenceLevel: 2, improvements: [{ type: "turret", level: 2 }] });
    assert.equal(M.battlePowers({ troops: 1, iron: 0, fuel: 0, crystal: 0, commanderAttackBonus: 0, moraleDebuffActive: false }, { plot }, T0, R).defence.total, (2 + 6) * 15);
  });
  test("legacy repair: an active sabotage is restored to the base and kept as a timer", () => {
    const r = M.deriveFactsFromLegacy({ yieldMultiplier: 0.7, defenseLevel: 1, storageCapacity: 800, improvements: [], sabotageDebuffUntil: T0 + 10 * MIN }, T0);
    assert.equal(r.facts.yieldUpgrades, 2); assert.equal(r.effects[0].kind, "sabotage"); assert.equal(r.needsReview, false);
  });
  test("legacy repair: a multiplier damaged by the old restore is flagged for evidence, not guessed", () => {
    const r = M.deriveFactsFromLegacy({ yieldMultiplier: 0.5, defenseLevel: 1, storageCapacity: 800, improvements: [] }, T0);
    assert.equal(r.needsReview, true);
  });
}
