import { describe, expect, it } from "vitest";
import { BASE_X, STAGING_X, craftPosition, shotFor, blastAt } from "./shots";

describe("the strike's path", () => {
  it("leaves the staging ground and ends over the base, above ground all the way", () => {
    expect(craftPosition(0, 0)[0]).toBeCloseTo(STAGING_X, 0);
    expect(Math.abs(craftPosition(1, 0)[0] - BASE_X)).toBeLessThan(12);
    for (let k = 0; k <= 1; k += 0.05) expect(craftPosition(k, 2)[1]).toBeGreaterThan(1);
  });
});

describe("a camera shot for each recorded beat", () => {
  const beats = [null, "muster", "lock", "launch", "transit", "brace", "impact", "clash", "swing", "resolve", "aftermath"] as const;
  it("keeps the camera above the ground", () => {
    for (const beat of beats) for (const age of [0, 800, 5_000]) expect(shotFor(beat, age, 0.5).position[1]).toBeGreaterThan(1.5);
  });
  it("cuts between launch, chase, impact and aftermath", () => {
    const at = (b: (typeof beats)[number]) => shotFor(b, 0, 0.5).position.map(Math.round).join();
    expect(new Set([at("launch"), at("transit"), at("impact"), at("aftermath")]).size).toBe(4);
    expect(shotFor("impact", 0, 1).position[1]).toBeLessThan(shotFor("transit", 0, 0.5).position[1]);
  });
  it("orbits slowly in the aftermath", () => {
    expect(shotFor("aftermath", 0, 1).position).not.toEqual(shotFor("aftermath", 3_000, 1).position);
  });
});

describe("explosions", () => {
  it("only for the recorded impact: an exchange of fire has none of its own", () => {
    expect(blastAt("impact", 500)).toBeGreaterThan(0);
    for (const beat of ["transit", "brace", "clash", "swing", "resolve", "aftermath"] as const) expect(blastAt(beat, 500)).toBeNull();
    expect(blastAt("impact", 5_000)).toBeNull();
  });
});
