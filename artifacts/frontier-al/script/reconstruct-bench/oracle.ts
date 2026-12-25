/**
 * The territory rules in exact arithmetic, written apart from settle(): the interval is divided at every event in
 * time order. A construction completes at its own millisecond; at the same instant it is applied before a rate change.
 * Constants are the decimals the game's source states.
 */
import { BUILDING_TYPES, TERRITORY_RESOURCES, type BaseState, type Buildings, type Terrain, type TerritoryResource } from "@shared/territory";
import { MINE_COOLDOWN_MS } from "@shared/schema";
import { R, add, div, max, meant, min, mul, rat, sub } from "./exact";

export interface RateChange { atMs: number; terrain: Terrain }
export interface OracleState { buildings: Buildings; construction: BaseState["construction"]; stock: Record<TerritoryResource, R>; rewardProgress: R; accruedAt: number; segments: number }

const ZERO = rat(0n);
export const ROLL_MINUTES = rat(BigInt(2 * MINE_COOLDOWN_MS), 60_000n);
export const PROGRESS_CAP = div(rat(60n), ROLL_MINUTES);
const lv = (b: Buildings, t: (typeof BUILDING_TYPES)[number]) => BigInt(b[t] ?? 0);
export const capacity = (b: Buildings) => rat(100n + 200n * lv(b, "headquarters") + 400n * lv(b, "warehouse"));

export function exactRates(b: Buildings, terrain: Terrain): Record<TerritoryResource, R> {
  const supply = 10n * lv(b, "headquarters") + 25n * lv(b, "power_plant");
  const demand = 8n * lv(b, "mine") + 5n * lv(b, "farm") + 12n * lv(b, "research_facility") + 2n * lv(b, "warehouse");
  const efficiency = demand > supply ? rat(supply, demand) : rat(1n);
  const rich = div(meant(terrain.richness), rat(100n));
  const y = meant(terrain.yield ?? 1);
  const product = (...xs: R[]) => xs.reduce(mul, rat(1n));
  return {
    iron: product(rat(8n * lv(b, "mine")), meant(terrain.ore), rich, efficiency, y),
    crystal: product(rat(lv(b, "mine")), meant(terrain.crystal), rich, efficiency, y),
    fuel: product(rat(4n * lv(b, "power_plant")), meant(terrain.fuel), y),
    food: product(rat(5n * lv(b, "farm")), meant(terrain.fertility), efficiency),
    research: product(rat(2n * lv(b, "research_facility")), efficiency),
  };
}

export function oracle(start: BaseState, terrain: Terrain, targetMs: number, changes: RateChange[] = []): OracleState {
  let now = start.accruedAt;
  let current = terrain;
  let buildings = start.buildings;
  let construction = start.construction;
  let progress = meant(start.rewardProgress ?? 0);
  const stock = Object.fromEntries(TERRITORY_RESOURCES.map((r) => [r, meant(start.stock[r])])) as OracleState["stock"];
  let segments = 0;

  const produce = (until: number) => {
    if (until <= now) return;
    segments++;
    const minutes = rat(BigInt(until - now), 60_000n);
    const cap = capacity(buildings);
    const rates = exactRates(buildings, current);
    if (lv(buildings, "mine") > 0n) {
      const room = (r: "iron" | "crystal") => (rates[r].n > 0n ? max(ZERO, div(sub(cap, stock[r]), rates[r])) : ZERO);
      const productive = min(minutes, max(room("iron"), room("crystal")));
      progress = min(PROGRESS_CAP, add(max(ZERO, progress), div(productive, ROLL_MINUTES)));
    }
    for (const r of TERRITORY_RESOURCES) stock[r] = max(stock[r], min(cap, add(stock[r], mul(rates[r], minutes))));
    now = until;
  };
  const complete = () => { buildings = { ...buildings, [construction!.type]: construction!.level }; construction = null; };

  for (const change of [...changes].sort((a, b) => a.atMs - b.atMs)) {
    if (change.atMs > targetMs) break;
    if (construction && construction.completesAt <= change.atMs) { produce(construction.completesAt); complete(); }
    produce(change.atMs);
    current = change.terrain;
  }
  if (construction && construction.completesAt <= targetMs) { produce(construction.completesAt); complete(); }
  produce(targetMs);
  return { buildings, construction, stock, rewardProgress: progress, accruedAt: targetMs, segments };
}
