/**
 * What a base produced is computed only when it is needed, from the plot's CURRENT yield, richness and biome. So whoever
 * changes one of those must first settle the base with the old values, in the same transaction; otherwise the change
 * also rewrites the hours before it.
 *
 *   const site = await lockSite(tx, parcelId);   // after any player locks, before reading the plot
 *   ...read the plot, decide the change...
 *   await site.settle(now);                      // just before writing the new yield, richness or biome
 *
 * Lock order everywhere: players, then the base, then the plot (DbTerritoryStore.mutate takes the first two and then
 * reads the plot). With the base locked no collection can run in between, and with the plot locked two changes at once
 * cannot overwrite each other.
 */
import { eq } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/node-postgres";
import { parcels, territoryBases } from "../db-schema";
import { settle, terrainOf, type BaseState } from "@shared/territory";
import type { BiomeType } from "@shared/schema";
import { toBase } from "./dbStore";

type DB = ReturnType<typeof drizzle>;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export async function lockSite(tx: Tx, parcelId: string): Promise<{ settle(now: number): Promise<void> }> {
  const [row] = await tx.select().from(territoryBases).where(eq(territoryBases.parcelId, parcelId)).for("update");
  const [plot] = await tx
    .select({ ownerId: parcels.ownerId, biome: parcels.biome, richness: parcels.richness, yieldMultiplier: parcels.yieldMultiplier })
    .from(parcels).where(eq(parcels.id, parcelId)).for("update");
  return {
    async settle(now) {
      // No base, or one its new owner has not opened yet (the old stock is lost then): nothing to settle.
      if (!row || !plot || row.ownerId !== plot.ownerId) return;
      const state: BaseState = settle(toBase(row).state, terrainOf(plot.biome as BiomeType, plot.richness, plot.yieldMultiplier), now);
      await tx.update(territoryBases).set({
        buildings: state.buildings,
        construction: state.construction,
        stock: state.stock,
        accruedAt: state.accruedAt,
        rewardProgress: state.rewardProgress ?? 0,
      }).where(eq(territoryBases.parcelId, parcelId));
    },
  };
}
