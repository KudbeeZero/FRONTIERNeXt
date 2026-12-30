import { randomUUID } from "node:crypto";
import { and, desc, eq, gte, isNotNull, isNull, inArray, sql } from "drizzle-orm";
import type { drizzle } from "drizzle-orm/node-postgres";
import {
  parcels as parcelsTable,
  players as playersTable,
  lootBoxInventory,
  territoryBases,
  territoryPlayers,
  territoryRewards,
} from "../db-schema";
import { officerEffectsOn } from "../officers/config";
import { STARTER_FOOD, emptyStock, newBase, type BaseState, type Crew, type Stock } from "@shared/territory";
import { LOOT_BOX_INVENTORY_CAP, RARE_MINERAL_VAULT_CAP, type BiomeType, type LootBoxTier, type RareMineralType } from "@shared/schema";
import {
  STARTER_HAS_LAND,
  STARTER_TAKEN,
  STARTER_UNAVAILABLE,
  TerritoryError,
  canStart,
  newTerritoryPlayer,
  type BaseRow,
  type MutateContext,
  type Mutation,
  type PlotRow,
  type RewardRecord,
  type Snapshot,
  type TerritoryPlayer,
  type TerritoryStore,
} from "./store";

type DB = ReturnType<typeof drizzle>;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

const plotColumns = {
  id: parcelsTable.id,
  plotId: parcelsTable.plotId,
  lat: parcelsTable.lat,
  lng: parcelsTable.lng,
  biome: parcelsTable.biome,
  richness: parcelsTable.richness,
  ownerId: parcelsTable.ownerId,
  activeBattleId: parcelsTable.activeBattleId,
  purchasePriceAlgo: parcelsTable.purchasePriceAlgo,
  influence: parcelsTable.influence,
  defenseLevel: parcelsTable.defenseLevel,
  yieldMultiplier: parcelsTable.yieldMultiplier,
};

const toPlot = (r: Omit<PlotRow, "biome"> & { biome: string }): PlotRow => ({ ...r, biome: r.biome as BiomeType });

function toBase(r: typeof territoryBases.$inferSelect): BaseRow {
  return {
    ownerId: r.ownerId,
    crew: officerEffectsOn() ? (r.crew as Crew | null) : null,
    state: {
      buildings: r.buildings as BaseState["buildings"],
      construction: (r.construction as BaseState["construction"]) ?? null,
      stock: { ...emptyStock(), ...(r.stock as Partial<Stock>) },
      accruedAt: r.accruedAt,
      rewardProgress: r.rewardProgress ?? 0,
    },
  };
}

function toMeta(r: typeof territoryPlayers.$inferSelect | undefined): TerritoryPlayer {
  if (!r) return newTerritoryPlayer();
  return {
    food: r.food,
    research: r.research,
    starterClaimedAt: r.starterClaimedAt,
    collections: r.collections,
    lastSeenAt: r.lastSeenAt,
  };
}

export class DbTerritoryStore implements TerritoryStore {
  constructor(private db: DB) {}

  /** Lock the player row (serialises all of this player's territory writes). */
  private async lockPlayer(tx: Tx, playerId: string) {
    const [player] = await tx.select().from(playersTable).where(eq(playersTable.id, playerId)).for("update");
    if (!player) throw new TerritoryError("Player not found", 404);
    await tx.insert(territoryPlayers).values({ playerId }).onConflictDoNothing();
    const [meta] = await tx.select().from(territoryPlayers).where(eq(territoryPlayers.playerId, playerId));
    return { player, meta: toMeta(meta) };
  }

  private async saveBase(tx: Tx, parcelId: string, ownerId: string, state: BaseState) {
    const row = {
      ownerId,
      buildings: state.buildings,
      construction: state.construction,
      stock: state.stock,
      accruedAt: state.accruedAt,
      rewardProgress: state.rewardProgress ?? 0,
    };
    await tx
      .insert(territoryBases)
      .values({ parcelId, ...row })
      // Officers belong to the player who posted them: a base that changes hands starts without a crew.
      .onConflictDoUpdate({ target: territoryBases.parcelId, set: { ...row, crew: sql`CASE WHEN ${territoryBases.ownerId} = ${ownerId} THEN ${territoryBases.crew} END` } });
  }

  async snapshot(playerId: string): Promise<Snapshot> {
    const [player] = await this.db.select().from(playersTable).where(eq(playersTable.id, playerId));
    if (!player) throw new TerritoryError("Player not found", 404);
    const [metaRow] = await this.db.select().from(territoryPlayers).where(eq(territoryPlayers.playerId, playerId));
    const meta = toMeta(metaRow);
    const plots = (await this.db.select(plotColumns).from(parcelsTable).where(eq(parcelsTable.ownerId, playerId))).map(toPlot);
    const bases = plots.length
      ? await this.db.select().from(territoryBases).where(inArray(territoryBases.parcelId, plots.map((p) => p.id)))
      : [];
    const byParcel = new Map(bases.map((b) => [b.parcelId, toBase(b)]));
    return {
      inventory: {
        ...emptyStock(),
        iron: player.iron,
        fuel: player.fuel,
        crystal: player.crystal,
        food: meta.food,
        research: meta.research,
      },
      player: meta,
      plots: plots.map((plot) => ({ plot, base: byParcel.get(plot.id) ?? null })),
    };
  }

  async mutate<T>(playerId: string, parcelId: string, fn: (ctx: MutateContext) => Mutation<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const { player, meta } = await this.lockPlayer(tx, playerId);
      const [plotRow] = await tx.select(plotColumns).from(parcelsTable).where(eq(parcelsTable.id, parcelId));
      if (!plotRow) throw new TerritoryError("Plot not found", 404);
      if (plotRow.ownerId !== playerId) throw new TerritoryError("You don't own this territory", 403);
      const [baseRow] = await tx.select().from(territoryBases).where(eq(territoryBases.parcelId, parcelId)).for("update");

      const [{ unopened }] = await tx
        .select({ unopened: sql<number>`count(*)::int` })
        .from(lootBoxInventory)
        .where(and(eq(lootBoxInventory.playerId, playerId), isNull(lootBoxInventory.openedAt)));
      const room = (have: number) => Math.max(0, RARE_MINERAL_VAULT_CAP - have);

      const out = fn({
        rewardRoom: {
          lootBoxSlots: Math.max(0, LOOT_BOX_INVENTORY_CAP - unopened),
          vaultRoom: {
            xenorite: room(player.xenoriteVault),
            void_shard: room(player.voidShardVault),
            plasma_core: room(player.plasmaCoreVault),
            dark_matter: room(player.darkMatterVault),
          },
        },
        inventory: {
          ...emptyStock(),
          iron: player.iron,
          fuel: player.fuel,
          crystal: player.crystal,
          food: meta.food,
          research: meta.research,
        },
        plot: toPlot(plotRow),
        base: baseRow ? toBase(baseRow) : null,
      });

      const d = out.delta ?? {};
      if (d.iron || d.fuel || d.crystal) {
        await tx
          .update(playersTable)
          .set({
            iron: sql`${playersTable.iron} + ${d.iron ?? 0}`,
            fuel: sql`${playersTable.fuel} + ${d.fuel ?? 0}`,
            crystal: sql`${playersTable.crystal} + ${d.crystal ?? 0}`,
            // Lifetime "mined" totals (and the Mine Resources mission) count what a base collection moved.
            // Builds spend resources (negative delta) and never set `collected`.
            ...(out.collected
              ? {
                  totalIronMined: sql`${playersTable.totalIronMined} + ROUND(${d.iron ?? 0}::numeric)`,
                  totalFuelMined: sql`${playersTable.totalFuelMined} + ROUND(${d.fuel ?? 0}::numeric)`,
                  totalCrystalMined: sql`${playersTable.totalCrystalMined} + ROUND(${d.crystal ?? 0}::numeric)`,
                }
              : {}),
          })
          .where(eq(playersTable.id, playerId));
      }
      if (d.food || d.research || out.collected) {
        await tx
          .update(territoryPlayers)
          .set({
            food: sql`${territoryPlayers.food} + ${d.food ?? 0}`,
            research: sql`${territoryPlayers.research} + ${d.research ?? 0}`,
            collections: sql`${territoryPlayers.collections} + ${out.collected ? 1 : 0}`,
          })
          .where(eq(territoryPlayers.playerId, playerId));
      }
      const rw = out.rewards;
      if (rw) {
        const m = rw.minerals as Partial<Record<RareMineralType, number>>;
        if (m.xenorite || m.void_shard || m.plasma_core || m.dark_matter) {
          await tx
            .update(playersTable)
            .set({
              ...(m.xenorite ? { xenoriteVault: sql`LEAST(${playersTable.xenoriteVault} + ${m.xenorite}, ${RARE_MINERAL_VAULT_CAP})` } : {}),
              ...(m.void_shard ? { voidShardVault: sql`LEAST(${playersTable.voidShardVault} + ${m.void_shard}, ${RARE_MINERAL_VAULT_CAP})` } : {}),
              ...(m.plasma_core ? { plasmaCoreVault: sql`LEAST(${playersTable.plasmaCoreVault} + ${m.plasma_core}, ${RARE_MINERAL_VAULT_CAP})` } : {}),
              ...(m.dark_matter ? { darkMatterVault: sql`LEAST(${playersTable.darkMatterVault} + ${m.dark_matter}, ${RARE_MINERAL_VAULT_CAP})` } : {}),
            })
            .where(eq(playersTable.id, playerId));
        }
        for (let i = 0; i < rw.lootBoxes; i++) {
          await tx.insert(lootBoxInventory).values({ id: randomUUID(), playerId, tier: rw.lootBoxTier as LootBoxTier, awardedAt: rw.collectedAt, openedAt: null });
        }
        await tx.insert(territoryRewards).values({
          id: randomUUID(), playerId, parcelId, collectedAt: rw.collectedAt, rolls: rw.rolls,
          minerals: rw.minerals, lootBoxes: rw.lootBoxes, lootBoxTier: rw.lootBoxTier, moved: rw.moved,
        });
      }
      if (out.base) await this.saveBase(tx, parcelId, playerId, out.base);
      return out.result;
    });
  }

  async rewardHistory(playerId: string, limit = 20): Promise<RewardRecord[]> {
    const rows = await this.db
      .select()
      .from(territoryRewards)
      .where(eq(territoryRewards.playerId, playerId))
      .orderBy(desc(territoryRewards.collectedAt))
      .limit(limit);
    return rows.map((r) => ({
      playerId: r.playerId,
      parcelId: r.parcelId,
      collectedAt: r.collectedAt,
      rolls: r.rolls,
      minerals: r.minerals as RewardRecord["minerals"],
      lootBoxes: r.lootBoxes,
      lootBoxTier: r.lootBoxTier as LootBoxTier,
      moved: { ...emptyStock(), ...(r.moved as Partial<Stock>) },
    }));
  }

  async claimStarter(playerId: string, parcelId: string | null, now: number): Promise<PlotRow> {
    return this.db.transaction(async (tx) => {
      const { meta } = await this.lockPlayer(tx, playerId);
      if (meta.starterClaimedAt) throw new TerritoryError(STARTER_TAKEN, 409);
      const [owned] = await tx.select({ id: parcelsTable.id }).from(parcelsTable).where(eq(parcelsTable.ownerId, playerId)).limit(1);
      if (owned) throw new TerritoryError(STARTER_HAS_LAND, 409);

      const [picked] = parcelId
        ? await tx.select(plotColumns).from(parcelsTable).where(eq(parcelsTable.id, parcelId))
        : await tx
            .select(plotColumns)
            .from(parcelsTable)
            .where(
              and(
                isNull(parcelsTable.ownerId),
                isNull(parcelsTable.activeBattleId),
                isNotNull(parcelsTable.purchasePriceAlgo),
                inArray(parcelsTable.biome, ["plains", "forest"]),
                gte(parcelsTable.richness, 70),
              ),
            )
            .orderBy(sql`random()`)
            .limit(1);
      if (!picked || !canStart(toPlot(picked))) throw new TerritoryError(STARTER_UNAVAILABLE, 409);

      // Conditional claim: a purchase may have taken the plot since it was read.
      const claimed = await tx
        .update(parcelsTable)
        .set({ ownerId: playerId, ownerType: "player", purchasePriceAlgo: null, lastAscendClaimTs: now })
        .where(and(eq(parcelsTable.id, picked.id), isNull(parcelsTable.ownerId), isNull(parcelsTable.activeBattleId)))
        .returning({ id: parcelsTable.id });
      if (!claimed.length) throw new TerritoryError(STARTER_UNAVAILABLE, 409);

      await tx
        .update(playersTable)
        .set({ territoriesCaptured: sql`${playersTable.territoriesCaptured} + 1` })
        .where(eq(playersTable.id, playerId));
      await tx
        .update(territoryPlayers)
        .set({ starterClaimedAt: now, food: sql`${territoryPlayers.food} + ${STARTER_FOOD}` })
        .where(eq(territoryPlayers.playerId, playerId));
      await this.saveBase(tx, picked.id, playerId, newBase(now));
      return { ...toPlot(picked), ownerId: playerId, purchasePriceAlgo: null };
    });
  }

  /**
   * The transaction snapshot (Postgres 13+). Two equal snapshots see exactly the same committed rows, so no write can be
   * missed. Unrelated commits change it too: that costs a map read, never a stale map. Reads no table.
   */
  async mapVersion(): Promise<string> {
    const { rows } = await this.db.execute<{ v: string }>(sql`SELECT pg_current_snapshot()::text AS v`);
    return rows[0].v;
  }

  async allBases(): Promise<{ plot: PlotRow; base: BaseRow }[]> {
    const rows = await this.db
      .select({ base: territoryBases, plot: plotColumns })
      .from(territoryBases)
      .innerJoin(parcelsTable, and(eq(parcelsTable.id, territoryBases.parcelId), eq(parcelsTable.ownerId, territoryBases.ownerId)));
    return rows.map((r) => ({ plot: toPlot(r.plot), base: toBase(r.base) }));
  }

  async touch(playerId: string, now: number): Promise<void> {
    await this.db
      .insert(territoryPlayers)
      .values({ playerId, lastSeenAt: now })
      .onConflictDoUpdate({ target: territoryPlayers.playerId, set: { lastSeenAt: now } });
  }
}
