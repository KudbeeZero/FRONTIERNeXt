/**
 * Wire format for keeping a client's copy of the world current without
 * resending it: a fixed "world" file, a packed snapshot, then deltas. Shared so
 * the server's encoding and the client's decoding cannot drift apart.
 */
import type { Battle, GameState, LandParcel, Player } from "./schema";

/** Set when the world is seeded. A parcel that differs anyway sends its new value. */
export const WORLD_FIELDS = ["id", "plotId", "lat", "lng", "biome", "richness"] as const;

export interface World {
  hash: string;
  /** One row per parcel, columns in WORLD_FIELDS order. */
  rows: unknown[][];
}

export interface SyncStamp {
  /** Changes when the server restarts or rows disappear: deltas cannot span it. */
  epoch: string;
  version: number;
  /** Whose view this is (fog of war). A different viewer needs a new snapshot. */
  viewer: string | null;
}

type Fields = Record<string, unknown>;

export interface PackedParcels {
  /** The most common value of each field that every parcel has. */
  template: Fields;
  /** [world row, fields that differ from the world file and the template] */
  rows: [number, Fields][];
}

export interface Snapshot {
  kind: "snapshot";
  sync: SyncStamp;
  world: string;
  parcels: PackedParcels;
  rest: Omit<GameState, "parcels">;
}

export interface Delta {
  kind: "delta";
  sync: SyncStamp;
  /** Holds every change made after this version. */
  from: number;
  parcels: LandParcel[];
  players: Player[];
  battles: Battle[];
  sections: Partial<GameState>;
}

export const formatSince = (s: SyncStamp) => `${s.epoch}:${s.version}:${s.viewer ?? ""}`;

export function parseSince(value: unknown): SyncStamp | null {
  if (typeof value !== "string") return null;
  const [epoch, version, ...viewer] = value.split(":");
  const n = Number(version);
  if (!epoch || !Number.isInteger(n) || n < 0) return null;
  return { epoch, version: n, viewer: viewer.join(":") || null };
}

const same = (a: unknown, b: unknown) =>
  a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

/** Arrays in the template must not be shared between parcels. */
const copy = (v: unknown) => (Array.isArray(v) ? v.slice() : v);

export function packParcels(parcels: LandParcel[], world: World, rowOf: Map<string, number>): PackedParcels {
  const list = parcels as unknown as Fields[];
  const fixed = new Set<string>(WORLD_FIELDS);
  const template: Fields = {};
  for (const key of Object.keys(list[0] ?? {})) {
    if (fixed.has(key)) continue;
    const counts = new Map<string, { n: number; value: unknown }>();
    let everywhere = true;
    for (const p of list) {
      const value = p[key];
      if (value === undefined) { everywhere = false; break; }
      const k = JSON.stringify(value);
      const found = counts.get(k);
      if (found) found.n++;
      else counts.set(k, { n: 1, value });
    }
    if (!everywhere) continue;
    let best: { n: number; value: unknown } | undefined;
    for (const c of Array.from(counts.values())) if (!best || c.n > best.n) best = c;
    if (best) template[key] = best.value;
  }

  const rows: [number, Fields][] = [];
  for (const p of list) {
    const index = rowOf.get(p.id as string)!;
    const base = world.rows[index];
    const diff: Fields = {};
    let differs = false;
    WORLD_FIELDS.forEach((key, column) => {
      if (!same(p[key], base[column])) { diff[key] = p[key]; differs = true; }
    });
    for (const key in p) {
      if (fixed.has(key) || p[key] === undefined) continue;
      if (key in template && same(p[key], template[key])) continue;
      diff[key] = p[key];
      differs = true;
    }
    if (differs) rows.push([index, diff]);
  }
  return { template, rows };
}

export function unpackParcels(world: World, packed: PackedParcels): LandParcel[] {
  const diffs = new Map(packed.rows);
  const template = Object.entries(packed.template);
  return world.rows.map((row, index) => {
    const parcel: Fields = {};
    for (let c = 0; c < WORLD_FIELDS.length; c++) parcel[WORLD_FIELDS[c]] = row[c];
    for (const [key, value] of template) parcel[key] = copy(value);
    return Object.assign(parcel, diffs.get(index)) as unknown as LandParcel;
  });
}

function upsert<T extends { id: string }>(list: T[], changes: T[], at: Map<string, number>): T[] {
  if (!changes.length) return list;
  const next = list.slice();
  for (const item of changes) {
    const i = at.get(item.id);
    if (i === undefined) at.set(item.id, next.push(item) - 1);
    else next[i] = item;
  }
  return next;
}

const positions = (list: { id: string }[]) => new Map(list.map((x, i) => [x.id, i]));

/**
 * Apply a delta. Objects that did not change keep their identity, and a delta
 * with nothing in it but the clock returns the same state object.
 */
export function applyDelta(state: GameState, delta: Delta, parcelAt = positions(state.parcels)): GameState {
  const { lastUpdateTs, ...sections } = delta.sections;
  if (!delta.parcels.length && !delta.players.length && !delta.battles.length && !Object.keys(sections).length) {
    return state;
  }
  return {
    ...state,
    ...delta.sections,
    parcels: upsert(state.parcels, delta.parcels, parcelAt),
    players: upsert(state.players, delta.players, positions(state.players)),
    battles: upsert(state.battles, delta.battles, positions(state.battles)),
  };
}
