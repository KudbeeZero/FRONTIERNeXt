import { describe, expect, it } from "vitest";
import { isShadowAction } from "@shared/continuumShadow";
import { hubPlan, markdown, stats, type VariantResult } from "./workload";

const phase = { actions: stats([1, 2, 3]), game: stats([1]), sql: stats([10]) };
const variant = (shared: boolean, engine: boolean): VariantResult => ({
  shared, engine, skipped: null, alone: phase, together: { actions: stats([4]), map: stats([5]) },
  idle: { map: stats([6]), sqlPerRead: 3, cpuMsPerRead: 2 }, accepted: 190, refused: 10, simulatedHours: 40,
  engineEvents: engine ? 120 : null, engineByLength: engine ? [{ from: 1, to: 50, roundTripMs: 2, computeMs: 1, samples: 50 }] : [],
});

describe("the hub workload", () => {
  it("is a fixed list of about 200 valid actions", () => {
    expect(hubPlan()).toEqual(hubPlan());
    expect(hubPlan()).toHaveLength(200);
    expect(hubPlan().every(isShadowAction)).toBe(true);
  });
  it("summarises samples and says nothing about an empty list", () => {
    expect(stats([5, 1, 3, 2, 4])).toEqual({ n: 5, median: 3, p95: 5, max: 5 });
    expect(stats([])).toBeNull();
  });
  it("keeps the shared map and the engine in separate tables and states that the engine only adds cost", () => {
    const text = markdown([variant(false, false), variant(true, false), variant(false, true), variant(true, true)]);
    const [map, engine] = text.split("\n## Engine\n");
    expect(map).toContain("## Shared map read");
    expect(map).not.toContain("round trip");
    expect(engine).toContain("can only add cost");
    expect(engine).toContain("round trip");
  });
  it("says how many samples stand behind each latency", () => {
    expect(markdown([variant(false, false)])).toContain("4.0 / 4.0 (1)");
  });
  it("says a variant was not recorded instead of showing numbers", () => {
    const text = markdown([variant(false, false), { ...variant(false, true), skipped: "CONTINUUM_ENGINE_DIR is unset" }]);
    expect(text).toContain("not recorded: CONTINUUM_ENGINE_DIR is unset");
  });
});
