import { describe, expect, it } from "vitest";
import { GLOBE_RADIUS as R } from "./globeConstants";
import { detailAt, regionDetailAt, rotateSpeedAt, terrainDetailAt } from "./lod";

describe("level of detail", () => {
  it("clears unclaimed markers and clouds where they would be in the way", () => {
    expect(detailAt(R * 4.5).unclaimedDots).toBe(0);
    expect(detailAt(R * 2.4).unclaimedDots).toBe(1);
    expect(detailAt(R * 1.3).unclaimedDots).toBeLessThan(0.3);
    expect(detailAt(R * 1.4).clouds).toBe(0);
    expect(detailAt(R * 3).clouds).toBeGreaterThan(0.2);
  });

  it("keeps settlements visible from orbit and lets the ground show up close", () => {
    const near = detailAt(R * 1.4);
    const far = detailAt(R * 4);
    expect(far.buildingScale).toBeGreaterThan(near.buildingScale * 2);
    expect(near.buildingScale).toBe(1);
    expect(near.claimedFill).toBeLessThan(0.3);
    expect(far.claimedFill).toBeGreaterThan(0.85);
  });

  it("shrinks battle rings so they do not bury the buildings up close", () => {
    expect(detailAt(R * 1.3).effects).toBeLessThan(0.45);
    expect(detailAt(R * 3).effects).toBe(1);
  });

  it("turns the planet more slowly the closer the camera is", () => {
    expect(rotateSpeedAt(R * 1.35)).toBeLessThan(rotateSpeedAt(R * 2) );
    expect(rotateSpeedAt(R * 2)).toBeLessThan(rotateSpeedAt(R * 4));
  });

  it("keeps terrain detail at the closest camera stop and fades it out in orbit", () => {
    expect(terrainDetailAt(1.2)).toBe(1);
    expect(terrainDetailAt(3)).toBe(0);
  });
});

describe("region detail", () => {
  it("is full at Region height, gone from orbit and hands over to the settlement ground", () => {
    expect(regionDetailAt(1.42)).toBe(1);
    expect(regionDetailAt(1.6)).toBeGreaterThan(0.5);
    expect(regionDetailAt(2.2)).toBe(0);
    expect(regionDetailAt(3.2)).toBe(0);
    expect(regionDetailAt(1.078)).toBe(0);
  });
});
