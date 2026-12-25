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
  // PLAINS, every level within MAX_BUILDING_LEVEL. HQ 1 supplies 10 power; Mine 3 + Farm 2 + Warehouse 3 demand 40, so
  // efficiency is exactly 1/4 (iron 6, crystal 0.75, food 3.75 per minute, no fuel). A Power Plant completes at +22h:
  // supply 35, efficiency exactly 7/8 (iron 21, crystal 2.625, food 13.125, fuel 4). Cap 1500 throughout.
  // Iron and food fill before the boundary. Crystal 0.75 x 1320 + 2.625 x 120 = 1305 and fuel 4 x 120 = 480 never fill.
  {
    id: "ex-power-boundary-24h",
    title: "a Power Plant completes 22 hours in: power efficiency rises from 1/4 to 7/8 (plains, exact in binary)",
    horizon: "24h",
    t0Ms: T0,
    terrain: plains,
    start: start({
      buildings: { headquarters: 1, mine: 3, farm: 2, warehouse: 3 },
      stock: { ...empty },
      construction: { type: "power_plant", level: 1, startedAt: T0, completesAt: T0 + 22 * H },
    }),
  },
  // PLAINS. Cap 700 binds before the boundary (iron at 87.5 min, crystal at 700 min); a Warehouse completes at +20h and
  // the cap rises to 1100. Crystal then grows again for 240 minutes: 700 + 240 = 940. Rates do not change.
  {
    id: "ex-warehouse-boundary-24h",
    title: "the storage cap binds, then a Warehouse completes 20 hours in and raises it (plains, exact in binary)",
    horizon: "24h",
    t0Ms: T0,
    terrain: plains,
    start: start({
      buildings: { headquarters: 1, mine: 1, power_plant: 1, warehouse: 1 },
      stock: { ...empty },
      construction: { type: "warehouse", level: 2, startedAt: T0, completesAt: T0 + 20 * H },
    }),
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
];
