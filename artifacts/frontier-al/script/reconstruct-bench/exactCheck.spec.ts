import { describe, expect, it } from "vitest";
import { TERRITORY_RESOURCES, buildBlocker, settle } from "@shared/territory";
import { capacity, oracle } from "./oracle";
import { rat, cmp, meant } from "./exact";
import { checkExact, expectedInput, type EngineRun } from "./exactCheck";
import { NEAR_EMPTY_CASES, RECONSTRUCT_EXPERIMENTS } from "./experiments";
import { driftOutcome } from "./frontier";
import { exactRates } from "./oracle";

const ex = RECONSTRUCT_EXPERIMENTS.find((e) => e.id === "real-timer-1h-7")!;
const targetMs = ex.t0Ms + 3_600_000;
const truth = oracle(ex.start, ex.terrain, targetMs);
const frac = (n: bigint, d: bigint) => ({ num: String(n), den: String(d) });
const good = (): EngineRun => structuredClone({
  id: ex.id, processed: true, input: expectedInput(ex, targetMs) as EngineRun["input"],
  fields: [
    ...TERRITORY_RESOURCES.map((r) => ({ path: `stock.${r}`, frontierFloat64: 0, engineExact: frac(truth.stock[r].n, truth.stock[r].d) })),
    { path: "rewardProgress", frontierFloat64: 0, engineExact: frac(truth.rewardProgress.n, truth.rewardProgress.d) },
  ],
});

describe("the exact check can fail", () => {
  it("a matching run is clean", () => expect(checkExact(ex, good())).toMatchObject({ unequal: [], inputDiffers: [], compared: 6 }));
  it("one part in 10^30 is unequal", () => {
    const run = good();
    const v = truth.stock.iron;
    run.fields[0].engineExact = frac(v.n * 10n ** 30n + 1n, v.d * 10n ** 30n);
    expect(checkExact(ex, run).unequal.map((u) => u.path)).toEqual(["stock.iron"]);
  });
  it("a missing quantity is unequal", () => {
    const run = good();
    run.fields.pop();
    expect(checkExact(ex, run).unequal).toMatchObject([{ path: "rewardProgress", engine: "missing" }]);
  });
  it("a wrong rate, building, time or absent segment in the input is named", () => {
    const run = good();
    const input = run.input as Record<string, any>;
    input.rates.iron.num = String(BigInt(input.rates.iron.num) + 1n);
    input.buildings.mine += 1;
    input.construction.completesAtMs = String(Number(input.construction.completesAtMs) + 1);
    delete input.afterConstruction;
    expect(checkExact(ex, run).inputDiffers).toEqual(expect.arrayContaining(["rates.iron", "buildings.mine", "construction.completesAtMs", "afterConstruction"]));
  });
  it("an unreduced but equal fraction is the same number", () => {
    const run = good();
    const input = run.input as Record<string, any>;
    input.cap = { num: String(BigInt(input.cap.num) * 3n), den: "3" };
    expect(checkExact(ex, run).inputDiffers).toEqual([]);
  });
});

describe("near-empty cases", () => {
  const cases = NEAR_EMPTY_CASES;
  const windows = cases.map((c) => c.targetMs - c.t0Ms);
  const after = (d: number) => cases.filter((c) => c.start.construction && c.start.construction.completesAt - c.targetMs === d).length;
  it("about sixty, distinct, from 1 ms to 2 hours", () => {
    expect(cases.length).toBe(60);
    expect(new Set(cases.map((c) => c.id)).size).toBe(60);
    expect([Math.min(...windows), Math.max(...windows)]).toEqual([1, 7_200_000]);
  });
  it("cover completion 1 ms before, at and after the target, finished before t0, and power shortage", () => {
    expect([after(-1), after(0), after(1)].every((n) => n >= 10)).toBe(true);
    expect(cases.filter((c) => c.start.construction && c.start.construction.completesAt < c.t0Ms).length).toBeGreaterThanOrEqual(10);
    const short = cases.filter((c) => cmp(exactRates(c.start.buildings, { ...c.terrain, fertility: 1, yield: 1 }).food, rat(5n * BigInt(c.start.buildings.farm ?? 0))) < 0);
    expect(short.length).toBeGreaterThanOrEqual(20);
  });
  it("start nearly empty and every one still has a store filling at the target", () => {
    for (const c of cases) {
      expect(Math.max(...TERRITORY_RESOURCES.map((r) => c.start.stock[r]))).toBeLessThanOrEqual(3);
      const end = oracle(c.start, c.terrain, c.targetMs);
      const rates = exactRates(end.buildings, c.terrain);
      expect(TERRITORY_RESOURCES.some((r) => rates[r].n > 0n && cmp(end.stock[r], capacity(end.buildings)) < 0), c.id).toBe(true);
    }
  });
  it("any pending construction is one the game would accept", () => {
    for (const c of cases) if (c.start.construction) expect(buildBlocker({ ...c.start, construction: null }, c.start.construction.type), c.id).toBeNull();
  });
  it("settle() keeps to the exact rules on all of them", () => {
    for (const c of cases) {
      const asCase = { ...c, caseId: c.id, events: [] } as unknown as Parameters<typeof driftOutcome>[0];
      expect(driftOutcome(asCase, settle(c.start, c.terrain, c.targetMs), 1), c.id).not.toBe("RULE_DIVERGENCE");
    }
  });
});
