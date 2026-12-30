/**
 * Game operations on territories. The server's clock is the only clock; the
 * rules themselves live in shared/territory.ts.
 */
import {
  advise,
  capacityOf,
  collectStock,
  emptyStock,
  newBase,
  powerOf,
  ratesPerMinute,
  settle,
  startBuild,
  terrainOf,
  tutorialSteps,
  TERRITORY_RESOURCES,
  type BaseState,
  type BuildingType,
  type MapBase,
  type Stock,
  type Terrain,
  type TerritoryOverview,
  type TerritoryView,
} from "@shared/territory";
import { NO_GRANT, rollBaseRewards, type RewardGrant } from "@shared/baseRewards";
import { RARE_MINERAL_DROP_RATES, type BiomeType, type RareMineralType } from "@shared/schema";
import { TerritoryError, type BaseRow, type PlotRow, type RewardRoom, type TerritoryStore } from "./store";

/**
 * Keep only what the player has room for, so the reported grant is exactly what is
 * stored. (Progress is spent either way: a full vault does not bank the roll.)
 */
/** True when the player has room for at least one thing this biome can drop. */
export function canStoreAnyDrop(room: RewardRoom, biome: BiomeType): boolean {
  if (room.lootBoxSlots > 0) return true;
  return Object.keys(RARE_MINERAL_DROP_RATES[biome] ?? {}).some((m) => (room.vaultRoom[m as RareMineralType] ?? 0) > 0);
}

export function clampGrant(grant: RewardGrant, room: RewardRoom): RewardGrant {
  const minerals: RewardGrant["minerals"] = {};
  for (const [m, n] of Object.entries(grant.minerals) as [RareMineralType, number][]) {
    const kept = Math.min(n, room.vaultRoom[m] ?? 0);
    if (kept > 0) minerals[m] = kept;
  }
  return { ...grant, minerals, lootBoxes: Math.min(grant.lootBoxes, room.lootBoxSlots) };
}

/**
 * The base as this owner sees it. A captured base keeps its buildings, but the
 * old owner's uncollected stock and unfinished construction are lost.
 */
export function stateFor(base: BaseRow | null, playerId: string, now: number): BaseState {
  if (!base) return newBase(now);
  if (base.ownerId === playerId) return base.state;
  return { ...newBase(now), buildings: base.state.buildings };
}

/** The land as it produces for this player: with the crew they posted here, never with a previous owner's. */
export function terrainFor(plot: PlotRow, base: BaseRow | null, playerId: string): Terrain {
  const terrain = terrainOf(plot.biome, plot.richness, plot.yieldMultiplier);
  return base?.crew && base.ownerId === playerId ? { ...terrain, crew: base.crew } : terrain;
}

function viewOf(plot: PlotRow, state: BaseState, inventory: Stock, now: number, terrain: Terrain): TerritoryView {
  const base = settle(state, terrain, now);
  return {
    parcelId: plot.id,
    plotId: plot.plotId,
    lat: plot.lat,
    lng: plot.lng,
    terrain,
    influence: plot.influence,
    defenseLevel: plot.defenseLevel,
    underAttack: !!plot.activeBattleId,
    base,
    rates: ratesPerMinute(base.buildings, terrain),
    capacity: capacityOf(base.buildings, terrain.crew),
    power: powerOf(base.buildings, terrain.crew),
    advice: advise({ base, terrain, inventory }),
  };
}

export async function getOverview(
  store: TerritoryStore,
  playerId: string,
  now: number,
  starterEnabled: boolean,
): Promise<TerritoryOverview> {
  const snap = await store.snapshot(playerId);

  // A newly captured base has to be written once, or its clock never starts.
  for (const p of snap.plots) {
    if (p.base && p.base.ownerId !== playerId) {
      const adopted = stateFor(p.base, playerId, now);
      await store.mutate(playerId, p.plot.id, () => ({ base: adopted, result: null }));
      p.base = { ownerId: playerId, state: adopted };
    }
  }

  const territories = snap.plots
    .map((p) => viewOf(p.plot, stateFor(p.base, playerId, now), snap.inventory, now, terrainFor(p.plot, p.base, playerId)))
    .sort((a, b) => a.plotId - b.plotId);

  // The overview's advice is for the territory that most needs the player.
  const rank = { build: 0, collect: 1, wait: 2, done: 3, claim_starter: 4 } as const;
  const top = [...territories].sort((a, b) => rank[a.advice.code] - rank[b.advice.code])[0];

  return {
    serverNow: now,
    inventory: snap.inventory,
    starterAvailable: starterEnabled && !snap.player.starterClaimedAt && territories.length === 0,
    collections: snap.player.collections,
    territories,
    advice: top ? top.advice : advise({ base: null, terrain: null, inventory: snap.inventory }),
    tutorial: tutorialSteps({
      territories: territories.map((t) => t.base),
      hasTerritory: territories.length > 0,
      collections: snap.player.collections,
    }),
  };
}

export async function build(
  store: TerritoryStore,
  playerId: string,
  parcelId: string,
  building: BuildingType,
  targetLevel: number,
  now: number,
): Promise<TerritoryView> {
  return store.mutate(playerId, parcelId, ({ inventory, plot, base }) => {
    const terrain = terrainFor(plot, base, playerId);
    const settled = settle(stateFor(base, playerId, now), terrain, now);
    const started = startBuild(settled, building, targetLevel, inventory, now, terrain.crew);
    if (!started.ok) throw new TerritoryError(started.error, 409);
    const delta: Partial<Stock> = {};
    const left = { ...inventory };
    for (const r of TERRITORY_RESOURCES) {
      const spent = started.cost[r] ?? 0;
      if (spent) delta[r] = -spent;
      left[r] -= spent;
    }
    return { base: started.state, delta, result: viewOf(plot, started.state, left, now, terrain) };
  });
}

export async function collect(
  store: TerritoryStore,
  playerId: string,
  parcelId: string,
  now: number,
  /** The server's random source (a test can pass its own). */
  rng: () => number = Math.random,
): Promise<{ moved: Stock; territory: TerritoryView; rewards: RewardGrant }> {
  return store.mutate(playerId, parcelId, ({ inventory, plot, base, rewardRoom }) => {
    const terrain = terrainFor(plot, base, playerId);
    const settled = settle(stateFor(base, playerId, now), terrain, now);
    const { state: collectedState, moved } = collectStock(settled);
    const after = { ...inventory };
    for (const r of TERRITORY_RESOURCES) after[r] += moved[r];
    // Rare drops come only from this base's own production (a Mine must exist, and
    // the collection must have moved something); see shared/baseRewards.ts.
    // If the player could not store any drop at all (vaults and loot boxes full), the
    // banked progress is kept instead of being rolled into nothing.
    const hasMine = (settled.buildings.mine ?? 0) > 0 && canStoreAnyDrop(rewardRoom, plot.biome);
    const rolled = hasMine
      ? rollBaseRewards({ progress: collectedState.rewardProgress ?? 0, biome: plot.biome, moved, rng })
      : { grant: NO_GRANT, progressLeft: collectedState.rewardProgress ?? 0 };
    const grant = clampGrant(rolled.grant, rewardRoom);
    const state = { ...collectedState, rewardProgress: rolled.progressLeft };
    const paid = rolled.grant.rolls > 0;
    return {
      base: state,
      delta: moved,
      collected: TERRITORY_RESOURCES.some((r) => moved[r] > 0),
      rewards: paid ? { ...grant, collectedAt: now, moved } : undefined,
      result: { moved, territory: viewOf(plot, state, after, now, terrain), rewards: grant },
    };
  });
}

export async function getMapBases(store: TerritoryStore, now: number): Promise<MapBase[]> {
  const rows = await store.allBases();
  return rows
    .map(({ plot, base }) => {
      const s = settle({ ...base.state, stock: emptyStock() }, terrainOf(plot.biome, plot.richness, plot.yieldMultiplier), now);
      return {
        parcelId: plot.id,
        plotId: plot.plotId,
        lat: plot.lat,
        lng: plot.lng,
        ownerId: base.ownerId,
        buildings: s.buildings,
        constructing: s.construction?.type ?? null,
        construction: s.construction
          ? { level: s.construction.level, startedAt: s.construction.startedAt, completesAt: s.construction.completesAt }
          : null,
      };
    })
    .filter((b) => b.constructing || Object.keys(b.buildings).length > 0);
}
