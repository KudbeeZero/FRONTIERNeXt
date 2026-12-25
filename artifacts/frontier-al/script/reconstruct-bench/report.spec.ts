import { describe, expect, it } from "vitest";
import { report, type TimingFile } from "./report";

const out = { state: { stock: { iron: { num: "1", den: "1" } } }, totals: {}, rolls: "0" };
const file = (system: string, run: number, factor: number, output: object = out): TimingFile => ({
  schema: "frontier-timing/1", system, run, sha: "x", startupMs: [],
  cases: Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, events: i % 2 ? 8 : 0, horizon: "1h", parseNs: [1], prepareNs: [1], serializeNs: [1], computeNs: [factor * (100 + i), factor * (101 + i), factor * (99 + i)], output })),
});
const runs = (engine: number[]) => engine.flatMap((f, run) => [file("continuum", run, f), file("queue-exact", run, 1)]);
const verdicts = (engine: number[]) => [...new Set(report(runs(engine)).pairs.map((p) => p.verdict))];

describe("the verdict rule, fixed before any engine timing", () => {
  it("slower in every run is a loss, faster a win, the same a tie", () => {
    expect([verdicts([2, 2, 2]), verdicts([0.5, 0.5, 0.5]), verdicts([1, 1.02, 0.98])]).toEqual([["LOSS"], ["WIN"], ["TIE"]]);
  });
  it("runs that disagree, or fewer than three, are inconclusive", () => {
    expect([verdicts([0.5, 2, 0.5]), verdicts([2, 2])]).toEqual([["INCONCLUSIVE"], ["INCONCLUSIVE"]]);
  });
  it("a case the engine answers differently is listed and not timed", () => {
    const files = runs([0.5, 0.5, 0.5]);
    (files[0].cases[0] as { output: unknown }).output = { ...out, rolls: "1" };
    const r = report(files);
    expect(r.unequal).toEqual(["c0"]);
    expect(r.pairs.find((p) => p.events === 0)!.cases).toBe(9);
  });
  it("splits compute into a fixed part and a part per event", () => {
    const f = file("queue-exact", 0, 1);
    f.cases.forEach((c) => { c.computeNs = [50 + 7 * c.events]; });
    expect(report([f]).fits).toEqual([{ system: "queue-exact", run: 0, fixedNs: 50, perEventNs: 7 }]);
  });
});
