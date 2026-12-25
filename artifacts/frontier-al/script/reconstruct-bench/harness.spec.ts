import { describe, expect, it } from "vitest";
import { buildBlocker, BUILDING_TYPES, capacityOf, powerOf, settle, MAX_BUILDING_LEVEL } from "@shared/territory";
import { DENSITIES, HORIZONS, generateWorkload, profileOf } from "./workload";
import { compareRuns, driftOutcome, reconstruct, replay, type ReplayResult } from "./frontier";
import { declaredEngineSupport } from "./engineLimits";

const make = (density: (typeof DENSITIES)[number], horizon: keyof typeof HORIZONS = "24h", count = 200, seed = 7) => generateWorkload({ seed, density, horizon, count });

describe("workloads", () => {
  it("the same seed gives identical inputs, another seed does not", () => {
    expect(JSON.stringify(make("mixed"))).toBe(JSON.stringify(make("mixed")));
    expect(JSON.stringify(make("mixed", "24h", 200, 8))).not.toBe(JSON.stringify(make("mixed")));
  });
  it("covers 0h, 1h, 24h, 7d and 30d", () => {
    expect(Object.keys(HORIZONS)).toEqual(["0h", "1h", "24h", "7d", "30d"]);
    const w = make("dense", "0h", 20);
    expect(w.cases.every((c) => c.targetMs === c.t0Ms && c.events.length === 0)).toBe(true);
  });
  it("starts only from bases the game can reach", () => {
    for (const c of make("mixed", "24h", 500).cases) {
      const hq = c.start.buildings.headquarters ?? 0;
      for (const t of BUILDING_TYPES) expect(c.start.buildings[t] ?? 0).toBeLessThanOrEqual(t === "headquarters" ? MAX_BUILDING_LEVEL : hq);
      const b = c.start.construction;
      if (b) expect(buildBlocker({ ...c.start, construction: null }, b.type)).toBeNull();
      for (const v of Object.values(c.start.stock)) expect(v).toBeLessThanOrEqual(capacityOf(c.start.buildings));
    }
  });
  it("includes power shortages, caps, constructions, busy and dormant bases", () => {
    const p = profileOf(make("mixed", "7d", 1000));
    for (const k of ["powerShort", "startsAtCap", "constructing", "dormant", "busy"] as const) expect(p[k], k).toBeGreaterThan(0);
  });
  it("events rise with density and are in time order inside the window", () => {
    const events = DENSITIES.map((d) => make(d, "7d").cases.reduce((n, c) => n + c.events.length, 0));
    expect(events[0]).toBeLessThan(events[1]);
    expect(events[1]).toBeLessThan(events[2]);
    for (const c of make("dense", "24h").cases) {
      const at = c.events.map((e) => e.atMs);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at.every((t) => t > c.t0Ms && t < c.targetMs)).toBe(true);
    }
  });
});

describe("Frontier's lazy settlement", () => {
  const cases = make("dense", "24h", 100).cases;
  it("accepts every generated event under the real rules", () => {
    expect(cases.reduce((n, c) => n + replay(c).rejected, 0)).toBe(0);
  });
  it("reading a dormant base is one settle() from the stored row, whatever the horizon", () => {
    for (const c of make("sparse", "30d", 100).cases.filter((c) => c.events.length === 0)) {
      expect(reconstruct(c)).toEqual(settle(c.start, c.terrain, c.targetMs));
      expect(replay(c).settleCalls).toBe(1);
    }
  });
  it("a restart from the stored row mid-way ends byte-identical", () => {
    for (const c of cases) expect(compareRuns(replay(c), replay(c, { restartAfter: Math.floor(c.events.length / 2) })).class).toBe("exact");
  });
  it("the harness applies a redelivered event once", () => {
    for (const c of cases) {
      const twice = { ...c, events: c.events.flatMap((e) => [e, e]) };
      const r = replay(twice);
      expect(compareRuns(replay(c), r).class).toBe("exact");
      expect(r.duplicates).toBe(c.events.length);
    }
  });
});

describe("comparison", () => {
  const base = (): ReplayResult => replay(make("dense", "24h", 1).cases[0]);
  it("separates exact, an unattributed number and a rule difference", () => {
    const a = base();
    expect(compareRuns(a, structuredClone(a)).class).toBe("exact");
    const b = structuredClone(a);
    // No exact reference here, so no difference between two numbers can be called rounding, however small.
    for (const v of [a.state.stock.iron * (1 + Number.EPSILON), a.state.stock.iron + 1e-9, a.state.stock.iron + 1, NaN]) {
      b.state.stock.iron = v;
      expect(compareRuns(a, b)).toEqual({ class: "unexplained", paths: ["stock.iron"] });
    }
    const c = structuredClone(a);
    c.state.accruedAt += 1;
    expect(compareRuns(a, c).class).toBe("rule-divergence");
    const d = structuredClone(a);
    d.state.buildings.mine = (d.state.buildings.mine ?? 0) + 1;
    expect(compareRuns(a, d).class).toBe("rule-divergence");
    const e = structuredClone(a);
    e.history.pop();
    expect(compareRuns(a, e)).toMatchObject({ class: "rule-divergence", paths: ["history"] });
  });
});

describe("hourly settling against the exact rules", () => {
  const c = make("sparse", "7d", 20).cases.find((x) => (x.start.buildings.mine ?? 0) > 0)!;
  let step = c.start;
  for (let at = c.t0Ms; at < c.targetMs; at += 3_600_000) step = settle(step, c.terrain, at);
  step = settle(step, c.terrain, c.targetMs);
  it("the drift it has is rounding", () => expect(["EXACT", "FLOAT_REPRESENTATION"]).toContain(driftOutcome(c, step, 169)));
  it("a millionth of extra iron is not", () => expect(driftOutcome(c, { ...step, stock: { ...step.stock, iron: step.stock.iron + 1e-6 } }, 169)).toBe("RULE_DIVERGENCE"));
  it("a building difference is not", () => expect(driftOutcome(c, { ...step, buildings: { ...step.buildings, mine: 99 } }, 169)).toBe("RULE_DIVERGENCE"));
});

describe("what the pinned engine says it supports", () => {
  it("declares each reason instead of guessing a result", () => {
    const events = make("dense", "24h", 20).cases.find((c) => c.events.length > 0)!;
    expect(declaredEngineSupport(events).supported).toBe(false);
    expect(declaredEngineSupport(events).reasons).toContain("player events inside the window");
    const quiet = make("sparse", "0h", 1).cases[0];
    expect(declaredEngineSupport(quiet).reasons).toContain("window is not a whole number of hours above zero");
  });
});

describe("the generated fleet", () => {
  it("has unpowered bases where the game would", () => {
    expect(make("mixed", "24h", 500).cases.some((c) => powerOf(c.start.buildings).efficiency < 1)).toBe(true);
  });
});
