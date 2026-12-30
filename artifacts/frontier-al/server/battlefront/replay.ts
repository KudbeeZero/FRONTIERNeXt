/**
 * GET /api/battlefront/battles/:battleId/replay: a settled battle, to watch again. Reads only. Who is asking comes from the
 * login, never from the request; what each side may see is decided in shared/battleReplay.ts.
 */
import { eq } from "drizzle-orm";
import { replayFor, type ReplayArchive } from "@shared/battleReplay";
import type { BattleSnapshot } from "@shared/combatProfile";
import { db } from "../db";
import { battles, parcels, players } from "../db-schema";
import { buildReplayArchive, loadReplay } from "../engine/battle/replayArchive";
import { objectStore } from "../objectStore/config";
import type { ObjectStore } from "../objectStore/store";
import { storage } from "../storage";

type Row = typeof battles.$inferSelect;

/** From the lasting records. The battle's own row is enough: without its replay row only what was taken stays unknown. */
async function fromRecords(row: Row): Promise<ReplayArchive | null> {
  const [kept, [attacker], [defender], [plot]] = await Promise.all([
    storage.getPersistedBattleReplay(row.id),
    db.select({ name: players.name }).from(players).where(eq(players.id, row.attackerId)),
    row.defenderId ? db.select({ name: players.name }).from(players).where(eq(players.id, row.defenderId)) : Promise.resolve([]),
    db.select({ plotId: parcels.plotId, biome: parcels.biome }).from(parcels).where(eq(parcels.id, row.targetParcelId)),
  ]);
  if (!kept && !plot) return null;
  const snapshot = row.battleSnapshot as BattleSnapshot | null;
  return buildReplayArchive({
    id: row.id, startTs: row.startTs, attackerPower: row.attackerPower, defenderPower: row.defenderPower, troops: row.troopsCommitted,
    burned: { iron: row.resourcesBurned.iron, fuel: row.resourcesBurned.fuel, crystal: row.crystalBurned }, led: !!row.commanderId, snapshot, influenceDamage: row.influenceDamage ?? 0,
    replay: {
      attackerName: kept?.attackerName ?? attacker?.name ?? "Unknown", defenderName: kept?.defenderName ?? defender?.name ?? "Unclaimed",
      randFactor: row.randFactor ?? 0, outcome: row.outcome as "attacker_wins" | "defender_wins",
      plotId: kept?.plotId ?? plot.plotId, biome: kept?.biome ?? snapshot?.profile?.targetDefense?.biome ?? plot.biome, resolvedAt: kept?.resolvedAt ?? row.resolveTs,
      spoils: kept && { iron: kept.pillagedIron, fuel: kept.pillagedFuel, crystal: kept.pillagedCrystal },
    },
  });
}

let shelf: ObjectStore | null | undefined;
/** The private storage, when there is one. A wrong setting never takes replays away: the records answer. */
function privateShelf(): ObjectStore | null {
  if (shelf === undefined) try { shelf = objectStore("private"); } catch (e) { shelf = null; console.error("[replay] object storage is not used:", e instanceof Error ? e.message : "wrong settings"); }
  return shelf;
}

export async function replayOf(viewerId: string, battleId: string, store: ObjectStore | null = privateShelf()) {
  const [row] = await db.select().from(battles).where(eq(battles.id, battleId));
  if (!row || row.status !== "resolved" || !row.outcome) return null;
  const found = await loadReplay(store, row.id, () => fromRecords(row));
  return found && { replay: replayFor(found.replay, viewerId === row.attackerId ? "attacker" : viewerId === row.defenderId ? "defender" : "spectator") };
}
