/**
 * Continuum Lab experiments: synthetic bases compared between Frontier's settle() and the external engine.
 * Synthetic only; no player, plot or database row is read or written. Ids are stable (runId = "lab-" + id).
 *
 * Base: tundra, richness 98 (the terrain of plot 220 on the local world), HQ 3, Mine 1, Farm 1, Power Plant 1,
 * Warehouse 3. Power supply 55 >= demand 19, so efficiency is 1. Cap 1900 per resource.
 * Per-minute rates: iron 6.272, crystal 0.784, fuel 7.2, food 2.5, research 0.
 */
import { terrainOf, type BaseState } from "@shared/territory";
import type { LabExperiment } from "./engineAdapter";

const T0 = 1_798_761_600_000; // 2027-01-01T00:00:00Z, on the hour grid
const terrain = terrainOf("tundra", 98, 1);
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
];
