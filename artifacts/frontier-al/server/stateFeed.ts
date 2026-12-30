/**
 * One in-memory copy of the game state for all readers, remembering what changed
 * at which version. It replaces a full database read and a full send per client.
 * The database stays authoritative: this only remembers what it last said.
 */
import { createHash, randomUUID } from "node:crypto";
import type { GameState, LandParcel, Player } from "@shared/schema";
import { WORLD_FIELDS, packParcel, packParcels, type Delta, type PackedParcels, type Snapshot, type SyncStamp, type World } from "@shared/stateSync";
import { redactParcelResources, redactPlayerEconomics, scopeEvents, scopeGameStateFor } from "./stateScope";
import { battleForViewer } from "./battlefront/disclosure";

interface Tracked<T> {
  value: T;
  /** What the owner sees, and the version at which it last changed. */
  full: string;
  fullAt: number;
  /** The same for everyone else. */
  open: string;
  openAt: number;
}

type PackedRow = PackedParcels["rows"][number][1];
/** After this many plots packed again, the common values may have moved: choose them afresh. */
const REPACK_AFTER = 5_000;

type Seen = Record<string, unknown>;
interface TrackedParcel {
  value: LandParcel;
  /** The fields as last compared: plain values as they are, lists and records as text. */
  seen: Seen;
  /** The version at which the owner's view last changed, and everyone else's. */
  fullAt: number;
  openAt: number;
}

/** What redaction hides of an owned plot: a change in these alone is news to its owner only. */
const HIDDEN = new Set(Object.keys(redactParcelResources({} as LandParcel)));

/** A field as compared. ASCEND accrues continuously; only a change of 0.01 or more is worth sending. */
function cell(key: string, v: unknown): unknown {
  if (typeof v === "object" && v !== null) return Array.isArray(v) && !v.length ? "[]" : JSON.stringify(v);
  return key === "ascendAccumulated" && v !== undefined ? Math.floor((v as number) * 100) : v;
}

function seenOf(p: LandParcel): Seen {
  const seen = { ...p } as unknown as Seen; // a copy keeps the shape, which keeps comparing fast
  for (const key in seen) seen[key] = cell(key, seen[key]);
  return seen;
}

/** Who has something new to see: nobody, the owner, or everybody. An unowned plot has nothing to hide. */
function news(was: Seen, now: Seen): "none" | "owner" | "all" {
  let found: "none" | "owner" = "none";
  for (const key in now) {
    if (was[key] === cell(key, now[key])) continue;
    if (!now.ownerId || !HIDDEN.has(key)) return "all";
    found = "owner";
  }
  for (const key in was) if (now[key] === undefined && was[key] !== undefined) return "all";
  return found;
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
  private parcels = new Map<string, TrackedParcel>();
  private players = new Map<string, Tracked<Player>>();
  private battles = new Map<string, Tracked<GameState["battles"][number]>>();
  private sections = new Map<string, { key: string; at: number }>();
  private world: World | null = null;
  private rowOf = new Map<string, number>();
  /** Every plot packed as a stranger sees it, and the version that shows. Only plots changed since are packed again. */
  private strangers: { version: number; template: PackedParcels["template"]; rows: Map<number, PackedRow>; repacked: number } | null = null;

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
      this.strangers = null;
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
      const was = this.parcels.get(p.id);
      if (!was) {
        this.parcels.set(p.id, { value: p, seen: seenOf(p), fullAt: next, openAt: next });
        changed = true;
        continue;
      }
      was.value = p;
      const who = news(was.seen, p as unknown as Seen);
      if (who === "none") continue;
      was.seen = seenOf(p);
      was.fullAt = next;
      if (who === "all") was.openAt = next;
      changed = true;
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

  /** The unchanging part of every plot, or null before the first load. */
  worldFile(): World | null {
    return this.world;
  }

  snapshot(viewer: string | null): Snapshot {
    const { parcels: _, ...rest } = scopeGameStateFor({ ...this.state!, parcels: [] }, viewer);
    return {
      kind: "snapshot",
      sync: { ...this.head, viewer },
      world: this.world!.hash,
      parcels: this.packedFor(viewer),
      rest,
    };
  }

  /** The strangers' view, shared by all viewers, with this viewer's own plots put in as they are. */
  private packedFor(viewer: string | null): PackedParcels {
    const state = this.state!, world = this.world!, { template, rows } = this.asStranger();
    if (viewer === null) return { template, rows: [...rows] };
    const own = new Map(rows);
    for (const p of state.parcels) if (p.ownerId === viewer) { const at = this.rowOf.get(p.id)!; own.set(at, packParcel(p, world.rows[at], template) ?? {}); }
    return { template, rows: [...own] };
  }

  private asStranger() {
    const kept = this.strangers, world = this.world!;
    if (kept && kept.repacked < REPACK_AFTER) {
      if (kept.version === this.version) return kept;
      const changed: LandParcel[] = [];
      for (const t of this.parcels.values()) if (t.openAt > kept.version) changed.push(redactParcelResources(t.value));
      // A plot without a value the template gives would be unpacked with that value: then everything is packed anew.
      const fits = changed.every((p) => Object.keys(kept.template).every((key) => (p as unknown as Seen)[key] !== undefined));
      if (fits) {
        for (const p of changed) { const at = this.rowOf.get(p.id)!, row = packParcel(p, world.rows[at], kept.template); if (row) kept.rows.set(at, row); else kept.rows.delete(at); }
        kept.version = this.version; kept.repacked += changed.length;
        return kept;
      }
    }
    const { template, rows } = packParcels(this.state!.parcels.map(redactParcelResources), world, this.rowOf);
    return (this.strangers = { version: this.version, template, rows: new Map(rows), repacked: 0 });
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
      battles: Array.from(this.battles.values()).filter((t) => t.fullAt > from).map((t) => battleForViewer(t.value, viewer)),
      sections: sections as Delta["sections"],
    };
  }
}
