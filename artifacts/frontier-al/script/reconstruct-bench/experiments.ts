/**
 * The seeded cases for the engine comparison, as the lab adapter's LabExperiment objects. SYNTHETIC territories.
 * The holder of the engine runs `runExperiment(ex, ...)` over RECONSTRUCT_EXPERIMENTS and returns one
 * `lab-<id>.json` (continuum-lab/2) per case; compare.ts reads that folder. NEAR_EMPTY_CASES are for the exact /2
 * comparison (exactCheck.ts) and carry their own `targetMs`.
 */
import { LAB_HORIZON_MS } from "@shared/continuumLab";
import { BUILDING_TYPES, buildBlocker, buildSeconds } from "@shared/territory";
import type { LabExperiment } from "../../server/continuumLab/engineAdapter";
import { declaredEngineSupport } from "./engineLimits";
import { generateWorkload, rng } from "./workload";

export const EXPERIMENT_SEED = 1;
export const CASES_PER_HORIZON = 30;

const DORMANT: LabExperiment[] = (["1h", "24h", "7d", "30d"] as const).flatMap((horizon) =>
  generateWorkload({ seed: EXPERIMENT_SEED, density: "sparse", horizon, count: 200 })
    .cases.filter((c) => declaredEngineSupport(c).supported)
    .slice(0, CASES_PER_HORIZON)
    .map((c) => ({ id: c.caseId.toLowerCase(), title: `seeded sparse territory ${c.caseId}`, horizon, t0Ms: c.t0Ms, terrain: c.terrain, start: c.start })),
);

export const CONSTRUCTION_CASES_PER_HORIZON = 10;
const HOUR = 3_600_000;

/**
 * A construction finishing inside the window. "real-timer" uses the game's own build time, so it ends seconds or
 * minutes after the stored state and never on the hour. "hour-grid" ends on a whole hour, which needs a timer the game
 * does not have (the longest is 240 s): it tests the boundary rule only, and its title says so.
 */
function constructionCases(kind: "real-timer" | "hour-grid"): LabExperiment[] {
  return (["1h", "24h", "7d", "30d"] as const).flatMap((horizon) => {
    const next = rng(EXPERIMENT_SEED * 7919 + LAB_HORIZON_MS[horizon] / HOUR + (kind === "hour-grid" ? 1 : 0));
    const cases = generateWorkload({ seed: EXPERIMENT_SEED + 1, density: "sparse", horizon, count: 400 }).cases;
    const out: LabExperiment[] = [];
    for (const c of cases) {
      if (out.length === CONSTRUCTION_CASES_PER_HORIZON) break;
      if (c.events.length > 0 || c.start.construction) continue;
      const open = BUILDING_TYPES.filter((t) => !buildBlocker(c.start, t));
      if (open.length === 0) continue;
      const type = open[Math.floor(next() * open.length)];
      const level = (c.start.buildings[type] ?? 0) + 1;
      const length = buildSeconds(type, level) * 1000;
      const hours = 1 + Math.floor(next() * (LAB_HORIZON_MS[horizon] / HOUR));
      const completesAt = kind === "hour-grid" ? c.t0Ms + hours * HOUR : c.t0Ms + 1 + Math.floor(next() * (length - 1));
      const startedAt = kind === "hour-grid" ? c.t0Ms : completesAt - length;
      out.push({
        id: `${kind}-${horizon}-${out.length}`,
        title: kind === "hour-grid" ? `construction ending on the hour (invented timer), ${horizon}` : `construction on the game's own timer, ${horizon}`,
        horizon, t0Ms: c.t0Ms, terrain: c.terrain,
        start: { ...c.start, construction: { type, level, startedAt, completesAt } },
      });
    }
    return out;
  });
}

export const RECONSTRUCT_EXPERIMENTS: LabExperiment[] = [...DORMANT, ...constructionCases("real-timer"), ...constructionCases("hour-grid")];

export interface ExactWindowCase extends Omit<LabExperiment, "horizon"> { targetMs: number }

/**
 * Stores start nearly empty so that a rate error shows. The window is `targetMs - t0Ms`, 1 ms to 2 h, and is not one of
 * the lab horizons. SYNTHETIC.
 */
export const NEAR_EMPTY_CASES: ExactWindowCase[] = (() => {
  const next = rng(EXPERIMENT_SEED * 104729);
  const t0Ms = DORMANT[0].t0Ms;
  const windows = [1, 2, 999, 1_000, 59_999, 60_000, 420_001, 1_799_999, 3_600_000, 7_200_000];
  const terrains = DORMANT.map((e) => e.terrain);
  return Array.from({ length: 60 }, (_, i) => {
    const group = i < 20 ? "dormant" : i < 30 ? "finished-before-t0" : (["ends-1ms-before", "ends-at-target", "ends-1ms-after"] as const)[i % 3];
    const window = windows[i % windows.length];
    const targetMs = t0Ms + window;
    // Short of power every other case: supply 30, demand 39. Otherwise 13.
    const n = i % 2 === 0 ? 3 : 1;
    const start = {
      buildings: { headquarters: 3, mine: n, farm: n, ...(i % 4 === 1 ? { power_plant: 1 } : {}) },
      construction: null,
      stock: { iron: Math.floor(next() * 4), fuel: 0, crystal: Math.floor(next() * 4), food: 0, research: 0 },
      accruedAt: t0Ms,
      rewardProgress: Math.floor(next() * 4) / 2,
    } as LabExperiment["start"];
    if (group !== "dormant") {
      const open = BUILDING_TYPES.filter((t) => !buildBlocker(start, t));
      const type = open[Math.floor(next() * open.length)];
      const level = (start.buildings[type] ?? 0) + 1;
      const completesAt = group === "finished-before-t0" ? t0Ms - 1 - Math.floor(next() * 100_000)
        : targetMs + (group === "ends-1ms-before" ? -1 : group === "ends-at-target" ? 0 : 1);
      start.construction = { type, level, startedAt: completesAt - buildSeconds(type, level) * 1000, completesAt };
    }
    return { id: `empty-${group}-${i}`, title: `near-empty stores, ${group}, ${window} ms`, t0Ms, targetMs, terrain: terrains[Math.floor(next() * terrains.length)], start };
  });
})();
