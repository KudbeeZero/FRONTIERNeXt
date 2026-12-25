/** Choosing a run: only fixtures and horizons that have a recorded run can be selected. */
import { LAB_HORIZONS, LAB_RUN_ID_PATTERN, type LabFixtureKind, type LabHorizon, type LabRunCatalog } from "@shared/continuumLab";

export interface FixtureChoice {
  id: string;
  label: string;
  kind: LabFixtureKind;
  hash: string;
  /** Horizons with a recorded run, in the fixed 1h, 24h, 7d, 30d order. */
  horizons: LabHorizon[];
}

export interface Selection {
  fixtureId: string;
  horizon: LabHorizon;
}

export function fixturesOf(catalog: LabRunCatalog): FixtureChoice[] {
  const byId = new Map<string, FixtureChoice>();
  for (const run of catalog.runs) {
    const have = byId.get(run.fixture.id);
    if (have) have.horizons.push(run.horizon);
    else byId.set(run.fixture.id, { id: run.fixture.id, label: run.fixture.label, kind: run.fixture.kind, hash: run.fixture.hash, horizons: [run.horizon] });
  }
  for (const f of byId.values()) f.horizons.sort((a, b) => LAB_HORIZONS.indexOf(a) - LAB_HORIZONS.indexOf(b));
  return [...byId.values()];
}

export function runIdFor(catalog: LabRunCatalog, fixtureId: string, horizon: LabHorizon): string | null {
  return catalog.runs.find((r) => r.fixture.id === fixtureId && r.horizon === horizon)?.runId ?? null;
}

/** `?run=<id>` becomes a selection only when the id is in the catalog. */
export function selectionForRunId(catalog: LabRunCatalog, runId: string | null): Selection | null {
  if (!runId || !LAB_RUN_ID_PATTERN.test(runId)) return null;
  const run = catalog.runs.find((r) => r.runId === runId);
  return run ? { fixtureId: run.fixture.id, horizon: run.horizon } : null;
}
