/**
 * Seeded synthetic territories and event timelines. SYNTHETIC: no real player, base or database is involved.
 * Every start state is reachable under the game's build rules and every event is one the game accepts.
 */
import {
  BUILDING_TYPES, MAX_BUILDING_LEVEL, TERRITORY_RESOURCES, buildBlocker, buildSeconds, capacityOf, emptyStock, powerOf, terrainOf,
  type BaseState, type Buildings, type BuildingType, type Terrain,
} from "@shared/territory";
import type { BiomeType } from "@shared/schema";

export const HORIZONS = { "0h": 0, "1h": 3_600_000, "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 } as const;
export type Horizon = keyof typeof HORIZONS;
export const DENSITIES = ["sparse", "mixed", "dense"] as const;
export type Density = (typeof DENSITIES)[number];

/** Events per base per hour. "mixed" is a population: mostly dormant, some moderate, a few busy. */
export const EVENT_RATE: Record<Density, readonly { share: number; perHour: number }[]> = {
  sparse: [{ share: 0.9, perHour: 0 }, { share: 0.1, perHour: 0.05 }],
  mixed: [{ share: 0.6, perHour: 0 }, { share: 0.3, perHour: 0.2 }, { share: 0.1, perHour: 4 }],
  dense: [{ share: 1, perHour: 10 }],
};
/** A timeline is bounded so a 30-day dense base stays runnable; a truncated case says so. */
export const MAX_EVENTS_PER_CASE = 2000;

export type BenchEvent =
  | { id: string; atMs: number; kind: "collect" }
  | { id: string; atMs: number; kind: "build"; building: BuildingType };

export interface TerritoryCase {
  caseId: string;
  terrain: Terrain;
  start: BaseState;
  t0Ms: number;
  targetMs: number;
  perHour: number;
  truncated: boolean;
  events: BenchEvent[];
}
export interface Workload { seed: number; density: Density; horizon: Horizon; count: number; cases: TerritoryCase[] }

/** mulberry32: small, seeded, identical on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BIOMES: readonly BiomeType[] = ["plains", "forest", "swamp", "water", "volcanic", "mountain", "tundra", "desert"];
const T0 = Date.UTC(2027, 0, 1);

function startState(next: () => number): BaseState {
  const int = (n: number) => Math.floor(next() * n);
  const hq = 1 + int(MAX_BUILDING_LEVEL);
  const buildings: Buildings = { headquarters: hq };
  for (const t of BUILDING_TYPES) if (t !== "headquarters") buildings[t] = int(hq + 1);
  const cap = capacityOf(buildings);
  const full = next() < 0.15;
  const stock = emptyStock();
  for (const r of TERRITORY_RESOURCES) stock[r] = full ? cap : int(cap);
  let base: BaseState = { buildings, construction: null, stock, accruedAt: T0, rewardProgress: int(60) / 10 };
  if (next() < 0.2) {
    const open = BUILDING_TYPES.filter((t) => !buildBlocker(base, t));
    if (open.length) {
      const type = open[int(open.length)];
      const level = (buildings[type] ?? 0) + 1;
      const length = buildSeconds(type, level) * 1000;
      const startedAt = T0 - int(length);
      base = { ...base, construction: { type, level, startedAt, completesAt: startedAt + length } };
    }
  }
  return base;
}

function timeline(next: () => number, caseId: string, start: BaseState, perHour: number, targetMs: number): { events: BenchEvent[]; truncated: boolean } {
  const events: BenchEvent[] = [];
  if (perHour === 0) return { events, truncated: false };
  // The planned levels mirror the game's rules, so every build event is one the game will accept.
  const levels: Buildings = { ...start.buildings };
  let busyUntil = 0;
  if (start.construction) { levels[start.construction.type] = start.construction.level; busyUntil = start.construction.completesAt; }
  let at = T0;
  for (;;) {
    at += Math.max(1, Math.round(-Math.log(1 - next()) * (3_600_000 / perHour)));
    if (at >= targetMs) return { events, truncated: false };
    if (events.length === MAX_EVENTS_PER_CASE) return { events, truncated: true };
    const id = `${caseId}-e${events.length}`;
    const open = at >= busyUntil && next() < 0.2
      ? BUILDING_TYPES.filter((t) => !buildBlocker({ ...start, buildings: levels, construction: null }, t))
      : [];
    if (open.length === 0) { events.push({ id, atMs: at, kind: "collect" }); continue; }
    const building = open[Math.floor(next() * open.length)];
    const level = (levels[building] ?? 0) + 1;
    levels[building] = level;
    busyUntil = at + buildSeconds(building, level) * 1000;
    events.push({ id, atMs: at, kind: "build", building });
  }
}

export function generateWorkload(input: { seed: number; density: Density; horizon: Horizon; count: number }): Workload {
  const next = rng(input.seed * 1009 + DENSITIES.indexOf(input.density) * 31 + Object.keys(HORIZONS).indexOf(input.horizon));
  const targetMs = T0 + HORIZONS[input.horizon];
  const cases = Array.from({ length: input.count }, (_, i): TerritoryCase => {
    const caseId = `${input.density}-${input.horizon}-${input.seed}-${i}`;
    const terrain = terrainOf(BIOMES[Math.floor(next() * BIOMES.length)], 40 + Math.floor(next() * 61));
    const start = startState(next);
    let pick = next();
    const perHour = (EVENT_RATE[input.density].find((c) => (pick -= c.share) < 0) ?? EVENT_RATE[input.density][0]).perHour;
    return { caseId, terrain, start, t0Ms: T0, targetMs, perHour, ...timeline(next, caseId, start, perHour, targetMs) };
  });
  return { ...input, cases };
}

/** What the generated fleet actually contains, so a report never claims a condition it does not have. */
export function profileOf(w: Workload) {
  const count = (f: (c: TerritoryCase) => boolean) => w.cases.filter(f).length;
  return {
    territories: w.cases.length,
    events: w.cases.reduce((n, c) => n + c.events.length, 0),
    dormant: count((c) => c.events.length === 0),
    busy: count((c) => c.perHour >= 4),
    truncated: count((c) => c.truncated),
    powerShort: count((c) => powerOf(c.start.buildings).efficiency < 1),
    startsAtCap: count((c) => TERRITORY_RESOURCES.some((r) => c.start.stock[r] >= capacityOf(c.start.buildings))),
    constructing: count((c) => c.start.construction !== null),
  };
}
