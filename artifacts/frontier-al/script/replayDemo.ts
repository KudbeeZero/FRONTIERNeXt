/** Writes the synthetic battles for the replay page: invented forces, settled by the real rules, each filtered for its three viewers. node --import tsx script/replayDemo.ts */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { replayFor } from "@shared/battleReplay";
import { hashSeed } from "../server/engine/battle/random";
import { buildReplayArchive, checkReplay, type FinishedBattle } from "../server/engine/battle/replayArchive";
import { resolveBattle, resolveBattleFromPowers } from "../server/engine/battle/resolve";
import { PILLAGE_RATE } from "../server/engine/battle/tuning";
import type { BattleInput } from "../server/engine/battle/types";

interface Setup { id: string; title: string; attacker: string; defender: string; plot: number; biome: BattleInput["biome"]; troops: number; iron: number; fuel: number; bonus: number; morale: boolean; level: number; works: BattleInput["improvements"]; hazard: boolean; stores: { iron: number; fuel: number; crystal: number }; minutes: number; meanwhile: { minute: number; side: "attacker" | "defender"; text: string }[] }
const SETUPS: Setup[] = [
  { id: "demo-ridge", title: "Raid on the ridge", attacker: "Ilse Varga", defender: "Tomas Reyk", plot: 8128, biome: "mountain", troops: 6, iron: 12, fuel: 6, bonus: 8, morale: false, level: 2, works: [{ type: "turret", level: 2 }, { type: "shield_gen", level: 1 }], hazard: false, stores: { iron: 640, fuel: 310, crystal: 40 }, minutes: 10, meanwhile: [{ minute: 3, side: "defender", text: "Tomas Reyk raised a shield generator. It counts from the next battle" }, { minute: 6, side: "attacker", text: "Ilse Varga collected from another base" }] },
  { id: "demo-wall", title: "The wall that held", attacker: "KRONOS", defender: "Nara Solberg", plot: 4410, biome: "mountain", troops: 9, iron: 20, fuel: 10, bonus: 0, morale: true, level: 4, works: [{ type: "fortress", level: 2 }, { type: "turret", level: 3 }], hazard: false, stores: { iron: 900, fuel: 200, crystal: 10 }, minutes: 10, meanwhile: [{ minute: 4, side: "defender", text: "Nara Solberg repaired a wall" }] },
  { id: "demo-debris", title: "Under falling debris", attacker: "Dayo Okoro", defender: "SPECTRE", plot: 15002, biome: "plains", troops: 4, iron: 10, fuel: 5, bonus: 4, morale: false, level: 3, works: [{ type: "turret", level: 3 }], hazard: true, stores: { iron: 420, fuel: 260, crystal: 75 }, minutes: 10, meanwhile: [] },
];

/** A fight as close as the rules allow: the defence is set where chance alone decides. */
const CLOSE: Setup = { id: "demo-close", title: "Decided by fortune", attacker: "Idris Kael", defender: "VANGUARD", plot: 11873, biome: "forest", troops: 5, iron: 0, fuel: 0, bonus: 0, morale: false, level: 3, works: [{ type: "turret", level: 1 }], hazard: false, stores: { iron: 300, fuel: 150, crystal: 20 }, minutes: 10, meanwhile: [{ minute: 8, side: "attacker", text: "Idris Kael trained an officer" }] };

export function demoBattles() {
  const start = Date.UTC(2026, 11, 29, 2, 0, 0);
  const settle = (s: Setup) => {
    const seed = hashSeed(s.id, start), r = resolveBattle({ battleId: s.id, attackerId: "a", defenderId: "d", plotId: s.plot, troopsCommitted: s.troops, resourcesBurned: { iron: s.iron, fuel: s.fuel }, commanderBonus: s.bonus, moraleDebuffActive: s.morale, defenseLevel: s.level, biome: s.biome, improvements: s.works, orbitalHazardActive: s.hazard, randomSeed: seed });
    // What a battle row keeps: the strength before chance.
    const attackerPower = Math.round((r.attackerPower / (1 + r.randFactor / 100)) * 1e6) / 1e6;
    return { seed, r, attackerPower };
  };
  // The smallest force for which chance turns the result.
  const close = Array.from({ length: 400 }, (_, i) => ({ ...CLOSE, troops: 1 + Math.floor(i / 40), iron: i % 40})).find((c) => { const x = settle(c); return x.attackerPower > x.r.defenderPower !== (x.r.outcome === "attacker_wins"); });
  if (!close) throw new Error("no battle that chance decides");
  return [...SETUPS, close].map((s) => {
    const { seed, r, attackerPower } = settle(s), again = resolveBattleFromPowers(attackerPower, r.defenderPower, seed), won = again.outcome === "attacker_wins", take = (n: number) => (won ? Math.floor(n * PILLAGE_RATE) : 0);
    const battle: FinishedBattle = {
      id: s.id, startTs: start, attackerPower, defenderPower: r.defenderPower, troops: s.troops, burned: { iron: s.iron, fuel: s.fuel, crystal: 0 }, led: s.bonus > 0, influenceDamage: 0,
      snapshot: { profile: { targetDefense: { defenseLevel: s.level, biome: s.biome, improvements: s.works, orbitalHazardActive: s.hazard }, modifiers: s.morale ? [{ source: "debuff.morale", kind: "multiplier", scope: "attacker", value: 75 }] : [] } } as unknown as FinishedBattle["snapshot"],
      replay: { attackerName: s.attacker, defenderName: s.defender, randFactor: again.randFactor, outcome: again.outcome, plotId: s.plot, biome: s.biome, spoils: { iron: take(s.stores.iron), fuel: take(s.stores.fuel), crystal: take(s.stores.crystal) }, resolvedAt: start + s.minutes * 60_000 },
      meanwhile: s.meanwhile.map((m) => ({ ts: start + m.minute * 60_000, side: m.side, text: m.text })),
    };
    const archive = buildReplayArchive(battle), fault = checkReplay(archive);
    if (fault) throw new Error(`${s.id}: ${fault}`);
    return { id: s.id, title: s.title, views: { attacker: replayFor(archive, "attacker"), defender: replayFor(archive, "defender"), spectator: replayFor(archive, "spectator") } };
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const to = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../client/src/replay-lab/battles.json");
  writeFileSync(to, JSON.stringify(demoBattles(), null, 1) + "\n"); console.log("written", to);
}
