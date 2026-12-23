// Authoritative calculation tests. REAL server resolver, real client planner and real shared tables are imported from FRONTIER_SRC
// (a main snapshot) — nothing is transcribed.   FRONTIER_SRC=<artifacts/frontier-al of main> tsx --test calc.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as C from "./calc.ts";

const SRC = process.env.FRONTIER_SRC; if (!SRC) throw new Error("set FRONTIER_SRC");
const real = (rel: string) => import(pathToFileURL(path.join(SRC, rel)).href);
const { resolveBattle, resolveBattleFromPowers } = await real("server/engine/battle/resolve.ts");
const { hashSeed: realHash } = await real("server/engine/battle/random.ts");
const planner = await real("client/src/lib/battlePlanner.ts");
const schema = await real("shared/schema.ts");
const tuning = await real("server/engine/battle/tuning.ts");

let s = 20261223; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const BIOMES = Object.keys(C.K.biome); const STRUCT = ["turret", "shield_gen", "fortress", "radar", "storage_depot", "mine"];
function randomCase() {
  const improvements = STRUCT.filter(() => rnd() < 0.35).map((type) => ({ type, level: ri(1, 3) }));
  const att: C.AttackerFacts = { playerId: "a", commander: rnd() < 0.7 ? { id: "c1", attackBonus: ri(0, 60), defenseBonus: ri(0, 40) } : null,
    commit: { troops: ri(1, 40), iron: ri(0, 200), fuel: ri(0, 200), crystal: ri(0, 50) }, moraleDebuffActive: rnd() < 0.3 };
  const def: C.DefenderFacts = { playerId: "d", commander: rnd() < 0.5 ? { id: "c2", attackBonus: 10, defenseBonus: ri(0, 40) } : null,
    plot: { plotId: 1, biome: BIOMES[ri(0, BIOMES.length - 1)], baseDefenceLevel: ri(1, 10), improvements, effects: [] } };
  return { att, def };
}
/** The exact EngineBattleInput the live path builds (profileAdapter.ts buildLegacyBattleInput), from the same facts. */
function realInput(att: C.AttackerFacts, def: C.DefenderFacts, storedLevel: number, seed: number) {
  const radarMod = def.plot.improvements.some((i) => i.type === "radar") ? 0.9 : 1.0;
  return { battleId: "b", attackerId: "a", defenderId: "d", plotId: 1,
    troopsCommitted: att.commit.troops * radarMod, resourcesBurned: { iron: att.commit.iron * radarMod, fuel: att.commit.fuel * radarMod },
    commanderBonus: ((att.commander?.attackBonus ?? 0) + att.commit.crystal * tuning.CRYSTAL_POWER_FACTOR) * radarMod,
    moraleDebuffActive: att.moraleDebuffActive, defenseLevel: storedLevel, biome: def.plot.biome,
    improvements: def.plot.improvements.filter((i) => ["turret", "shield_gen", "fortress"].includes(i.type)), orbitalHazardActive: false, randomSeed: seed };
}

test("seed, RNG and resolution are identical to the real server (so historical battles replay exactly)", () => {
  for (let i = 0; i < 2000; i++) { const id = `b${i}-${ri(0, 1e6)}`, ts = ri(1e12, 2e12); assert.equal(C.hashSeed(id, ts), realHash(id, ts)); }
  for (let i = 0; i < 5000; i++) {
    const A = rnd() * 400 + 1, D = rnd() * 400 + 1, seed = ri(0, 2 ** 31 - 1);
    const mine = C.resolveFromPowers(A, D, seed), theirs = resolveBattleFromPowers(A, D, seed);
    assert.equal(mine.outcome, theirs.outcome); assert.equal(mine.randFactor, theirs.randFactor); assert.ok(Math.abs(mine.adjustedAttack - theirs.attackerPower) < 1e-9);
  }
});

test("legacy-v1 reproduces the REAL resolver on 4,000 random battles: same attacker power, defender power, random factor and outcome", () => {
  let wins = 0;
  for (let i = 0; i < 4000; i++) {
    const { att, def } = randomCase(), seed = ri(0, 2 ** 31 - 1), now = 1e12;
    const calc = C.computeBattle(att, def, now, C.LEGACY_V1);
    const real = resolveBattle(realInput(att, def, calc.defenceLevel.total, seed));
    const mine = C.resolveFromPowers(calc.attack.total, calc.defence.total, seed);
    assert.ok(Math.abs(mine.adjustedAttack - real.attackerPower) < 1e-6, `attack ${mine.adjustedAttack} vs ${real.attackerPower}`);
    assert.ok(Math.abs(calc.defence.total - real.defenderPower) < 1e-6, `defence ${calc.defence.total} vs ${real.defenderPower}`);
    assert.equal(mine.randFactor, real.randFactor); assert.equal(mine.outcome, real.outcome); if (real.outcome === "attacker_wins") wins++;
  }
  assert.ok(wins > 400 && wins < 3600, "the sample contains both outcomes");
});

test("the forecast is the exact server probability: it matches 200,000 real resolutions, and the client's A/(A+D) does not", () => {
  const cases = [[100, 100], [110, 100], [90, 100], [150, 100], [250, 100], [60, 100]];
  const rows: string[] = [];
  for (const [A, D] of cases) {
    const f = C.forecastFromPowers(A, D); let w = 0; const N = 200_000;
    for (let seed = 1; seed <= N; seed++) if (resolveBattleFromPowers(A, D, seed * 7919).outcome === "attacker_wins") w++;
    assert.ok(Math.abs(w / N - f.winProbability) < 0.01, `A=${A} D=${D}: empirical ${w / N} vs forecast ${f.winProbability}`);
    const client = C.legacyClientWinChance(A, D) / 100; rows.push(`  A/D=${(A / D).toFixed(2)}  server ${(f.winProbability * 100).toFixed(1)} %  authoritative forecast ${(f.winProbability * 100).toFixed(1)} %  client today ${(client * 100).toFixed(1)} %  (client error ${((client - f.winProbability) * 100).toFixed(1)} pts)`);
  }
  console.log("# win probability, real resolver (200,000 draws each):\n# " + rows.join("\n# "));
  assert.ok(Math.abs(C.legacyClientWinChance(60, 100) / 100 - C.forecastFromPowers(60, 100).winProbability) > 0.3, "client shows 37.5 % where the server can never win");
  assert.ok(Math.abs(C.legacyClientWinChance(150, 100) / 100 - C.forecastFromPowers(150, 100).winProbability) > 0.3, "client shows 60 % where the server always wins");
  // the real client planner function (battlePlanner.projectWinChance) is the thing the owner sees:
  const shown = planner.projectWinChance({ troops: 3, extraIron: 0, extraFuel: 0, extraCrystal: 0, commanderAttackBonus: 0, targetDefenseLevel: 2, targetBiome: "plains" });
  const f = C.forecastFromPowers(30, 30);
  assert.equal(Math.round(shown), 50); assert.ok(Math.abs(f.winProbability - 10 / 21) < 1e-9, "server: 10 of 21 factors win at parity");
});

test("biome defence: the client/shared table disagrees with the server on 4 of 8 biomes; the authoritative model uses the server table everywhere", () => {
  const bad: string[] = [];
  for (const [b, server] of Object.entries(tuning.BIOME_DEFENSE_MOD as Record<string, number>)) {
    assert.equal(C.K.biome[b], server, `model table matches the server for ${b}`);
    const client = schema.biomeBonuses[b]?.defenseMod; if (client !== server) bad.push(`${b}: client ${client} vs server ${server}`);
  }
  console.log("# biome mismatches client→server: " + bad.join("; ")); assert.equal(bad.length, 4);
  for (const b of Object.keys(C.K.biome)) { const r = C.computeBattle(randomCase().att, { ...randomCase().def, plot: { plotId: 1, biome: b, baseDefenceLevel: 5, improvements: [], effects: [] } }, 1, C.AUTHORITATIVE_V2); assert.equal(r.defence.steps.find((x) => x.id === "def:biome")?.value ?? 1, C.K.biome[b] === 1 ? 1 : C.K.biome[b]); }
});

test("every modifier applies exactly once: ids are unique in every breakdown (10,000 random battles, both rulesets) and a duplicate is refused", () => {
  for (let i = 0; i < 10_000; i++) {
    const { att, def } = randomCase();
    for (const rules of [C.LEGACY_V1, C.AUTHORITATIVE_V2]) {
      const c = C.computeBattle(att, def, 1e12, rules); for (const b of [c.attack, c.defence, c.defenceLevel]) assert.equal(new Set(b.steps.map((x) => x.id)).size, b.steps.length);
    }
  }
  const { att, def } = randomCase(); const dup: C.TacticalMod[] = [{ id: "defence:fortify", label: "x", side: "defence", op: "add", value: 5 }, { id: "defence:fortify", label: "again", side: "defence", op: "add", value: 5 }];
  assert.throws(() => C.computeBattle(att, def, 1, C.AUTHORITATIVE_V2, dup), /applied twice/);
  assert.throws(() => C.computeBattle(att, def, 1, C.LEGACY_V1, [{ id: "t", label: "t", side: "attack", op: "add", value: 1 }]), /no tactical modifiers/);
});

test("the defender's equipped Commander counts exactly once in v2 and never in v1 (today: never)", () => {
  const att: C.AttackerFacts = { playerId: "a", commander: null, commit: { troops: 20, iron: 10, fuel: 10, crystal: 0 }, moraleDebuffActive: false };
  const mk = (bonus: number): C.DefenderFacts => ({ playerId: "d", commander: { id: "cmd", attackBonus: 0, defenseBonus: bonus }, plot: { plotId: 1, biome: "plains", baseDefenceLevel: 5, improvements: [], effects: [] } });
  const v1a = C.computeBattle(att, mk(0), 1, C.LEGACY_V1).defence.total, v1b = C.computeBattle(att, mk(25), 1, C.LEGACY_V1).defence.total;
  assert.equal(v1a, v1b, "v1 (today): Commander defence bonus is ignored");
  const v2a = C.computeBattle(att, mk(0), 1, C.AUTHORITATIVE_V2), v2b = C.computeBattle(att, mk(25), 1, C.AUTHORITATIVE_V2);
  assert.equal(v2b.defence.total - v2a.defence.total, 25); assert.equal(v2b.defence.steps.filter((x) => x.id.startsWith("def:commander")).length, 1);
});

test("buildings count once in v2 (levels only); v1 counts turret/shield/fortress twice — numbers for a turret L2 + fortress L1 on plains", () => {
  const att: C.AttackerFacts = { playerId: "a", commander: null, commit: { troops: 10, iron: 0, fuel: 0, crystal: 0 }, moraleDebuffActive: false };
  const def: C.DefenderFacts = { playerId: "d", commander: null, plot: { plotId: 1, biome: "plains", baseDefenceLevel: 3, improvements: [{ type: "turret", level: 2 }, { type: "fortress", level: 1 }], effects: [] } };
  const v1 = C.computeBattle(att, def, 1, C.LEGACY_V1), v2 = C.computeBattle(att, def, 1, C.AUTHORITATIVE_V2);
  assert.equal(v1.defenceLevel.total, 3 + 3 * 2 + 8 * 1); assert.equal(v2.defenceLevel.total, v1.defenceLevel.total, "both raise the level from the structures");
  assert.equal(v1.defence.total - v2.defence.total, (2 + 1) * 5, "v1 adds 5 power per structure level a second time");
  console.log(`# turret L2 + fortress L1: defence ${v1.defence.total} (v1, double count) → ${v2.defence.total} (v2, once)`);
});

test("EMP: v1 compounds and (in the DB) permanently damages; v2 is a refreshing timed effect and the base level is never touched", () => {
  const def = (n: number): C.DefenderFacts => ({ playerId: "d", commander: null, plot: { plotId: 1, biome: "plains", baseDefenceLevel: 6, improvements: [], effects: Array.from({ length: n }, () => ({ kind: "emp" as const, startsAt: 0, expiresAt: 1000 })) } });
  assert.equal(C.defenceLevelOf(def(2), 500, C.LEGACY_V1).total, 2); assert.equal(C.defenceLevelOf(def(2), 500, C.AUTHORITATIVE_V2).total, 4);
  assert.equal(C.defenceLevelOf(def(2), 2000, C.AUTHORITATIVE_V2).total, 6, "after expiry the level is exactly the base: nothing was lost");
  assert.equal(C.defenceLevelOf(def(1), 500, C.AUTHORITATIVE_V2).steps.filter((x) => x.id === "level:emp").length, 1);
});

test("crystal and morale: crystal adds exactly 1.2 per unit once (pinned: Kilo's P1 was a false positive but fragile); morale takes exactly 15 % once", () => {
  const def: C.DefenderFacts = { playerId: "d", commander: null, plot: { plotId: 1, biome: "plains", baseDefenceLevel: 5, improvements: [], effects: [] } };
  const base: C.AttackerFacts = { playerId: "a", commander: { id: "c", attackBonus: 30, defenseBonus: 0 }, commit: { troops: 20, iron: 10, fuel: 10, crystal: 0 }, moraleDebuffActive: false };
  const A = (o: Partial<C.AttackerFacts>, c: Partial<C.Commit> = {}) => C.computeBattle({ ...base, ...o, commit: { ...base.commit, ...c } }, def, 1, C.AUTHORITATIVE_V2).attack.total;
  assert.equal(A({}), 243); assert.equal(A({}, { crystal: 10 }) - A({}), 12, "10 crystal = +12.00, once"); assert.equal(A({}, { crystal: 10 }), 255);
  assert.equal(A({ moraleDebuffActive: true }, { crystal: 10 }), 255 * 0.85); // matches CORRECTED_COMBAT_FINDINGS case C (216.75)
  assert.equal(tuning.MORALE_ATTACK_PENALTY, 0.15);
  // the real resolver gets crystal only through commanderBonus: a caller that forgets it silently drops the 12 — pinned here
  const forgetful = resolveBattle({ ...realInput({ ...base, commit: { ...base.commit, crystal: 10 } }, def, 5, 1), commanderBonus: 30 });
  const careful = resolveBattle(realInput({ ...base, commit: { ...base.commit, crystal: 10 } }, def, 5, 1));
  assert.ok(careful.attackerPower > forgetful.attackerPower, "dropping the crystal term is observable and must be caught by this test");
});

test("tactical modifiers enter once, show in the breakdown, and change the exact forecast", () => {
  const att: C.AttackerFacts = { playerId: "a", commander: { id: "c", attackBonus: 20, defenseBonus: 0 }, commit: { troops: 20, iron: 20, fuel: 20, crystal: 0 }, moraleDebuffActive: false };
  const def: C.DefenderFacts = { playerId: "d", commander: { id: "k", attackBonus: 0, defenseBonus: 15 }, plot: { plotId: 1, biome: "forest", baseDefenceLevel: 6, improvements: [], effects: [] } };
  const plain = C.computeBattle(att, def, 1, C.AUTHORITATIVE_V2);
  const withMods = C.computeBattle(att, def, 1, C.AUTHORITATIVE_V2, [{ id: "attack:assault", label: "Full assault ×1.25", side: "attack", op: "mul", value: 1.25 }, { id: "defence:reinforce", label: "Reinforcement +40", side: "defence", op: "add", value: 40 }]);
  assert.ok(withMods.attack.total > plain.attack.total && withMods.defence.total > plain.defence.total);
  assert.equal(withMods.attack.steps.filter((x) => x.id === "attack:assault").length, 1); assert.equal(withMods.defence.steps.filter((x) => x.id === "defence:reinforce").length, 1);
  console.log("# calculation sheet\n" + C.explainBattle(withMods, C.resolveFromPowers(withMods.attack.total, withMods.defence.total, 4242)).split("\n").map((l) => "# " + l).join("\n"));
});

test("siege barrage geographic targeting: the live query takes ANY 500 enemy plots then filters by distance; the model picks real neighbours by distance", async () => {
  const { siegeSplash } = await import("./siege.ts");
  // 1,600 enemy plots, target at (0,0); 4 true neighbours placed late in storage order (rows 1,300+) — the live .limit(500) never sees them.
  const rows = Array.from({ length: 1600 }, (_, i) => ({ id: `p${i}`, ownerId: i % 3 ? "ai" : "h", lat: 40 + (i % 40) * 0.5, lng: -100 + Math.floor(i / 40) * 0.5, plotId: i }));
  const near = [1301, 1350, 1400, 1450].map((i, k) => { rows[i] = { ...rows[i], lat: 0.01 * (k + 1), lng: 0.01 }; return rows[i].id; });
  const target = { id: "t", lat: 0, lng: 0, ownerId: "h" };
  const liveWay = rows.slice(0, 500).filter((r) => r.ownerId !== "me" && Math.hypot(r.lat - 0, r.lng - 0) < 2.3).length; // what the DB .limit(500) can find
  const hit = siegeSplash(target, rows, "me", []);
  assert.equal(liveWay, 0, "live query: zero splash because the neighbours are outside the arbitrary 500 rows");
  assert.deepEqual(hit.map((h) => h.id), near.slice(0, 3), "model: the 3 NEAREST, deterministic order");
  assert.ok(!siegeSplash(target, rows, "ai", []).some((h) => h.ownerId === "ai"), "never the attacker's own plots");
  assert.ok(!siegeSplash(target, rows, "me", ["ai"]).some((h) => h.ownerId === "ai"), "never an ally's plots");
});
