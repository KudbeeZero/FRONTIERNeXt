import { describe, expect, it } from "vitest";
import { CONTINUUM_LAB_SCHEMA, LAB_HORIZONS } from "@shared/continuumLab";
import { LAB_TEST_FIXTURE_RUNS } from "@shared/continuumLabFixtures";
import { parseLabCatalog } from "./guards";
import { fixturesOf, runIdFor, selectionForRunId } from "./catalog";

const catalog = (() => {
  const r = parseLabCatalog({
    schema: CONTINUUM_LAB_SCHEMA,
    runs: LAB_TEST_FIXTURE_RUNS.map((x) => ({ runId: x.runId, fixture: x.fixture, horizon: x.horizon, status: x.status, continuumProvenance: x.continuum.provenance })),
  });
  if (!r.ok) throw new Error("fixture catalog must parse");
  return r.catalog;
})();

describe("catalog helpers: only recorded runs can be chosen", () => {
  it("lists each fixture once, with its kind and the horizons that have a run", () => {
    const fx = fixturesOf(catalog);
    expect(fx).toHaveLength(7);
    expect(new Set(fx.map((f) => f.id)).size).toBe(7);
    expect(fx.every((f) => f.kind === "deliberate-test")).toBe(true);
    expect(fx.every((f) => f.horizons.length === 1 && f.horizons[0] === "24h")).toBe(true);
  });
  it("finds the run for a fixture and horizon, and nothing for a pair that was never recorded", () => {
    expect(runIdFor(catalog, "tf-timeout", "24h")).toBe("lab-tf-timeout-24h");
    for (const h of LAB_HORIZONS.filter((x) => x !== "24h")) expect(runIdFor(catalog, "tf-timeout", h)).toBeNull();
    expect(runIdFor(catalog, "no-such-fixture", "24h")).toBeNull();
  });
  it("turns ?run=<id> into a selection only for an id in the catalog", () => {
    expect(selectionForRunId(catalog, "lab-tf-timeout-24h")).toEqual({ fixtureId: "tf-timeout", horizon: "24h" });
    expect(selectionForRunId(catalog, "lab-unknown-24h")).toBeNull();
    expect(selectionForRunId(catalog, null)).toBeNull();
    expect(selectionForRunId(catalog, "../../x")).toBeNull();
  });
});
