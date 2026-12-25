/**
 * The seeded cases for the engine comparison, as the lab adapter's LabExperiment objects. SYNTHETIC territories.
 * The holder of the engine runs `runExperiment(ex, ...)` over RECONSTRUCT_EXPERIMENTS and returns one
 * `lab-<id>.json` (continuum-lab/2) per case; compare.ts reads that folder.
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
