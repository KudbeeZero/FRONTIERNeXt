import { existsSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { AUTO_STEPS, chooseGraphics, graphics, graphicsChoice, nextStep, parseGraphics, planetPictureFailed, PRESETS, reportFrames, typicalFrame } from "./graphics";
const slow = Array(120).fill(40), quick = Array(120).fill(16.7);
beforeEach(() => chooseGraphics("high"));

it("looks as before unless the player chooses otherwise", () => {
  for (const raw of [null, "", "best", "HIGH"]) expect(parseGraphics(raw)).toBe("high");
  expect(PRESETS.high).toEqual({ dpr: [1, 2], smoothEdges: true, planet: "/textures/planets/ascendancy/planet_albedo.webp", anisotropy: 8, clouds: true, life: true, shadows: true });
});
it("has every picture it names", () => {
  for (const p of Object.values(PRESETS)) expect(existsSync(path.join(__dirname, "../../../public", p.planet)), p.planet).toBe(true);
});
it("leaves a choice made by hand alone, however slow the game runs", () => {
  chooseGraphics("ultra"); reportFrames(slow); reportFrames(slow);
  expect(graphicsChoice()).toBe("ultra"); expect(graphics()).toEqual(PRESETS.ultra);
});
it("lowers only the sharpness by itself, one step at a time, and never goes back and forth", () => {
  chooseGraphics("auto"); expect(graphics()).toEqual(PRESETS.high);
  const tops: number[] = []; for (const f of [slow, quick, slow, quick, slow, slow, slow, quick]) { reportFrames(f); tops.push(graphics().dpr[1]); }
  expect(tops).toEqual([1.25, 1.25, 1, 1, 0.8, 0.8, 0.8, 0.8]);
  expect({ ...graphics(), dpr: 0 }).toEqual({ ...PRESETS.high, dpr: 0 }); expect(nextStep(AUTO_STEPS.length - 1, 99)).toBe(AUTO_STEPS.length - 1);
});
it("does not take a hidden page or too few frames for a slow computer", () => {
  expect(typicalFrame([...quick, ...Array(200).fill(1000)])).toBe(16.7); expect(typicalFrame(Array(50).fill(60))).toBeNull();
});
it("falls back to the full picture when a browser cannot read the newer format", () => {
  expect(planetPictureFailed(PRESETS.high.planet)).toBe(false);
  chooseGraphics("balanced"); expect(planetPictureFailed(PRESETS.balanced.planet)).toBe(true); expect(graphics().planet).toBe(PRESETS.high.planet);
});

describe("a visit to a settlement on a slow computer", () => {
  it("softens the picture step by step, stops at the last step, and gives it back on leaving", async () => {
    const g = await import("./graphics"), slow = Array(24).fill(100), fast = Array(24).fill(17), before = g.graphics().dpr;
    g.reportVisit(fast); expect(g.graphics().dpr).toEqual(before);
    const seen = [1, 2, 3].map(() => { g.reportVisit(slow); return g.graphics().dpr[0]; });
    expect(seen[0]).toBeCloseTo(0.8); expect(seen[1]).toBeCloseTo(0.62); expect(seen[2]).toBe(seen[1]);
    expect(g.graphics().planet).toBe(g.PRESETS.high.planet); g.endVisit(); expect(g.graphics().dpr).toEqual(before);
  });
  it("does not act on a few frames or on a hidden page", async () => {
    const { nextVisitStep } = await import("./graphics");
    expect(nextVisitStep(0, Array(10).fill(100))).toBe(0); expect(nextVisitStep(0, Array(24).fill(900))).toBe(0);
  });
});
