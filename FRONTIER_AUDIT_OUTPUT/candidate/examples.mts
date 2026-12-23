// Executable examples: how each upgrade changes production and defence, as players would see the breakdown.
// Run: FRONTIER_SRC=<artifacts/frontier-al tree> tsx --tsconfig <tree>/tsconfig.json examples.mts
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as M from "./modifiers.ts";

const T0 = 1_800_000_000_000, MIN = 60_000;
const R = M.PROPOSED_RULES;
/** PREVIEW ONLY: dormant mechanics switched on to show their proposed effect. Not current behaviour, not approved. */
const PREVIEW: M.Rules = { ...R, name: "preview (dormant mechanics ON, not approved)", enabled: { orbital: true, factionArchetype: true, powerPenalty: true, extractionBranches: true, commanderDefence: true } };
const plot = (x: Partial<M.PlotFacts> = {}): M.PlotFacts => ({ biome: "mountain", richness: 72, yieldUpgrades: 0, baseDefenceLevel: 1, improvements: [], effects: [], ...x });
const iron = (p: M.PlotFacts, player: M.PlayerFacts = {}, rules = R, now = T0) => M.miningYield(p, player, now, rules).iron;
const head = (s: string) => console.log(`\n## ${s}`);

head("A. Iron per mine, mountain plot richness 72 (rules: proposed)");
for (const [label, p, pl] of [
  ["Unupgraded", plot(), {}],
  ["+1 yield upgrade", plot({ yieldUpgrades: 1 }), {}],
  ["5 yield upgrades (max)", plot({ yieldUpgrades: 5 }), {}],
  ["5 upgrades + Data Centre L3", plot({ yieldUpgrades: 5, improvements: [{ type: "data_centre", level: 3 }] }), {}],
  ["… + satellite", plot({ yieldUpgrades: 5, improvements: [{ type: "data_centre", level: 3 }] }), { satelliteExpiresAt: [T0 + 52 * MIN] }],
  ["… + sabotaged", plot({ yieldUpgrades: 5, improvements: [{ type: "data_centre", level: 3 }], effects: [{ kind: "sabotage", startsAt: T0, expiresAt: T0 + 18 * MIN }] }), { satelliteExpiresAt: [T0 + 52 * MIN] }],
] as const) console.log(`- ${label}: ${iron(p as M.PlotFacts, pl as M.PlayerFacts).total}`);
console.log("\nBreakdown shown to the player for the last line:");
console.log(M.explain(iron(plot({ yieldUpgrades: 5, improvements: [{ type: "data_centre", level: 3 }], effects: [{ kind: "sabotage", startsAt: T0, expiresAt: T0 + 18 * MIN }] }), { satelliteExpiresAt: [T0 + 52 * MIN] }), " iron"));

head("B. Mine cooldown and storage");
for (const l of [0, 1, 3]) console.log(`- AI Lab L${l}: cooldown ${M.mineCooldownMs(plot({ improvements: l ? [{ type: "ai_lab", level: l }] : [] })).total / 1000} s`);
for (const l of [0, 1, 3]) console.log(`- Storage Depot L${l}: capacity ${M.storageCapacity(plot({ improvements: l ? [{ type: "storage_depot", level: l }] : [] })).total}`);

head("C. Defence power, mountain plot (rules: current vs proposed)");
const atk = { troops: 10, iron: 0, fuel: 0, crystal: 0, commanderAttackBonus: 0, moraleDebuffActive: false };
for (const [label, p] of [
  ["Base defence 2", plot({ baseDefenceLevel: 2 })],
  ["+ Turret L2", plot({ baseDefenceLevel: 2, improvements: [{ type: "turret", level: 2 }] })],
  ["+ Shield L1", plot({ baseDefenceLevel: 2, improvements: [{ type: "turret", level: 2 }, { type: "shield_gen", level: 1 }] })],
  ["+ Fortress", plot({ baseDefenceLevel: 2, improvements: [{ type: "turret", level: 2 }, { type: "shield_gen", level: 1 }, { type: "fortress", level: 1 }] })],
  ["… while EMP'd", plot({ baseDefenceLevel: 2, improvements: [{ type: "turret", level: 2 }, { type: "shield_gen", level: 1 }, { type: "fortress", level: 1 }], effects: [{ kind: "emp", startsAt: T0, expiresAt: T0 + 6 * MIN }] })],
] as const) {
  const cur = M.battlePowers(atk, { plot: p as M.PlotFacts }, T0, M.CURRENT_RULES).defence.total, pro = M.battlePowers(atk, { plot: p as M.PlotFacts }, T0, R).defence.total;
  console.log(`- ${label}: current ${cur.toFixed(1)} → proposed ${pro.toFixed(1)}`);
}
head("D. Win chance shown vs real (100 attack power vs defence)");
for (const d of [60, 90, 95, 100, 105, 110, 150]) console.log(`- defence ${d}: today's forecast ${Math.min(95, Math.max(5, (100 / (100 + d)) * 100)).toFixed(0)}% | real ${(M.winProbability(100, d) * 100).toFixed(0)}%`);

head("E. Dormant subplot mechanics — PREVIEW ONLY (not current, not approved)");
const sub = (x: Partial<NonNullable<M.PlotFacts["subplot"]>>) => plot({ yieldUpgrades: 2, subplot: { archetype: "resource", powered: true, ...x } });
console.log(`- Resource subplot, KRONOS player: ${iron(sub({}), { factionId: "KRONOS" }, PREVIEW).total}`);
console.log(`- Resource subplot, SPECTRE player (+15%): ${iron(sub({}), { factionId: "SPECTRE" }, PREVIEW).total}`);
console.log(`- … unpowered (no energy subplot, ×0.75): ${iron(sub({ powered: false }), { factionId: "SPECTRE" }, PREVIEW).total}`);
console.log(`- … Iron Operations L2 (+20% iron): ${iron(sub({ extractionBranches: { iron: 2 } }), { factionId: "SPECTRE" }, PREVIEW).total}`);
console.log(`- … orbital burst active (+50%): ${iron({ ...sub({ extractionBranches: { iron: 2 } }), effects: [{ kind: "orbital_burst", startsAt: T0, expiresAt: T0 + 9 * MIN }] }, { factionId: "SPECTRE" }, PREVIEW).total}`);
console.log(M.explain(iron({ ...sub({ extractionBranches: { iron: 2 } }), effects: [{ kind: "orbital_burst", startsAt: T0, expiresAt: T0 + 9 * MIN }] }, { factionId: "SPECTRE" }, PREVIEW), " iron"));

const SRC = process.env.FRONTIER_SRC;
if (SRC) {
  const T = await import(pathToFileURL(path.join(SRC, "shared/territory.ts")).href);
  head("F. Territory buildings — REAL shared/territory.ts (main c1dae3d), per minute");
  const terrain = T.terrainOf("mountain", 72);
  for (const b of [{ headquarters: 1, mine: 1 }, { headquarters: 2, mine: 2 }, { headquarters: 2, mine: 2, power_plant: 1 }, { headquarters: 3, mine: 3, power_plant: 1, farm: 1 }]) {
    const rates = T.ratesPerMinute(b, terrain), power = T.powerOf(b);
    console.log(`- ${JSON.stringify(b)}: power ${power.supply}/${power.demand} (eff ${power.efficiency.toFixed(2)}) → ${Object.entries(rates).filter(([, v]) => (v as number) !== 0).map(([k, v]) => `${k} ${(v as number).toFixed(2)}`).join(", ")}; next mine level costs ${JSON.stringify(T.costOf("mine", Math.min(3, (b.mine ?? 0) + 1)))} and ${T.buildSeconds("mine", Math.min(3, (b.mine ?? 0) + 1))} s`);
  }
}
