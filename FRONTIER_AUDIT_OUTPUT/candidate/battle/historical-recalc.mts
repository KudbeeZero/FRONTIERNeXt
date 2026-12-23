/**
 * Recompute every STORED battle from its launch snapshot with legacy-v1 and compare with what the server recorded.
 * READ ONLY (BEGIN READ ONLY). Usage: DRYRUN_DB=frontier DRYRUN_PORT=5544 [DRYRUN_PW_FILE=...] tsx historical-recalc.mts
 */
import { createRequire } from "node:module"; import { readFileSync } from "node:fs";
import * as C from "./calc.ts";
const APP = "C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al"; const pg = createRequire(APP + "/package.json")("pg");
const password = process.env.DRYRUN_PW_FILE ? readFileSync(process.env.DRYRUN_PW_FILE, "utf8").trim() : JSON.parse(readFileSync(APP + "/.local/state.json", "utf8")).pgPassword;
const c = new pg.Client({ host: "127.0.0.1", port: Number(process.env.DRYRUN_PORT ?? 5544), user: "postgres", password, database: process.env.DRYRUN_DB ?? "frontier" });
await c.connect(); await c.query("BEGIN READ ONLY");
const rows = (await c.query(`select id, status, outcome, rand_factor, attacker_power, defender_power, troops_committed, crystal_burned, resources_burned, battle_snapshot from battles order by start_ts`)).rows;
await c.query("ROLLBACK"); await c.end();
let ok = 0, bad = 0, resolved = 0, outcomeOk = 0; const mism: string[] = []; const modKinds = new Set<string>();
for (const b of rows) {
  const snap = b.battle_snapshot?.profile; if (!snap) { mism.push(`${b.id.slice(0, 8)}: no snapshot`); continue; }
  for (const m of snap.modifiers ?? []) modKinds.add(JSON.stringify(Object.keys(m)));
  const t = snap.targetDefense, k = snap.commitment;
  // the snapshot stores the defence level AS LAUNCHED (post-structures), so v1 is fed it as the stored level with no extra effects
  const calc = C.computeBattle(
    { playerId: "a", commander: null, commit: { troops: k.troops, iron: k.iron, fuel: k.fuel, crystal: k.crystal ?? 0 }, moraleDebuffActive: false },
    { playerId: "d", commander: null, orbitalHazardActive: false, plot: { plotId: snap.target.plot.plotId, biome: t.biome, baseDefenceLevel: t.defenseLevel - (t.improvements ?? []).reduce((s: number, i: any) => s + (C.K.structureLevels[i.type] ?? 0) * i.level, 0), improvements: t.improvements ?? [], effects: [] } },
    snap.startTs ?? 0, C.LEGACY_V1);
  const same = Math.abs(calc.attack.total - b.attacker_power) < 1e-6 && Math.abs(calc.defence.total - b.defender_power) < 1e-6;
  same ? ok++ : (bad++, mism.push(`${b.id.slice(0, 8)}: stored ${b.attacker_power}v${b.defender_power}, recomputed ${calc.attack.total}v${calc.defence.total}`));
  if (b.status === "resolved") { resolved++; const r = C.resolveFromPowers(b.attacker_power, b.defender_power, snap.randomSeed); if (r.outcome === b.outcome && r.randFactor === b.rand_factor) outcomeOk++; else mism.push(`${b.id.slice(0, 8)}: outcome ${b.outcome}/${b.rand_factor} vs replay ${r.outcome}/${r.randFactor}`); }
}
console.log(`HISTORICAL BATTLES (live playtest database, read-only): ${rows.length} stored, ${rows.length - mism.filter((m) => m.includes("no snapshot")).length} with a launch snapshot`);
console.log(`  legacy-v1 power recomputation: ${ok} identical, ${bad} different`);
console.log(`  seeded resolution replay:      ${outcomeOk} of ${resolved} resolved battles reproduce the stored random factor AND outcome`);
console.log(`  snapshot modifier shapes seen: ${[...modKinds].join(", ") || "(none: every battle was a plain launch)"}`);
for (const m of mism) console.log("  !! " + m);
