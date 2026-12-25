import { describe, expect, it } from "vitest";
import { differences } from "./exactCheck";
import { compileExact, compileFloat, runExact, runFloat } from "./queue";
import { TIMELINE_CASES, TIMELINE_SCRIPTS } from "./timeline";
import { TIMING_CASES, TIMING_EVENTS, TIMING_HORIZONS } from "./timingCases";
import { expectedOutput, reference } from "./timelineRef";

const all = [...TIMELINE_SCRIPTS, ...TIMING_CASES.map((c) => c.script)];
const inputs = new Map([...TIMELINE_CASES, ...TIMING_CASES].map((c) => [c.id, c.input]));

describe("the event-queue baselines answer what the engine answers", () => {
  it("the exact queue equals the reference on every case, as fractions", () => {
    for (const s of all) {
      const prepared = compileExact(inputs.get(s.id)!);
      const out = runExact(prepared);
      expect(differences(expectedOutput(reference(s)), out), s.id).toEqual([]);
      expect(runExact(prepared), "running does not change the prepared input").toEqual(out);
    }
  }, 120_000);
  it("the float64 queue is within rounding of it, with the same rolls and whole units", () => {
    for (const s of all) {
      const ref = reference(s);
      const out = runFloat(compileFloat(inputs.get(s.id)!));
      expect(String(out.rolls), s.id).toBe(String(ref.rolls));
      for (const [r, v] of Object.entries(ref.stock)) {
        const exact = Number(v.n) / Number(v.d);
        expect(Math.abs(out.stock[r as "iron"] - exact), `${s.id} ${r}`).toBeLessThanOrEqual(1e-6 * Math.max(1, exact));
      }
    }
  }, 120_000);
});

describe("the timing workload", () => {
  it("covers every event count at every horizon, five seeds each", () => {
    expect(TIMING_CASES.length).toBe(TIMING_EVENTS.length * Object.keys(TIMING_HORIZONS).length * 5);
    expect(new Set(TIMING_CASES.map((c) => c.id)).size).toBe(TIMING_CASES.length);
    for (const c of TIMING_CASES) {
      expect(c.input.events.length, c.id).toBeLessThanOrEqual(c.wanted);
      expect(c.input.events.length, c.id).toBeGreaterThanOrEqual(Math.floor(c.wanted * 0.9));
    }
  });
});
