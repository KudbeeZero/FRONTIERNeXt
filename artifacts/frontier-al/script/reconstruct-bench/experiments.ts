/**
 * The seeded cases for the engine comparison, as the lab adapter's LabExperiment objects. SYNTHETIC territories.
 * The holder of the engine runs `runExperiment(ex, ...)` over RECONSTRUCT_EXPERIMENTS and returns one
 * `lab-<id>.json` (continuum-lab/2) per case; compare.ts reads that folder.
 */
import type { LabExperiment } from "../../server/continuumLab/engineAdapter";
import { declaredEngineSupport } from "./engineLimits";
import { generateWorkload } from "./workload";

export const EXPERIMENT_SEED = 1;
export const CASES_PER_HORIZON = 30;

export const RECONSTRUCT_EXPERIMENTS: LabExperiment[] = (["1h", "24h", "7d", "30d"] as const).flatMap((horizon) =>
  generateWorkload({ seed: EXPERIMENT_SEED, density: "sparse", horizon, count: 200 })
    .cases.filter((c) => declaredEngineSupport(c).supported)
    .slice(0, CASES_PER_HORIZON)
    .map((c) => ({ id: c.caseId.toLowerCase(), title: `seeded sparse territory ${c.caseId}`, horizon, t0Ms: c.t0Ms, terrain: c.terrain, start: c.start })),
);
