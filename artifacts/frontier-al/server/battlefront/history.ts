/** The public battle history: settled main-plot battles, newest first. What a raid took (from its lasting record) is told to its two sides only; null means "not told". */
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { battleReplays, battles, parcels, players } from "../db-schema";
import { tookPart } from "./disclosure";

export async function battleHistory(input: { limit: number; offset: number; outcome?: string; player?: string; viewer: string | null }) {
  const { limit, offset, outcome } = input;
  const resolved = await db.select({
    battle: battles, plotId: parcels.plotId, biome: battleReplays.biome, biomeNow: parcels.biome, attackerName: players.name,
    iron: battleReplays.pillagedIron, fuel: battleReplays.pillagedFuel, crystal: battleReplays.pillagedCrystal,
  }).from(battles)
    .leftJoin(battleReplays, eq(battleReplays.battleId, battles.id))
    .leftJoin(parcels, eq(parcels.id, battles.targetParcelId))
    .leftJoin(players, eq(players.id, battles.attackerId))
    .where(eq(battles.status, "resolved"))
    .orderBy(desc(battles.resolveTs));

  const defenderIds = [...new Set(resolved.flatMap((r) => r.battle.defenderId ?? []))];
  const defenders = defenderIds.length ? await db.select({ id: players.id, name: players.name }).from(players).where(inArray(players.id, defenderIds)) : [];
  const nameById = new Map(defenders.map((p) => [p.id, p.name]));

  let records = resolved.map(({ battle: b, ...r }) => ({
    id: b.id,
    attackerName: r.attackerName ?? "Unknown",
    defenderName: (b.defenderId && nameById.get(b.defenderId)) || "Unclaimed",
    plotId: r.plotId ?? 0,
    // Without a lasting record only the plot's present terrain is known.
    biome: r.biome ?? r.biomeNow ?? "plains",
    outcome: b.outcome,
    attackerPower: b.attackerPower,
    defenderPower: b.defenderPower,
    randFactor: b.randFactor ?? 0,
    ...(tookPart(b, input.viewer) ? { pillagedIron: r.iron ?? 0, pillagedFuel: r.fuel ?? 0, pillagedCrystal: r.crystal ?? 0 } : { pillagedIron: null, pillagedFuel: null, pillagedCrystal: null }),
    resolvedAt: b.resolveTs,
    startTs: b.startTs,
    resolveTs: b.resolveTs,
  }));
  if (outcome) records = records.filter((r) => r.outcome === outcome);
  const name = input.player?.toLowerCase();
  if (name) records = records.filter((r) => r.attackerName.toLowerCase().includes(name) || r.defenderName.toLowerCase().includes(name));
  return { battles: records.slice(offset, offset + limit), total: records.length, hasMore: offset + limit < records.length };
}
