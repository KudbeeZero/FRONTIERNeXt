/**
 * Recorded Continuum Lab runs: JSON files written by script/continuum-lab-record.ts into CONTINUUM_LAB_RUNS_DIR
 * (outside the repository). Served alongside the TEST FIXTURE runs, never mixed with them: every run states its own
 * fixture kind and provenance. Only files that are valid continuum-lab/2 are served (runs recorded under /1 are refused). No computation happens here.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateLabRun, type LabRun, type LabStatus } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { fixtureRunSource, type LabRunSource } from "./routes";

export function readRecordedRuns(dir: string): LabRun[] {
  let names: string[];
  try { names = readdirSync(dir).filter((n) => /^lab-[a-z0-9-]+\.json$/.test(n)).sort(); } catch { return []; }
  const runs: LabRun[] = [];
  for (const n of names) {
    try {
      const raw = JSON.parse(readFileSync(join(dir, n), "utf8"));
      const e = evaluateLabRun(raw);
      if (e.verdict !== "INVALID" && e.run && `${e.run.runId}.json` === n && e.run.fixture.kind === "experiment") runs.push(e.run);
    } catch { /* unreadable file: not served */ }
  }
  return runs;
}

/** Recorded experiment runs first, then the seven TEST FIXTURE runs. */
export function recordedRunSource(dir: string): LabRunSource {
  return {
    runs: () => [...readRecordedRuns(dir), ...LAB_TEST_FIXTURE_RUNS],
    engine: (): LabStatus["engine"] => {
      const withEngine = readRecordedRuns(dir).filter((r) => r.continuum.engineSha);
      if (withEngine.length === 0) return fixtureRunSource().engine();
      return { available: true, provenance: "real-engine", engineSha: withEngine[withEngine.length - 1].continuum.engineSha, reason: "Serving recorded runs of the external engine; nothing is computed on request." };
    },
  };
}

export function labRunSourceFromEnv(env: Record<string, string | undefined>): LabRunSource {
  return env.CONTINUUM_LAB_RUNS_DIR ? recordedRunSource(env.CONTINUUM_LAB_RUNS_DIR) : fixtureRunSource();
}
