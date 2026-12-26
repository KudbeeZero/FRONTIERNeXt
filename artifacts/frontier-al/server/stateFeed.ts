/**
 * One in-memory copy of the game state for all readers, remembering what changed
 * at which version. It replaces a full database read and a full send per client.
 * The database stays authoritative: this only remembers what it last said.
 */
import { createHash, randomUUID } from "node:crypto";
import type { GameState, LandParcel, Player } from "@shared/schema";
import { WORLD_FIELDS, packParcels, type Delta, type Snapshot, type SyncStamp, type World } from "@shared/stateSync";
import { redactParcelResources, redactPlayerEconomics, scopeEvents, scopeGameStateFor } from "./stateScope";

interface Tracked<T> {
  value: T;
  /** What the owner sees, and the version at which it last changed. */
  full: string;
  fullAt: number;
  /** The same for everyone else. */
  open: string;
  openAt: number;
}

/** ASCEND accrues continuously; only a change of 0.01 or more is worth sending. */
function parcelKey(p: LandParcel): string {
  return JSON.stringify(
    p.ascendAccumulated ? { ...p, ascendAccumulated: Math.floor(p.ascendAccumulated * 100) } : p,
  );
}

/** The database returns plots in no fixed order; that is not a change. */
function playerKey(p: Player): string {
  return JSON.stringify({ ...p, ownedParcels: [...p.ownedParcels].sort() });
}

export class StateFeed {
  private epoch: string = randomUUID();
  private version = 0;
  private generation = 1;
  private loadedGeneration = 0;
  private loadedAt = 0;
  private inflight: Promise<void> | null = null;
  private state: GameState | null = null;
  private parcels = new Map<string, Tracked<LandParcel>>();
  private players = new Map<string, Tracked<Player>>();
  private battles = new Map<string, Tracked<GameState["battles"][number]>>();
  private sections = new Map<string, { key: string; at: number }>();
  private world: World | null = null;
  private rowOf = new Map<string, number>();

  constructor(
    private readonly load: () => Promise<GameState>,
    private readonly maxAgeMs = 2_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Something was written: the next reader must see the database again. */
  markStale(): void {
    this.generation++;
  }

  /** The state, at most maxAgeMs old and never older than the last write. */
  async refresh(): Promise<GameState> {
    const wanted = this.generation;
    while (this.loadedGeneration < wanted || this.now() - this.loadedAt >= this.maxAgeMs) {
      this.inflight ??= this.reload().finally(() => { this.inflight = null; });
      await this.inflight;
      if (this.loadedGeneration >= wanted) break;
    }
    return this.state!;
  }

  private async reload(): Promise<void> {
    const generation = this.generation;
    const startedAt = this.now();
    this.apply(await this.load());
    this.loadedGeneration = generation;
    this.loadedAt = startedAt;
  }

  get head(): { epoch: string; version: number } {
    return { epoch: this.epoch, version: this.version };
  }

  private apply(state: GameState): void {
    if (this.lost(this.parcels, state.parcels) || this.lost(this.players, state.players) || this.lost(this.battles, state.battles)) {
      this.epoch = randomUUID();
      this.parcels.clear();
      this.players.clear();
      this.battles.clear();
      this.sections.clear();
      this.world = null;
    }
    const next = this.version + 1;
    let changed = false;
    const track = <T extends { id: string }>(map: Map<string, Tracked<T>>, value: T, full: string, open: string) => {
      const was = map.get(value.id);
      if (!was) {
        map.set(value.id, { value, full, fullAt: next, open, openAt: next });
        changed = true;
        return;
      }
      was.value = value;
      if (was.full !== full) { was.full = full; was.fullAt = next; changed = true; }
      if (was.open !== open) { was.open = open; was.openAt = next; changed = true; }
    };

    for (const p of state.parcels) {
      const full = parcelKey(p);
      // An unowned plot has nothing to hide, so there is no second view to compare.
      track(this.parcels, p, full, p.ownerId ? parcelKey(redactParcelResources(p)) : full);
    }
    for (const p of state.players) {
      const full = playerKey(p);
      track(this.players, p, full, p.isAI ? full : playerKey(redactPlayerEconomics(p)));
    }
    for (const b of state.battles) {
      const key = JSON.stringify(b);
      track(this.battles, b, key, key);
    }
    for (const [name, value] of Object.entries(state)) {
      if (name === "parcels" || name === "players" || name === "battles" || name === "lastUpdateTs") continue;
      const key = JSON.stringify(value) ?? "";
      if (this.sections.get(name)?.key !== key) {
        this.sections.set(name, { key, at: next });
        changed = true;
      }
    }
    this.state = state;
    if (changed) this.version = next;
    if (!this.world) this.buildWorld(state.parcels);
  }

  private lost(map: Map<string, unknown>, list: { id: string }[]): boolean {
    let kept = 0;
    for (const item of list) if (map.has(item.id)) kept++;
    return kept < map.size;
  }

  private buildWorld(parcels: LandParcel[]): void {
    const sorted = [...parcels].sort((a, b) => a.plotId - b.plotId);
    const rows = sorted.map((p) => WORLD_FIELDS.map((key) => p[key]));
    this.world = { hash: createHash("sha256").update(JSON.stringify(rows)).digest("hex").slice(0, 16), rows };
    this.rowOf = new Map(sorted.map((p, i) => [p.id, i]));
  }

  worldFile(): World {
    return this.world!;
  }

  snapshot(viewer: string | null): Snapshot {
    const { parcels, ...rest } = scopeGameStateFor(this.state!, viewer);
    return {
      kind: "snapshot",
      sync: { ...this.head, viewer },
      world: this.world!.hash,
      parcels: packParcels(parcels, this.world!, this.rowOf),
      rest,
    };
  }

  /** Changes after `since` as `viewer` sees them, or null when only a snapshot will do. */
  delta(since: SyncStamp, viewer: string | null): Delta | null {
    if (since.epoch !== this.epoch || since.viewer !== viewer || since.version > this.version) return null;
    const from = since.version;
    const state = this.state!;
    const parcels: LandParcel[] = [];
    for (const t of Array.from(this.parcels.values())) {
      const own = viewer !== null && t.value.ownerId === viewer;
      if ((own ? t.fullAt : t.openAt) > from) parcels.push(own ? t.value : redactParcelResources(t.value));
    }
    const players: Player[] = [];
    for (const t of Array.from(this.players.values())) {
      const all = t.value.isAI || t.value.id === viewer;
      if ((all ? t.fullAt : t.openAt) > from) players.push(all ? t.value : redactPlayerEconomics(t.value));
    }
    const sections: Record<string, unknown> = { lastUpdateTs: state.lastUpdateTs };
    for (const [name, s] of Array.from(this.sections.entries())) {
      if (s.at > from) sections[name] = name === "events" ? scopeEvents(state, viewer) : state[name as keyof GameState];
    }
    return {
      kind: "delta",
      sync: { ...this.head, viewer },
      from,
      parcels,
      players,
      battles: Array.from(this.battles.values()).filter((t) => t.fullAt > from).map((t) => t.value),
      sections: sections as Delta["sections"],
    };
  }
}
