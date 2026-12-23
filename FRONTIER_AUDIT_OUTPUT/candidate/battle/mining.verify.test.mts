// Mining and resource integrity: the model against the REAL storage code (MemStorage) and source scans for dormant mechanics.
//   FRONTIER_TREE=<main tree app dir> tsx --tsconfig <tree>/tsconfig.json --test mining.verify.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as M from "../modifiers.ts";

const TREE = process.env.FRONTIER_TREE; if (!TREE) throw new Error("set FRONTIER_TREE");
process.env.AI_ENABLED = "false"; process.env.DATABASE_URL ||= "postgres://nobody:nobody@127.0.0.1:1/none";
const { MemStorage } = await import(pathToFileURL(path.join(TREE, "server/storage/mem.ts")).href);
let seed = 424242; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); const ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
let clock = 1_800_000_000_000; Date.now = () => clock;
const BIOMES = ["volcanic", "mountain", "desert", "forest", "plains", "tundra", "swamp"];

async function fresh() {
  const m: any = new MemStorage(); await m.initialize(); const p = await m.getOrCreatePlayerByAddress("TESTADDR");
  const free = [...m.parcels.values()].filter((x: any) => !x.ownerId && x.purchasePriceAlgo != null && x.biome !== "water");
  return { m, p, free };
}
const setup = async (m: any, p: any, free: any[], i: number) => { const parcel = free[i]; await m.purchaseLand({ playerId: p.id, parcelId: parcel.id }); return m.parcels.get(parcel.id); };

test("MINING PARITY: the real mineResources equals the calculation model on 1,500 random plots (biome, richness, influence, upgrades, Data Centre, satellite)", async () => {
  const { m, p, free } = await fresh(); let n = 0, withSat = 0, withDc = 0;
  for (let i = 0; i < 1500; i++) {
    const parcel = await setup(m, p, free, i);
    const ups = ri(0, 8), dcLevel = rnd() < 0.3 ? ri(1, 3) : 0, sat = rnd() < 0.4;
    Object.assign(parcel, { biome: BIOMES[ri(0, BIOMES.length - 1)], richness: ri(40, 99), influence: ri(20, 100), lastMineTs: 0, ironStored: 0, fuelStored: 0, crystalStored: 0, yieldMultiplier: 1 + 0.2 * ups + M.dataCentreContribution(dcLevel, "as-built-cumulative"), improvements: dcLevel ? [{ type: "data_centre", level: dcLevel }] : [] });
    p.satellites = sat ? [{ id: "s", status: "active", expiresAt: clock + 3_600_000 }] : [];
    const facts = { biome: parcel.biome, richness: parcel.richness, influence: parcel.influence }; // captured BEFORE mining: each mine repairs +2 influence afterwards (real behaviour)
    const real = await m.mineResources({ playerId: p.id, parcelId: parcel.id });
    assert.equal(parcel.influence, Math.min(100, facts.influence + 2), "each mine repairs +2 influence");
    const model = M.miningYield({ biome: facts.biome, richness: facts.richness, influence: facts.influence, yieldUpgrades: ups, improvements: parcel.improvements, effects: [], baseDefenceLevel: 1 }, { satelliteExpiresAt: sat ? [clock + 3_600_000] : [] }, clock, M.CURRENT_RULES);
    for (const r of ["iron", "fuel", "crystal"] as const) assert.equal(real[r], model[r].total, `${r} ${parcel.biome} rich ${parcel.richness} infl ${parcel.influence} ups ${ups} dc ${dcLevel} sat ${sat}`);
    n++; if (sat) withSat++; if (dcLevel) withDc++; clock += 10; // keep the clock moving (each parcel is separate anyway)
  }
  console.log(`# mining parity: ${n} plots identical in iron, fuel and crystal (${withSat} with a satellite, ${withDc} with a Data Centre)`);
});

test("cooldown: 5 minutes, AI Lab −30 s per level, never below 1 minute — real code vs model", async () => {
  const { m, p, free } = await fresh();
  for (const lvl of [0, 1, 2, 3, 5]) {
    const parcel = await setup(m, p, free, 3000 + lvl); Object.assign(parcel, { improvements: lvl ? [{ type: "ai_lab", level: lvl }] : [], lastMineTs: 0 });
    clock += 10_000_000; await m.mineResources({ playerId: p.id, parcelId: parcel.id }); const cd = M.mineCooldownMs({ biome: "plains", richness: 50, yieldUpgrades: 0, improvements: parcel.improvements, effects: [], baseDefenceLevel: 1 }).total;
    clock += cd - 1; await assert.rejects(m.mineResources({ playerId: p.id, parcelId: parcel.id }), /cooldown/); clock += 1; await m.mineResources({ playerId: p.id, parcelId: parcel.id });
    assert.equal(cd, Math.max(60_000, 300_000 - 30_000 * lvl), `AI Lab L${lvl}`);
  }
});

test("storage: yield is clamped to the plot's remaining capacity; capacity = 800 + 200 per Storage Depot level + 50 for a Fortress", async () => {
  const { m, p, free } = await fresh(); const parcel = await setup(m, p, free, 5000); Object.assign(parcel, { biome: "volcanic", richness: 99, lastMineTs: 0, ironStored: 790, fuelStored: 0, crystalStored: 0 });
  const r = await m.mineResources({ playerId: p.id, parcelId: parcel.id }); const stored = parcel.ironStored + parcel.fuelStored + parcel.crystalStored;
  assert.ok(stored <= parcel.storageCapacity, `stored ${stored} ≤ capacity ${parcel.storageCapacity}`); assert.ok(r.iron + r.fuel + r.crystal <= 10, "only the remaining room was filled");
  assert.equal(M.storageCapacity({ biome: "plains", richness: 50, yieldUpgrades: 0, improvements: [{ type: "storage_depot", level: 2 }, { type: "fortress", level: 1 }], effects: [], baseDefenceLevel: 1 }).total, 800 + 400 + 50);
  parcel.ironStored = 0; parcel.fuelStored = 0; parcel.crystalStored = 0; parcel.storageCapacity = 800; parcel.ironStored = 800; clock += 10_000_000;
  await assert.rejects(m.mineResources({ playerId: p.id, parcelId: parcel.id }), /full|storage/i, "a full plot refuses to mine");
});

test("collect-all conserves resources: what leaves the plots arrives in the wallet, exactly", async () => {
  const { m, p, free } = await fresh(); const ids: string[] = [];
  for (let i = 0; i < 12; i++) { const parcel = await setup(m, p, free, 6000 + i); Object.assign(parcel, { ironStored: ri(0, 300), fuelStored: ri(0, 200), crystalStored: ri(0, 50) }); ids.push(parcel.id); }
  const before = { iron: p.iron, fuel: p.fuel, crystal: p.crystal }; const stored = ids.reduce((s, id) => { const x = m.parcels.get(id); return { iron: s.iron + x.ironStored, fuel: s.fuel + x.fuelStored, crystal: s.crystal + x.crystalStored }; }, { iron: 0, fuel: 0, crystal: 0 });
  const got = await m.collectAll(p.id); const after = await m.getPlayer(p.id);
  assert.deepEqual(got, stored); assert.equal(after.iron, before.iron + stored.iron); assert.equal(after.fuel, before.fuel + stored.fuel); assert.equal(after.crystal, before.crystal + stored.crystal);
  assert.ok(ids.every((id) => { const x = m.parcels.get(id); return x.ironStored + x.fuelStored + x.crystalStored === 0; }), "the plots are empty");
});

test("FINDING (real code): Sabotage's advertised −50 % mining yield is NOT applied by mineResources (M09); the model applies it only as a timed effect", async () => {
  const { m, p, free } = await fresh(); const mk = async (i: number, sab: boolean) => { const parcel = await setup(m, p, free, 7000 + i); Object.assign(parcel, { biome: "plains", richness: 80, lastMineTs: 0, influence: 100, yieldMultiplier: 1, sabotageDebuffUntil: sab ? clock + 30 * 60_000 : null }); return parcel; };
  const a = await mk(1, false), b = await mk(2, true); const ra = await m.mineResources({ playerId: p.id, parcelId: a.id }), rb = await m.mineResources({ playerId: p.id, parcelId: b.id });
  assert.deepEqual(rb, ra, "a sabotaged plot mines at full yield today");
  const model = (sab: boolean) => M.miningYield({ biome: "plains", richness: 80, yieldUpgrades: 0, improvements: [], baseDefenceLevel: 1, effects: sab ? [{ kind: "sabotage", startsAt: clock - 1, expiresAt: clock + 60_000 }] : [] }, {}, clock, M.PROPOSED_RULES);
  assert.equal(model(true).iron.total, Math.floor(model(false).iron.total * 0.5), "authoritative model: halved while active, base untouched afterwards");
});

test("source scan: the live mining code reads NONE of the dormant mechanics (faction archetype bonus, Extraction Complex branches, power penalty, orbital burst/hazard) — advertised but not applied", () => {
  const slice = (file: string, from: string) => { const t = readFileSync(path.join(TREE, file), "utf8"); const a = t.indexOf(from); return t.slice(a, a + 6000).split("\n").slice(0, 120).join("\n"); };
  const live = [slice("server/storage/mem.ts", "async mineResources"), slice("server/storage/db.ts", "async mineResources")].join("\n");
  const found = ["archetype", "extractionBranch", "extraction_branch", "powered", "unpowered", "orbitalBurst", "orbital_burst", "sabotageDebuffUntil", "factionBonus", "SUB_PARCEL_FULL_CONTROL"].filter((k) => new RegExp(k, "i").test(live));
  console.log("# dormant-mechanic references inside mineResources (mem + db): " + (found.length ? found.join(", ") : "none"));
  assert.deepEqual(found, [], "none of these affect mining today (matrix rows M06, M07, M09, M25, M26, M27, M28)");
});
