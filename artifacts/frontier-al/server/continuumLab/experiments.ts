/**
 * Continuum Lab experiments: synthetic bases compared between Frontier's settle() and the external engine.
 * Synthetic only; no player, plot or database row is read or written. Ids are stable (runId = "lab-" + id).
 *
 * Base: tundra, richness 98 (the terrain of plot 220 on the local world), HQ 3, Mine 1, Farm 1, Power Plant 1,
 * Warehouse 3. Power supply 55 >= demand 19, so efficiency is 1. Cap 1900 per resource.
 * Per-minute rates: iron 6.272, crystal 0.784, fuel 7.2, food 2.5, research 0.
 *
 * Those rates are not binary fractions, so Frontier's float64 stocks carry representation error that a decimal-exact
 * engine does not (continuum-lab/2 reports it, never waives it). The PLAINS experiments use richness 100 on plains,
 * where every multiplier (1, 1, 1, fertility 1.5) and every rate is exact in binary: there a difference can only be a
 * difference of rules, which is what a construction boundary is meant to test.
 */
import { terrainOf, type BaseState } from "@shared/territory";
import type { LabExperiment } from "./engineAdapter";

const T0 = 1_798_761_600_000; // 2027-01-01T00:00:00Z, on the hour grid
const terrain = terrainOf("tundra", 98, 1);
const plains = terrainOf("plains", 100, 1);
const plainsQuarter = terrainOf("plains", 25, 1);
const mountainQuarter = terrainOf("mountain", 25, 1);
const mountainLow = terrainOf("mountain", 5, 1);
const H = 3_600_000;
const empty = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
const start = (over: Partial<BaseState> = {}): BaseState => ({
  buildings: { headquarters: 3, mine: 1, farm: 1, power_plant: 1, warehouse: 3 },
  construction: null,
  stock: { iron: 40, fuel: 25, crystal: 5, food: 30, research: 0 },
  accruedAt: T0,
  rewardProgress: 0,
  ...over,
});

export const LAB_EXPERIMENTS: readonly LabExperiment[] = [
  { id: "ex-constant-rate-1h", title: "constant-rate production for one hour", horizon: "1h", t0Ms: T0, terrain, start: start() },
  { id: "ex-cap-saturation-24h", title: "storage cap saturation over one day", horizon: "24h", t0Ms: T0, terrain, start: start() },
  // Reward progress below its cap: iron and crystal start near full, so the mine stops being productive inside the hour.
  // Crystal room 19.6 / 0.784 per minute = exactly 25 minutes (iron's room is shorter), so the exact progress is 2.5.
  {
    id: "ex-reward-partial-1h",
    title: "reward progress when the mine fills after 25 minutes",
    horizon: "1h",
    t0Ms: T0,
    terrain,
    start: start({ stock: { iron: 1880, fuel: 25, crystal: 1880.4, food: 30, research: 0 } }),
  },
  // Crystal room 30 / 0.784 = 375/9.8 minutes: the exact progress 375/98 has no terminating decimal, so no float64 equals it.
  {
    id: "ex-reward-fraction-1h",
    title: "reward progress whose exact value has no terminating decimal",
    horizon: "1h",
    t0Ms: T0,
    terrain,
    start: start({ stock: { iron: 1880, fuel: 25, crystal: 1870, food: 30, research: 0 } }),
  },
  {
    id: "ex-construction-boundary-24h",
    title: "a Mine upgrade completes 5 hours into the window (rates change at the boundary)",
    horizon: "24h",
    t0Ms: T0,
    terrain,
    start: start({ construction: { type: "mine", level: 2, startedAt: T0, completesAt: T0 + 5 * 3_600_000 } }),
  },
  // The boundary exactly at the target: Frontier applies the level (completesAt <= now) with no production after it.
  {
    id: "ex-construction-at-target-1h",
    title: "a Mine upgrade completes exactly at the end of the hour",
    horizon: "1h",
    t0Ms: T0,
    terrain,
    start: start({ construction: { type: "mine", level: 2, startedAt: T0, completesAt: T0 + 3_600_000 } }),
  },
  // Every base below obeys the game's build rule (buildBlocker): a Headquarters first, no building above its level.
  // Retired 2026-12-25: ex-power-boundary-24h and ex-warehouse-boundary-24h started from bases the game cannot reach
  // (buildings above the Headquarters level). Their recorded runs are kept as evidence, not served as current.
  //
  // PLAINS, richness 25. HQ 2 supplies 20 power; Mine 2 + Research Facility 2 demand 40: efficiency exactly 1/2
  // (iron 2, crystal 0.25, research 2 per minute). A Power Plant (level 1 <= HQ 2) completes at +20h: supply 45,
  // efficiency 1 (iron 4, crystal 0.5, fuel 4, research 4). Cap 500. Crystal 0.25 x 1200 + 0.5 x 240 = 420 never fills.
  {
    id: "ex-power-boundary-hq2-24h",
    title: "a Power Plant completes 20 hours in: power efficiency rises from 1/2 to 1 (plains, exact in binary)",
    horizon: "24h",
    t0Ms: T0,
    terrain: plainsQuarter,
    start: start({
      buildings: { headquarters: 2, mine: 2, research_facility: 2 },
      stock: { ...empty },
      construction: { type: "power_plant", level: 1, startedAt: T0, completesAt: T0 + 20 * H },
    }),
  },
  // PLAINS, richness 100. HQ 3, Mine 1, Power Plant 1, Warehouse 1: cap 1100, efficiency 1 (iron 8, crystal 1, fuel 4).
  // The cap binds before the boundary (crystal at 1100 min); Warehouse 2 completes at +20h and the cap becomes 1500.
  // Crystal then grows for 240 minutes: 1340.
  {
    id: "ex-warehouse-boundary-hq3-24h",
    title: "the storage cap binds, then a Warehouse completes 20 hours in and raises it (plains, exact in binary)",
    horizon: "24h",
    t0Ms: T0,
    terrain: plains,
    start: start({
      buildings: { headquarters: 3, mine: 1, power_plant: 1, warehouse: 1 },
      stock: { ...empty },
      construction: { type: "warehouse", level: 2, startedAt: T0, completesAt: T0 + 20 * H },
    }),
  },
  // LONG HORIZONS. Mountain (crystal multiplier 0.5), HQ 3, Mine 1, Power Plant 1, Warehouse 3: cap 1900, efficiency 1.
  // Crystal is kept below the cap for the whole window, so the final value tests the long integration itself.
  // 7 d, richness 25: crystal 0.125 per minute x 10080 = 1260.
  {
    id: "ex-long-7d",
    title: "seven days of production with crystal never reaching the cap (mountain, exact in binary)",
    horizon: "7d",
    t0Ms: T0,
    terrain: mountainQuarter,
    start: start({ buildings: { headquarters: 3, mine: 1, power_plant: 1, warehouse: 3 }, stock: { ...empty } }),
  },
  // 7 d with a boundary: Mine 2 completes at +144h, crystal 0.125 -> 0.25 per minute: 1080 + 360 = 1440.
  {
    id: "ex-long-boundary-7d",
    title: "seven days, a Mine upgrade completes on day 7 (mountain, exact in binary)",
    horizon: "7d",
    t0Ms: T0,
    terrain: mountainQuarter,
    start: start({
      buildings: { headquarters: 3, mine: 1, power_plant: 1, warehouse: 3 },
      stock: { ...empty },
      construction: { type: "mine", level: 2, startedAt: T0, completesAt: T0 + 144 * H },
    }),
  },
  // 30 d, richness 5: crystal 0.025 per minute x 43200 = 1080. (0.025 is not a binary fraction: Frontier's double for it
  // is the nearest one, so a representation difference is possible; the oracle says which.)
  {
    id: "ex-long-30d",
    title: "thirty days of production with crystal never reaching the cap (mountain, low richness)",
    horizon: "30d",
    t0Ms: T0,
    terrain: mountainLow,
    start: start({ buildings: { headquarters: 3, mine: 1, power_plant: 1, warehouse: 3 }, stock: { ...empty } }),
  },
  // The realistic tundra base one Warehouse level lower: iron and fuel fill to 1500 (with a fractional remainder) before
  // the Warehouse completes at +5h; the cap is then 1900.
  {
    id: "ex-warehouse-boundary-tundra-24h",
    title: "the storage cap binds, then a Warehouse completes 5 hours in and raises it (realistic tundra base)",
    horizon: "24h",
    t0Ms: T0,
    terrain,
    start: start({
      buildings: { headquarters: 3, mine: 1, farm: 1, power_plant: 1, warehouse: 2 },
      construction: { type: "warehouse", level: 3, startedAt: T0, completesAt: T0 + 5 * H },
    }),
  },
  // UNDERPOWERED WITH A POWER PLANT (added 2026-12-25; the 12 above had no such base). PLAINS, richness 100. Supply
  // 3x10 + 25 = 55, demand 2x8 + 2x5 + 3x12 + 2 = 64: efficiency 55/64, exact in binary. Fuel is the one resource the
  // shortage must not reduce: 4 per minute, 240 in the hour (scaled it would be 206.25). Cap 1100, nothing fills.
  {
    id: "ex-power-underpowered-1h",
    title: "an underpowered base with a Power Plant: everything slows to 55/64 except fuel (plains, exact in binary)",
    horizon: "1h",
    t0Ms: T0,
    terrain: plains,
    start: start({
      buildings: { headquarters: 3, mine: 2, farm: 2, power_plant: 1, warehouse: 1, research_facility: 3 },
      stock: { ...empty },
    }),
  },
];
