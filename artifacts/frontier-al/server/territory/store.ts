/**
 * Persistence for Living Territory. Every change to resources goes through
 * `mutate` or `claimStarter`, which hold the player's row lock so two requests
 * can never spend or be paid the same resources twice.
 */
import { STARTER_FOOD, emptyStock, newBase, type BaseState, type Stock } from "@shared/territory";
import type { BiomeType } from "@shared/schema";

export class TerritoryError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface PlotRow {
  id: string;
  plotId: number;
  lat: number;
  lng: number;
  biome: BiomeType;
  richness: number;
  ownerId: string | null;
  activeBattleId: string | null;
  purchasePriceAlgo: number | null;
  influence: number;
  defenseLevel: number;
  /** Purchased plot yield upgrade (1 = none); the base production honours it. */
  yieldMultiplier: number;
}

export interface BaseRow {
  ownerId: string;
  state: BaseState;
}

export interface TerritoryPlayer {
  food: number;
  research: number;
  starterClaimedAt: number | null;
  collections: number;
  lastSeenAt: number | null;
}

export interface Snapshot {
  inventory: Stock;
  player: TerritoryPlayer;
  plots: { plot: PlotRow; base: BaseRow | null }[];
}

export interface Mutation<T> {
  base?: BaseState;
  /** Signed change to the player's inventory, whole units. */
  delta?: Partial<Stock>;
  collected?: boolean;
  result: T;
}

export interface MutateContext {
  inventory: Stock;
  plot: PlotRow;
  base: BaseRow | null;
}

export interface TerritoryStore {
  snapshot(playerId: string): Promise<Snapshot>;
  mutate<T>(playerId: string, parcelId: string, fn: (ctx: MutateContext) => Mutation<T>): Promise<T>;
  claimStarter(playerId: string, parcelId: string | null, now: number): Promise<PlotRow>;
  allBases(): Promise<{ plot: PlotRow; base: BaseRow }[]>;
  touch(playerId: string, now: number): Promise<void>;
}

export function newTerritoryPlayer(): TerritoryPlayer {
  return { food: 0, research: 0, starterClaimedAt: null, collections: 0, lastSeenAt: null };
}

export function canStart(plot: PlotRow): boolean {
  return !plot.ownerId && !plot.activeBattleId && plot.purchasePriceAlgo !== null && plot.biome !== "water";
}

/** Plots good enough to hand a new player when they did not pick one. */
export function isGoodStarter(plot: PlotRow): boolean {
  return canStart(plot) && (plot.biome === "plains" || plot.biome === "forest") && plot.richness >= 70;
}

export const STARTER_TAKEN = "You have already used your free starter territory";
export const STARTER_HAS_LAND = "You already own territory";
export const STARTER_UNAVAILABLE = "That plot cannot be claimed as a starter";

// ── In-memory implementation (tests, and dev without a database) ─────────────

/** The parts of the game storage the in-memory store reads and writes by reference. */
export interface MemoryWorld {
  getPlayer(id: string): Promise<{ iron: number; fuel: number; crystal: number; ownedParcels: string[]; territoriesCaptured: number } | undefined>;
  getParcel(id: string): Promise<(PlotRow & { ownerType?: string | null }) | undefined>;
  listParcels(): Promise<(PlotRow & { ownerType?: string | null })[]>;
}

export class MemoryTerritoryStore implements TerritoryStore {
  private bases = new Map<string, BaseRow>();
  private players = new Map<string, TerritoryPlayer>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private world: MemoryWorld) {}

  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private meta(playerId: string): TerritoryPlayer {
    let p = this.players.get(playerId);
    if (!p) this.players.set(playerId, (p = newTerritoryPlayer()));
    return p;
  }

  private async player(playerId: string) {
    const p = await this.world.getPlayer(playerId);
    if (!p) throw new TerritoryError("Player not found", 404);
    return p;
  }

  private async inventory(playerId: string): Promise<Stock> {
    const p = await this.player(playerId);
    const meta = this.meta(playerId);
    return { ...emptyStock(), iron: p.iron, fuel: p.fuel, crystal: p.crystal, food: meta.food, research: meta.research };
  }

  async snapshot(playerId: string): Promise<Snapshot> {
    const owned = (await this.world.listParcels()).filter((p) => p.ownerId === playerId);
    return {
      inventory: await this.inventory(playerId),
      player: { ...this.meta(playerId) },
      plots: owned.map((plot) => ({ plot, base: this.bases.get(plot.id) ?? null })),
    };
  }

  mutate<T>(playerId: string, parcelId: string, fn: (ctx: MutateContext) => Mutation<T>): Promise<T> {
    return this.locked(async () => {
      const plot = await this.world.getParcel(parcelId);
      if (!plot) throw new TerritoryError("Plot not found", 404);
      if (plot.ownerId !== playerId) throw new TerritoryError("You don't own this territory", 403);
      const out = fn({ inventory: await this.inventory(playerId), plot, base: this.bases.get(parcelId) ?? null });
      const p = await this.player(playerId);
      const meta = this.meta(playerId);
      p.iron += out.delta?.iron ?? 0;
      p.fuel += out.delta?.fuel ?? 0;
      p.crystal += out.delta?.crystal ?? 0;
      meta.food += out.delta?.food ?? 0;
      meta.research += out.delta?.research ?? 0;
      if (out.collected) meta.collections += 1;
      if (out.base) this.bases.set(parcelId, { ownerId: playerId, state: out.base });
      return out.result;
    });
  }

  claimStarter(playerId: string, parcelId: string | null, now: number): Promise<PlotRow> {
    return this.locked(async () => {
      const player = await this.player(playerId);
      const meta = this.meta(playerId);
      if (meta.starterClaimedAt) throw new TerritoryError(STARTER_TAKEN, 409);
      const all = await this.world.listParcels();
      if (all.some((p) => p.ownerId === playerId)) throw new TerritoryError(STARTER_HAS_LAND, 409);
      const plot = parcelId ? await this.world.getParcel(parcelId) : all.find(isGoodStarter);
      if (!plot || !canStart(plot)) throw new TerritoryError(STARTER_UNAVAILABLE, 409);
      plot.ownerId = playerId;
      plot.ownerType = "player";
      plot.purchasePriceAlgo = null;
      player.ownedParcels.push(plot.id);
      player.territoriesCaptured += 1;
      meta.starterClaimedAt = now;
      meta.food += STARTER_FOOD;
      this.bases.set(plot.id, { ownerId: playerId, state: newBase(now) });
      return plot;
    });
  }

  async allBases(): Promise<{ plot: PlotRow; base: BaseRow }[]> {
    const out: { plot: PlotRow; base: BaseRow }[] = [];
    for (const [parcelId, base] of Array.from(this.bases)) {
      const plot = await this.world.getParcel(parcelId);
      if (plot && plot.ownerId === base.ownerId) out.push({ plot, base });
    }
    return out;
  }

  async touch(playerId: string, now: number): Promise<void> {
    this.meta(playerId).lastSeenAt = now;
  }
}
