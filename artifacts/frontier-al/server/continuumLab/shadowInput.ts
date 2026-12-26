/**
 * What the engine is told: the starting state and a list of events, each with the terms that hold from then on. The terms are
 * worked out here as exact fractions from the plot and its buildings, separately from the game's float64 `ratesPerMinute`.
 */
import { BUILDING_TYPES, TERRITORY_RESOURCES, type Buildings, type Construction, type Terrain, type TerritoryResource } from "@shared/territory";
import { REWARD_PROGRESS_CAP, REWARD_ROLL_MINUTES } from "@shared/baseRewards";
import { meant, radd, rat, rdiv, rmul, toWire, type Fraction, type Rat } from "@shared/continuumShadow";

export function exactRates(b: Buildings, t: Terrain): Record<TerritoryResource, Rat> {
  const lv = (k: keyof Buildings) => rat(BigInt(b[k] ?? 0));
  const times = (...xs: Rat[]) => xs.reduce(rmul);
  const n = (x: number) => rat(BigInt(x));
  const supply = radd(rmul(n(10), lv("headquarters")), rmul(n(25), lv("power_plant")));
  const demand = [rmul(n(8), lv("mine")), rmul(n(5), lv("farm")), rmul(n(12), lv("research_facility")), rmul(n(2), lv("warehouse"))].reduce(radd);
  const efficiency = demand.n * supply.d > supply.n * demand.d ? rdiv(supply, demand) : n(1);
  const rich = rdiv(meant(t.richness), n(100)), y = meant(t.yield);
  return {
    iron: times(n(8), lv("mine"), meant(t.ore), rich, efficiency, y),
    crystal: times(lv("mine"), meant(t.crystal), rich, efficiency, y),
    fuel: times(n(4), lv("power_plant"), meant(t.fuel), y),
    food: times(n(5), lv("farm"), meant(t.fertility), efficiency),
    research: times(n(2), lv("research_facility"), efficiency),
  };
}

export interface Terms { rates: Record<TerritoryResource, Fraction>; cap: Fraction; buildings: Buildings; construction: { type: string; level: number; startedAtMs: string; completesAtMs: string } | null }
export function termsOf(buildings: Buildings, terrain: Terrain, c: Construction | null): Terms {
  const rates = exactRates(buildings, terrain), minute = rat(60_000n);
  return {
    rates: Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, toWire(rdiv(rates[r], minute))])) as Terms["rates"],
    cap: { num: String(100 + 200 * (buildings.headquarters ?? 0) + 400 * (buildings.warehouse ?? 0)), den: "1" },
    buildings: Object.fromEntries(BUILDING_TYPES.map((b) => [b, buildings[b] ?? 0])),
    construction: c && { type: c.type, level: c.level, startedAtMs: String(c.startedAt), completesAtMs: String(c.completesAt) },
  };
}

/** The session's history as the engine sees it. Only appended to; every question is answered from the start. */
export class EventLog {
  private readonly entries: ({ id: string; atMs: string; seq: number } & ({ kind: "collect" } | ({ kind: "production" } & Terms)))[] = [];
  /** `opening`: what was already there at `t0`. A synthetic territory starts empty; one of the real game does not. */
  constructor(private readonly t0: number, private readonly first: Terms, private readonly opening?: { stock: Record<TerritoryResource, Rat>; progress: Rat }) {}
  get size() { return this.entries.length; }
  private place(at: number) {
    const last = this.entries.at(-1), atMs = String(at);
    return { id: `e${this.entries.length}`, atMs, seq: last?.atMs === atMs ? last.seq + 1 : 0 };
  }
  collect(at: number) { this.entries.push({ ...this.place(at), kind: "collect" }); }
  terms(at: number, terms: Terms) { this.entries.push({ ...this.place(at), kind: "production", ...terms }); }
  input(target: number) {
    const zero = { num: "0", den: "1" };
    return {
      schema: "continuum-territory-input/3", t0Ms: String(this.t0), targetMs: String(target), ...this.first,
      stock: Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, this.opening ? toWire(this.opening.stock[r]) : zero])),
      reward: { progress: this.opening ? toWire(this.opening.progress) : zero, rollMs: toWire(rmul(meant(REWARD_ROLL_MINUTES), rat(60_000n))), progressCap: toWire(meant(REWARD_PROGRESS_CAP)) },
      events: [...this.entries],
    };
  }
}
