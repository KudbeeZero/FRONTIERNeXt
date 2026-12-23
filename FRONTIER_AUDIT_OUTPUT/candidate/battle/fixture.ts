/** Shared scenario for tests and the demo: two players, an ally, a defended plot with neighbours. Pure data; time is explicit. */
import { SimWorld } from "./world.ts";
import { BattleEngine, MemoryStore, type EventStore } from "./machine.ts";

export const T0 = 1_800_000_000_000, MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export function makeWorld(): SimWorld {
  const w = new SimWorld();
  w.commanders.set("alice", { id: "cmd-alice-reaper", attackBonus: 30, defenseBonus: 5, genesisProfileId: "gp-alice" });
  w.commanders.set("bob", { id: "cmd-bob-sentinel", attackBonus: 10, defenseBonus: 20, genesisProfileId: "gp-bob" });
  w.grant("alice", { iron: 400, fuel: 300, crystal: 50 }, 40);
  w.grant("bob", { iron: 300, fuel: 200, crystal: 30 }, 25);
  w.grant("carol", { iron: 100, fuel: 100, crystal: 10 }, 15);
  w.grant("dave", { iron: 50, fuel: 50, crystal: 0 }, 5);
  for (const p of ["alice", "bob", "carol", "dave"]) { w.firstActive.set(p, T0 - 30 * DAY); w.lastActive.set(p, T0 - HOUR); }
  w.ally("bob", "carol");
  w.addPlot({ plotId: 1001, ownerId: "bob", biome: "plains", baseDefenceLevel: 5, improvements: [{ type: "turret", level: 1 }, { type: "shield_gen", level: 1 }, { type: "radar", level: 1 }], lat: 10, lng: 10, stored: { iron: 200, fuel: 100, crystal: 40 } });
  w.addPlot({ plotId: 1002, ownerId: "bob", biome: "forest", baseDefenceLevel: 3, improvements: [], lat: 10.01, lng: 10.01, stored: { iron: 50, fuel: 20, crystal: 5 } });
  w.addPlot({ plotId: 1003, ownerId: "dave", biome: "mountain", baseDefenceLevel: 2, improvements: [], lat: 10.02, lng: 10, stored: { iron: 20, fuel: 10, crystal: 0 } });
  w.addPlot({ plotId: 2001, ownerId: "alice", biome: "plains", baseDefenceLevel: 4, improvements: [], lat: 9.9, lng: 9.9, stored: { iron: 100, fuel: 50, crystal: 0 } });
  return w;
}
export function makeEngine(world = makeWorld(), store: EventStore = new MemoryStore()) { return new BattleEngine(store, world); }

/** Plan + commit a standard battle at `t`. Returns the battle id. */
export function launch(e: BattleEngine, t: number, o: { actor?: string; plotId?: number; objective?: any; commit?: any; key?: string; sourcePlotId?: number } = {}) {
  const key = o.key ?? "plan-1", actor = o.actor ?? "alice";
  const p = e.handle({ kind: "PLAN", actor, idempotencyKey: key, plotId: o.plotId ?? 1001, objective: o.objective ?? "full_assault", commit: o.commit ?? { troops: 20, iron: 40, fuel: 30, crystal: 10 }, sourcePlotId: o.sourcePlotId }, t);
  if (!p.ok) throw new Error(`plan failed: ${p.code} ${p.message}`);
  const c = e.handle({ kind: "COMMIT", actor, battleId: p.battleId, idempotencyKey: key + ":commit" }, t + 1000);
  if (!c.ok) throw new Error(`commit failed: ${c.code} ${c.message}`);
  return p.battleId;
}
