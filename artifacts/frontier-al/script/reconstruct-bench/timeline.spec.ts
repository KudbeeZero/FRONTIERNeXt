import { describe, expect, it } from "vitest";
import { TERRITORY_RESOURCES, buildBlocker, powerOf } from "@shared/territory";
import { ZERO, add, cmp, eq, meant, rat, sub, toText } from "./exact";
import { oracle } from "./oracle";
import { TIMELINE_CASES, TIMELINE_MUST_PROCESS, TIMELINE_REFUSALS, TIMELINE_SCRIPTS, inputOf, refusalOf } from "./timeline";
import { differences } from "./exactCheck";
import { expectedOutput, floatReport, reference } from "./timelineRef";

const runs = TIMELINE_SCRIPTS.map((s) => ({ s, ref: reference(s), input: TIMELINE_CASES.find((c) => c.id === s.id)!.input }));
const count = (f: (r: (typeof runs)[number]) => boolean) => runs.filter(f).length;

describe("the cases", () => {
  it("are at least 300, distinct, with 2 to 40 events each", () => {
    expect(TIMELINE_CASES.length).toBeGreaterThanOrEqual(300);
    expect(new Set(TIMELINE_CASES.map((c) => c.id)).size).toBe(TIMELINE_CASES.length);
    const sizes = TIMELINE_CASES.map((c) => c.input.events.length);
    expect([Math.min(...sizes), Math.max(...sizes)]).toEqual([2, 40]);
  });
  it("are all accepted by the contract's rules", () => {
    for (const c of TIMELINE_CASES) expect(refusalOf(c.input), c.id).toBeNull();
  });
  it("cover what was asked for", () => {
    const has = (pred: (a: (typeof runs)[number]["s"]["actions"][number]) => boolean) => count((r) => r.s.actions.some(pred));
    expect(has((a) => a.kind === "build")).toBeGreaterThan(150);
    expect(has((a) => a.kind === "yield")).toBeGreaterThan(100);
    expect(has((a) => a.kind === "biome")).toBeGreaterThan(100);
    expect(has((a) => a.kind === "collect")).toBeGreaterThan(200);
    expect(count((r) => r.input.events.some((e, i, all) => i > 0 && e.atMs === all[i - 1].atMs))).toBeGreaterThan(150);
    expect(count((r) => r.ref.stats.shortThenRecovered)).toBeGreaterThan(20);
    expect(count((r) => r.ref.stats.filling.length > 0)).toBeGreaterThanOrEqual(Math.ceil(runs.length * 0.8));
    expect(count((r) => r.ref.stats.reachedCap.length > 0)).toBeGreaterThan(20);
    expect(count((r) => r.ref.rolls > 0n)).toBeGreaterThan(20);
    expect(count((r) => r.ref.stats.completions > 0)).toBeGreaterThan(100);
  });
  it("include stores already above the cap, which keep what they hold", () => {
    const over = runs.filter((r) => TERRITORY_RESOURCES.some((k) => r.s.start.stock[k] > 100 + 200 * (r.s.start.buildings.headquarters ?? 0) + 400 * (r.s.start.buildings.warehouse ?? 0)));
    expect(over.length).toBeGreaterThanOrEqual(10);
    // With no collection, such a store ends no lower than it started.
    let held = 0;
    for (const r of over) {
      const quiet = reference({ ...r.s, actions: r.s.actions.filter((a) => a.kind !== "collect") });
      for (const k of TERRITORY_RESOURCES) { expect(cmp(quiet.stock[k], meant(r.s.start.stock[k])), r.s.id).toBeGreaterThanOrEqual(0); held++; }
    }
    expect(held).toBeGreaterThan(0);
  });
  it("only ever starts a construction the game would accept", () => {
    for (const r of runs) for (const b of r.ref.stats.builds) expect(buildBlocker(b.state, b.type), r.s.id).toBeNull();
  });
});

describe("the exact reference", () => {
  it("conserves: start + produced = stock + collected + overflow, for every resource", () => {
    for (const r of runs) for (const k of TERRITORY_RESOURCES) {
      const t = r.ref.totals[k];
      expect(eq(add(meant(r.s.start.stock[k]), t.produced), add(add(r.ref.stock[k], t.collected), t.overflow)), `${r.s.id} ${k}`).toBe(true);
    }
  });
  it("answers the same when the window is split anywhere", () => {
    for (const r of runs) {
      const times = r.input.events.map((e) => Number(e.atMs));
      const mid = Math.floor((r.s.t0Ms + r.s.targetMs) / 2);
      for (const at of [r.s.t0Ms, times[0], times[times.length >> 1], times[times.length >> 1] + 1, mid, r.s.targetMs - 1]) {
        const at_ = Math.min(r.s.targetMs, Math.max(r.s.t0Ms, at));
        expect(differences(expectedOutput(r.ref), expectedOutput(reference(r.s, at_))), `${r.s.id} @${at_}`).toEqual([]);
      }
    }
  }, 60_000);
  it("answers the same twice, and from a freshly built input", () => {
    for (const r of runs.slice(0, 50)) {
      expect(expectedOutput(reference(r.s))).toEqual(expectedOutput(r.ref));
      expect(inputOf(r.s)).toEqual(r.input);
    }
  });
  it("agrees with the single-construction oracle where the two overlap", () => {
    let checked = 0;
    for (const r of runs) {
      const quiet = { ...r.s, actions: [] };
      const a = reference(quiet);
      const b = oracle(r.s.start, r.s.terrain, r.s.targetMs);
      for (const k of TERRITORY_RESOURCES) expect(toText(a.stock[k]), `${r.s.id} ${k}`).toBe(toText(b.stock[k]));
      expect(toText(a.progress)).toBe(toText(b.rewardProgress));
      checked++;
    }
    expect(checked).toBe(runs.length);
  });
  it("by hand: two minutes of one mine, a collection in the middle, a doubled yield", () => {
    const t0 = 1_000_000;
    const s = {
      id: "hand", t0Ms: t0, targetMs: t0 + 120_000, terrain: { biome: "plains" as const, richness: 100, ore: 1, fuel: 1, crystal: 1, fertility: 1, yield: 1 },
      start: { buildings: { headquarters: 1, mine: 1 }, construction: null, stock: { iron: 0.5, fuel: 0, crystal: 0, food: 0, research: 0 }, accruedAt: t0, rewardProgress: 0.9 },
      actions: [{ atMs: t0 + 60_000, kind: "collect" as const }, { atMs: t0 + 60_000, kind: "yield" as const, value: 2 }],
    };
    const r = reference(s);
    // 8 iron in the first minute (8.5 stored, 8 collected), 16 in the second. Progress 0.9 + 0.1 pays one roll.
    expect([toText(r.stock.iron), toText(r.totals.iron.produced), toText(r.totals.iron.collected), r.rolls, toText(r.progress)])
      .toEqual(["33/2", "24/1", "8/1", 1n, "1/10"]);
    expect(powerOf(s.start.buildings).efficiency).toBe(1);
  });
  it("overflow is what did not fit", () => {
    const r = runs.find((x) => x.ref.stats.reachedCap.length > 0)!;
    const k = r.ref.stats.reachedCap[0];
    expect(cmp(r.ref.totals[k].overflow, ZERO) >= 0).toBe(true);
    expect(runs.some((x) => TERRITORY_RESOURCES.some((q) => cmp(x.ref.totals[q].overflow, ZERO) > 0))).toBe(true);
    expect(toText(sub(rat(1n), rat(1n)))).toBe("0/1");
  });
});

describe("refusals", () => {
  const codes = ["event-order", "duplicate-event", "event-outside-window", "unknown-event", "construction-boundary", "target-before-t0", "magnitude"];
  it("has an invalid input for every code", () => expect([...new Set(TIMELINE_REFUSALS.map((r) => r.expect))].sort()).toEqual([...codes].sort()));
  it("keeps a 401-digit stock as a valid case, and asks for magnitude through a rate", () => {
    expect(TIMELINE_MUST_PROCESS.map((c) => [c.id, c.input.stock.iron.num.length, refusalOf(c.input)])).toEqual([["long-stock", 401, null]]);
    expect(TIMELINE_REFUSALS.find((r) => r.expect === "magnitude")!.input.rates.iron).toEqual({ num: "9007199254740993", den: "9007199254740881" });
  });
  it("each breaks exactly the rule it names", () => {
    for (const r of TIMELINE_REFUSALS.filter((x) => x.expect !== "magnitude")) expect(refusalOf(r.input), r.id).toBe(r.expect);
  });
});

describe("what Frontier's float64 does with the same timelines", () => {
  it("is reported, and an engine output is held exactly against the reference", () => {
    const report = floatReport(TIMELINE_SCRIPTS.slice(0, 20));
    expect(report.cases).toBe(20);
    expect(report.outcomes.RULE_DIVERGENCE + report.outcomes.UNEXPLAINED + report.outcomes.EXACT + report.outcomes.FLOAT_REPRESENTATION).toBe(120);
    const out = expectedOutput(runs[0].ref) as any;
    const wrong = structuredClone(out);
    wrong.totals.iron.overflow = { num: "1", den: "1000000007" };
    wrong.rolls = "99";
    expect(differences(out, wrong)).toEqual(["totals.iron.overflow", "rolls"]);
  });
});
