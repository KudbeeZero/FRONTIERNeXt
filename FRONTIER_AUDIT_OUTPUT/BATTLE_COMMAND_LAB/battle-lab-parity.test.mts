// Parity: the Battle Command Lab engine (standalone JS AND the inline copy inside the HTML)
// must resolve exactly like the live server resolver.
//
//   cd artifacts/frontier-al && node --import tsx ../../FRONTIER_AUDIT_OUTPUT/BATTLE_COMMAND_LAB/battle-lab-parity.test.mts
//
// No arguments: both locations are fixed relative to this file, so nothing outside the repo is read or run.
//
// The live side is fed inputs the way profileAdapter.buildLegacyBattleInput builds them:
// defender radar scales every attacker input by 0.9, crystal × 1.2 is folded into commanderBonus,
// and orbitalHazardActive is always false (no live caller sets it).
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath, pathToFileURL } from "node:url";

const labDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(labDir, "../../artifacts/frontier-al");
const require = createRequire(import.meta.url);
const live = await import(pathToFileURL(path.join(appDir, "server/engine/battle/resolve.ts")).href);

const standalone = require(path.join(labDir, "BATTLE_COMMAND_ENGINE.js"));
const html = readFileSync(path.join(labDir, "FRONTIER_BATTLE_COMMAND.html"), "utf8");
const start = html.indexOf("// ━━━ Engine (inline copy");
const end = html.indexOf("// ━━━ Application ━━━");
assert.ok(start > 0 && end > start, "inline engine block found in the HTML");
const sandbox: any = { window: {} };
vm.runInNewContext(html.slice(start, end), sandbox);
const inline = sandbox.window.__ENGINE__;
assert.ok(inline, "inline engine exported as window.__ENGINE__");

const BIOMES = ["plains", "desert", "forest", "swamp", "tundra", "volcanic", "mountain", "water"];
const TYPES = ["turret", "shield_gen", "fortress", "storage_depot", "radar"];
let failures = 0;
const check = (name: string, fn: () => void) => {
  try { fn(); console.log(`ok   ${name}`); } catch (e: any) { failures++; console.log(`FAIL ${name}\n     ${e.message.split("\n")[0]}`); }
};

function cases(n: number) {
  let a = 20261223; // local mulberry32 so the cases never depend on the engine under test
  const rng = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (lo: number, hi: number) => Math.floor(rng() * (hi - lo + 1)) + lo;
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      troops: int(0, 200), iron: int(0, 500), fuel: int(0, 500), crystal: int(0, 100), cmd: int(0, 100),
      morale: rng() < 0.4, radar: rng() < 0.3, defenseLevel: int(0, 12), biome: BIOMES[int(0, 7)],
      improvements: Array.from({ length: int(0, 3) }, () => ({ type: TYPES[int(0, 4)], level: int(1, 3) })),
      seed: int(0, 2 ** 31 - 1),
    });
  }
  return out;
}
const CASES = cases(5000);

function liveResolve(c: any) {
  const radar = c.radar ? 0.9 : 1;
  return live.resolveBattle({
    battleId: "parity", attackerId: "a", defenderId: "d", plotId: 1,
    troopsCommitted: c.troops * radar,
    resourcesBurned: { iron: c.iron * radar, fuel: c.fuel * radar },
    commanderBonus: (c.cmd + c.crystal * 1.2) * radar,
    moraleDebuffActive: c.morale, defenseLevel: c.defenseLevel, biome: c.biome,
    improvements: c.improvements, orbitalHazardActive: false, randomSeed: c.seed,
  });
}
function labResolve(E: any, c: any) {
  return E.resolveBattle({
    battleId: "parity", attackerId: "a", defenderId: "d", plotId: 1,
    troopsCommitted: c.troops, resourcesBurned: { iron: c.iron, fuel: c.fuel, crystal: c.crystal },
    commanderBonus: c.cmd, moraleDebuffActive: c.morale, targetHasRadar: c.radar,
    defenseLevel: c.defenseLevel, biome: c.biome, improvements: c.improvements,
    orbitalHazardActive: false, randomSeed: c.seed,
  });
}

for (const [label, E] of [["standalone", standalone], ["html-inline", inline]] as const) {
  check(`${label}: morale −15% applied exactly once (Codex repro case)`, () => {
    const r = E.resolveBattle({ troopsCommitted: 0, resourcesBurned: { iron: 0, fuel: 0, crystal: 0 }, commanderBonus: 100,
      moraleDebuffActive: true, defenseLevel: 0, biome: "plains", improvements: [], orbitalHazardActive: false, randomSeed: 7 });
    const morale = r.log.find((l: any) => l.phase === "morale");
    assert.match(morale.message, /15% → 85\b/);
  });
  check(`${label}: 5,000 random battles match the live resolver (winner, roll, powers)`, () => {
    for (const c of CASES) {
      const a = liveResolve(c), b = labResolve(E, c);
      const ctx = JSON.stringify(c);
      assert.equal(b.randFactor, a.randFactor, `roll differs ${ctx}`);
      assert.equal(b.outcome, a.outcome, `outcome differs ${ctx}`);
      assert.ok(Math.abs(b.attackerPower - a.attackerPower) <= 0.006, `attacker ${b.attackerPower} vs live ${a.attackerPower} ${ctx}`);
      assert.ok(Math.abs(b.defenderPower - a.defenderPower) <= 0.006, `defender ${b.defenderPower} vs live ${a.defenderPower} ${ctx}`);
    }
  });
  check(`${label}: forecast is the exact share of the 21 live rolls that win`, () => {
    for (const c of CASES.slice(0, 1000)) {
      const radar = c.radar ? 0.9 : 1;
      const atk = (c.troops * 10 + c.iron * 0.5 + c.fuel * 0.8 + c.cmd + c.crystal * 1.2) * radar * (c.morale ? 0.85 : 1);
      const def = live.resolveBattle({ ...{ battleId: "f", attackerId: "a", defenderId: "d", plotId: 1, troopsCommitted: 0,
        resourcesBurned: { iron: 0, fuel: 0 }, commanderBonus: 0, moraleDebuffActive: false, orbitalHazardActive: false, randomSeed: 1 },
        defenseLevel: c.defenseLevel, biome: c.biome, improvements: c.improvements }).defenderPower;
      let k = 0;
      for (let r = -10; r <= 10; r++) if (atk * (1 + r / 100) > def) k++;
      const f = E.forecast({ troops: c.troops, iron: c.iron, fuel: c.fuel, crystal: c.crystal, commanderBonus: c.cmd, moraleDebuff: c.morale },
        { defenseLevel: c.defenseLevel, biome: c.biome, improvements: c.improvements, orbitalHazard: false, hasRadar: c.radar, troops: 0 }, "x", 7);
      assert.equal(f.winRate, Math.round((k / 21) * 10000) / 100, `forecast ${f.winRate}% vs exact ${k}/21 ${JSON.stringify(c)}`);
    }
  });
}

check("live roll is uniform over the 21 integers (sanity for the k/21 forecast)", () => {
  const counts = new Map<number, number>();
  for (let s = 0; s < 21000; s++) {
    const r = live.resolveBattleFromPowers(1, 1, s).randFactor;
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  assert.equal(counts.size, 21);
  for (const n of counts.values()) assert.ok(n > 850 && n < 1150, `bucket ${n}`);
});

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
