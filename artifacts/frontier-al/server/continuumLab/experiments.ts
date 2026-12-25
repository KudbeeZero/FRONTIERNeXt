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
  {
    id: "ex-construction-boundary-24h",
    title: "a construction completes inside the window (engine support pending)",
    horizon: "24h",
    t0Ms: T0,
    terrain,
    start: start({ construction: { type: "mine", level: 2, startedAt: T0, completesAt: T0 + 5 * 3_600_000 } }),
  },
];
