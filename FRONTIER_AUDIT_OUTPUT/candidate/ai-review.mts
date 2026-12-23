// AI civilization review (Claude, read-only). Part 1: can the AI's standard attack win? (candidate engine,
// CURRENT_RULES = today's server). Part 2: the AI factions' real state, read from a disposable copy of the
// local database. Run: AI_DB=<frontier_sprint_xxxxxxxx> tsx ai-review.mts
import { createRequire } from "node:module";
import * as M from "./modifiers.ts";

const require = createRequire("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/package.json");
const T0 = 1_800_000_000_000;

console.log("## 1. Win chance of the AI's standard attack (server/storage/ai-engine.ts:302-345: 1-2 troops + 30 iron + 20 fuel)");
for (const troops of [1, 2]) {
  const atk = { troops, iron: 30, fuel: 20, crystal: 0, commanderAttackBonus: 0, moraleDebuffActive: false };
  const row: string[] = [];
  for (const biome of ["plains", "forest", "mountain"]) for (const d of [1, 2, 3, 5]) {
    const p = M.battlePowers(atk, { plot: { biome, richness: 50, yieldUpgrades: 0, baseDefenceLevel: d, improvements: [], effects: [] } }, T0, M.CURRENT_RULES);
    row.push(`${biome} d${d}: ${Math.round(M.winProbability(p.attack.total, p.defence.total) * 100)}%`);
  }
  const power = M.battlePowers(atk, { plot: { biome: "plains", richness: 50, yieldUpgrades: 0, baseDefenceLevel: 1, improvements: [], effects: [] } }, T0, M.CURRENT_RULES).attack.total;
  console.log(`- ${troops} troop(s), attack power ${power}: ${row.join(" · ")}`);
  const moral = M.battlePowers({ ...atk, moraleDebuffActive: true }, { plot: { biome: "plains", richness: 50, yieldUpgrades: 0, baseDefenceLevel: 3, improvements: [], effects: [] } }, T0, M.CURRENT_RULES);
  console.log(`  after a loss (morale −15%), vs plains d3: ${Math.round(M.winProbability(moral.attack.total, moral.defence.total) * 100)}%`);
}

const DB = process.env.AI_DB;
if (DB && /^frontier_sprint_[0-9a-f]{8}$/.test(DB)) {
  const { Client } = require("pg");
  const pw = require("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/.local/state.json").pgPassword;
  const c = new Client({ host: "127.0.0.1", port: 5544, user: "postgres", password: pw, database: DB });
  await c.connect();
  const ais = (await c.query(`select id, name, ai_behavior, iron, fuel, crystal, attack_cooldown_until, morale_debuff_until from players where is_ai = true order by name`)).rows;
  const plots = (await c.query(`select owner_id, lat, lng, defense_level from parcels where owner_id is not null and biome <> 'water'`)).rows;
  const battles = (await c.query(`select attacker_id, defender_id, outcome, status from battles`)).rows;
  console.log("\n## 2. AI factions in the local game (disposable copy)");
  const now = Date.now();
  const rad = (d: number) => (d * Math.PI) / 180;
  const dist = (a: any, b: any) => { const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)); };
  for (const ai of ais) {
    const mine = plots.filter((p: any) => p.owner_id === ai.id);
    const others = plots.filter((p: any) => p.owner_id !== ai.id);
    let inRange = 0, nearest = Infinity;
    for (const o of others) { let best = Infinity; for (const m of mine) best = Math.min(best, dist(m, o)); nearest = Math.min(nearest, best); if (best <= 0.11) inRange++; }
    const avgDef = mine.length ? (mine.reduce((s: number, p: any) => s + p.defense_level, 0) / mine.length).toFixed(1) : "-";
    const fought = battles.filter((b: any) => b.attacker_id === ai.id);
    const won = fought.filter((b: any) => /attacker/.test(String(b.outcome))).length;
    console.log(`- ${ai.name} (${ai.ai_behavior}): ${mine.length} plots, avg defence ${avgDef}, iron ${ai.iron} fuel ${ai.fuel}; can afford an attack: ${ai.iron >= 30 && ai.fuel >= 20}; cooldown ${Number(ai.attack_cooldown_until) > now ? "ACTIVE" : "no"}, morale debuff ${Number(ai.morale_debuff_until) > now ? "ACTIVE" : "no"}; enemy plots within attack range 0.11 rad: ${inRange}; nearest enemy ${nearest === Infinity ? "-" : nearest.toFixed(3)} rad; attacks launched ${fought.length}, won ${won}`);
  }
  const aiIds = new Set(ais.map((a: any) => a.id));
  const aiVsAi = battles.filter((b: any) => aiIds.has(b.attacker_id) && aiIds.has(b.defender_id)).length;
  console.log(`- battles recorded: ${battles.length} total, AI vs AI ${aiVsAi}`);
  await c.end();
}
